// Tint insurance integration — wraps Tint API for cargo/auto-transport quotes.
// When TINT_API_KEY is set, calls the real Tint quote endpoint; otherwise returns
// a deterministic stub price so the broker UI is fully functional in dev/staging.
//
// Integration shape (subject to confirmation against Tint docs):
//   POST {TINT_API_BASE}/v1/quotes
//   Authorization: Bearer <TINT_API_KEY>
//   { product: "auto_transport_cargo", origin_zip, dropoff_zip, vehicles: [...] }
//   → { quote_id, premium_cents, currency }
//
// The stub formula reflects typical broker-purchased cargo coverage:
//   $40 base + $15 per vehicle + $0.005 * declared_value (capped at $250).

export type QuoteVehicle = {
  year?: string | number | null;
  make?: string | null;
  model?: string | null;
  declared_value?: number | null;
};

export type QuoteRequest = {
  origin_zip?: string | null;
  destination_zip?: string | null;
  vehicles: QuoteVehicle[];
};

export type Quote = {
  quote_id: string;
  amount: number;       // dollars
  currency: string;     // "USD"
  source: "tint" | "stub";
};

const TINT_API_BASE = process.env.TINT_API_BASE || "https://api.tint.ai";

export async function getInsuranceQuote(req: QuoteRequest): Promise<Quote> {
  const apiKey = process.env.TINT_API_KEY;
  if (apiKey) {
    try {
      const r = await fetch(`${TINT_API_BASE}/v1/quotes`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          product: "auto_transport_cargo",
          origin_zip: req.origin_zip,
          destination_zip: req.destination_zip,
          vehicles: req.vehicles,
        }),
      });
      if (r.ok) {
        const data: any = await r.json();
        return {
          quote_id: String(data.quote_id || data.id || `tint_${Date.now()}`),
          amount: Number((data.premium_cents ?? 0)) / 100 || Number(data.premium || 0),
          currency: data.currency || "USD",
          source: "tint",
        };
      }
      // fall through to stub on non-OK
      console.warn("[tint] real API non-OK, falling back to stub:", r.status);
    } catch (err) {
      console.warn("[tint] real API error, falling back to stub:", err);
    }
  }
  // ── Deterministic stub ─────────────────────────────────────────────
  const vehicleCount = Math.max(1, req.vehicles?.length || 1);
  const declared = req.vehicles.reduce((sum, v) => sum + Number(v.declared_value || 0), 0);
  const raw = 40 + 15 * vehicleCount + 0.005 * declared;
  const amount = Math.min(250, Math.max(40, Math.round(raw)));
  return {
    quote_id: `stub_${Date.now()}_${vehicleCount}`,
    amount,
    currency: "USD",
    source: "stub",
  };
}
