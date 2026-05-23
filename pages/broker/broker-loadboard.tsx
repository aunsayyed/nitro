import { useState, useEffect, useCallback, useRef } from "react";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

// ── Types ───────────────────────────────────────────────────────────────────
interface OrderResult {
  id: number; quote_id: string; status: string;
  customer_name?: string; customer_phone?: string;
  pickup_city?: string; pickup_state?: string; pickup_zip?: string;
  dropoff_city?: string; dropoff_state?: string; dropoff_zip?: string;
  ship_date?: string; carrier_cost?: string; total_price?: string;
  vehicle_count?: number; pickup_date?: string; dropoff_date?: string;
}

interface PostedOrder {
  id: number; quote_id: string; customer_name?: string; customer_phone?: string;
  pickup_city?: string; pickup_state?: string; pickup_zip?: string;
  dropoff_city?: string; dropoff_state?: string; dropoff_zip?: string;
  vehicle_count?: number;
  total_amount?: string; payment_terms?: string; payment_method?: string;
  lp_notes?: string; posted_at?: string; lp_pickup_date?: string; lp_dropoff_date?: string;
  days_posted?: number; total_price?: string;
  fv_year?: string; fv_make?: string; fv_model?: string; fv_type?: string; fv_operable?: boolean;
  lp_id?: number; lp_status?: string; ct_bid_count?: number;
}

type LoadFilter = "all" | "bids" | "aging" | "fresh";

interface CarrierBid {
  id: number; load_post_id: number; company_id: number; status: string;
  proposed_amount: string; original_amount: string;
  proposed_payment_terms: string; original_payment_terms: string;
  notes?: string; created_at: string;
  carrier_name?: string; mc_number?: string; dot_number?: string;
  carrier_email?: string; carrier_phone?: string;
}

// ── Constants ───────────────────────────────────────────────────────────────
const PAYMENT_TERMS = [
  { key: "on_delivery", label: "On Delivery" }, { key: "2bd", label: "2 Business Days" },
  { key: "net5", label: "Net 5" }, { key: "net10", label: "Net 10" },
  { key: "net15", label: "Net 15" }, { key: "net30", label: "Net 30" },
];
const PAYMENT_METHODS = [
  { key: "cod", label: "COD" }, { key: "zelle", label: "Zelle" },
  { key: "venmo", label: "Venmo" }, { key: "bank", label: "Bank Transfer" },
  { key: "check", label: "Check" }, { key: "wire", label: "Wire" },
  { key: "roadsync", label: "RoadSync" },
];

// ── Helpers ─────────────────────────────────────────────────────────────────
function fmtDate(d?: string | null) {
  if (!d) return null;
  try { return format(parseISO(d), "MMM d, yyyy"); } catch { return d; }
}
function fmtAgo(d?: string | null) {
  if (!d) return null;
  try { return formatDistanceToNow(parseISO(d), { addSuffix: true }); } catch { return null; }
}
function fmtMoney(v?: string | null) {
  const n = parseFloat(String(v || "0"));
  return isNaN(n) || n === 0 ? null : `$${n.toLocaleString("en-US", { minimumFractionDigits: 0 })}`;
}

const inputCls = "w-full px-4 py-2.5 bg-muted/60 border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border transition-colors";
const selectCls = `${inputCls} cursor-pointer`;
const labelCls = "block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2";

// ── Order Detail Side Panel ──────────────────────────────────────────────────
function OrderDetailPanel({ order, onClose, onBidActioned }: { order: PostedOrder; onClose: () => void; onBidActioned: () => void }) {
  const termLabel = PAYMENT_TERMS.find(t => t.key === order.payment_terms)?.label;
  const methodLabel = PAYMENT_METHODS.find(m => m.key === order.payment_method)?.label;
  const [bids, setBids] = useState<CarrierBid[]>([]);
  const [bidsLoading, setBidsLoading] = useState(false);
  const [actioning, setActioning] = useState<number | null>(null);
  const [carrierLocation, setCarrierLocation] = useState<{ lat: string; lng: string; updated_at: string } | null>(null);
  const locIntervalRef = useRef<any>(null);

  useEffect(() => {
    if (!order.lp_id) return;
    setBidsLoading(true);
    fetch(`/api/hv/loadboard/${order.lp_id}/bids`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then(d => { setBids(d); setBidsLoading(false); })
      .catch(() => setBidsLoading(false));
  }, [order.lp_id, order.ct_bid_count]);

  useEffect(() => {
    if (!order.lp_id) return;
    const fetchLoc = () => {
      fetch(`/api/hv/loads/${order.lp_id}/location`, { credentials: "include" })
        .then(r => r.ok ? r.json() : null)
        .then(d => setCarrierLocation(d || null))
        .catch(() => {});
    };
    fetchLoc();
    locIntervalRef.current = setInterval(fetchLoc, 15000);
    return () => clearInterval(locIntervalRef.current);
  }, [order.lp_id]);

  const handleBid = async (bidId: number, status: "accepted" | "rejected") => {
    setActioning(bidId);
    await fetch(`/api/hv/loadboard/bids/${bidId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const r = await fetch(`/api/hv/loadboard/${order.lp_id}/bids`);
    if (r.ok) setBids(await r.json());
    setActioning(null);
    onBidActioned();
  };

  const bidTermLabel = (key: string) => PAYMENT_TERMS.find(t => t.key === key)?.label || key;
  const vehicleDesc = () => {
    const parts = [order.fv_year, order.fv_make, order.fv_model, order.fv_type].filter(Boolean);
    if (!parts.length) return `${order.vehicle_count ?? 1} Vehicle${(order.vehicle_count ?? 1) !== 1 ? "s" : ""}`;
    const base = parts.join(" ");
    return (order.vehicle_count ?? 1) > 1 ? `${base} +${(order.vehicle_count ?? 1) - 1} more` : base;
  };

  return (
    <div className="flex flex-col h-full">
      {/* Panel header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Load ID</span>
            <span className="font-mono text-base font-bold text-orange-400">{order.quote_id}</span>
          </div>
          {order.customer_name && <p className="text-sm text-muted-foreground mt-0.5">{order.customer_name}</p>}
        </div>
        <button onClick={onClose}
          className="p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">

        {/* Route */}
        <div>
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Route</p>
          <div className="space-y-1">
            <div className="flex items-start gap-3">
              <span className="w-3 h-3 rounded-full bg-orange-400 flex-shrink-0 mt-1" />
              <div>
                <div className="text-base font-semibold text-foreground">
                  {[order.pickup_city, order.pickup_state].filter(Boolean).join(", ") || "—"}
                </div>
                {order.pickup_zip && <div className="text-sm text-muted-foreground">{order.pickup_zip}</div>}
              </div>
            </div>
            <div className="ml-1.5 pl-3.5 border-l-2 border-dashed border-border h-5" />
            <div className="flex items-start gap-3">
              <span className="w-3 h-3 rounded-full bg-emerald-400 flex-shrink-0 mt-1" />
              <div>
                <div className="text-base font-semibold text-foreground">
                  {[order.dropoff_city, order.dropoff_state].filter(Boolean).join(", ") || "—"}
                </div>
                {order.dropoff_zip && <div className="text-sm text-muted-foreground">{order.dropoff_zip}</div>}
              </div>
            </div>
          </div>
        </div>

        {/* Vehicle */}
        <div>
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Vehicle</p>
          <div className="text-sm font-medium text-foreground">{vehicleDesc()}</div>
          {order.fv_operable === false && (
            <span className="mt-1.5 inline-block text-xs font-bold text-amber-400 bg-amber-950/50 border border-amber-700/40 px-2.5 py-1 rounded">
              INOPERABLE
            </span>
          )}
        </div>

        {/* Carrier pay */}
        <div>
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Carrier Pay</p>
          <div className="text-3xl font-bold text-foreground tabular-nums">{fmtMoney(order.total_amount) || "—"}</div>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {methodLabel && (
              <span className="text-xs font-bold text-foreground bg-muted border border-border px-3 py-1 rounded">
                {methodLabel}
              </span>
            )}
            {termLabel && (
              <span className="text-xs font-semibold text-muted-foreground bg-muted border border-border px-3 py-1 rounded">
                {termLabel}
              </span>
            )}
          </div>
        </div>

        {/* Dates */}
        <div>
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Timing</p>
          <div className="space-y-2">
            {order.posted_at && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Posted</span>
                <span className="text-foreground font-medium">{fmtAgo(order.posted_at)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Available</span>
              <span className="text-foreground font-medium">
                {order.lp_pickup_date ? fmtDate(order.lp_pickup_date) : "ASAP"}
              </span>
            </div>
            {order.lp_dropoff_date && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Drop-off by</span>
                <span className="text-foreground font-medium">{fmtDate(order.lp_dropoff_date)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Notes */}
        {order.lp_notes && (
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Notes</p>
            <p className="text-sm text-foreground leading-relaxed">{order.lp_notes}</p>
          </div>
        )}

        {/* Carrier Bids */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Carrier Bids</p>
            {bids.length > 0 && (
              <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-full">
                {bids.length}
              </span>
            )}
          </div>
          {bidsLoading ? (
            <div className="flex justify-center py-4">
              <div className="w-4 h-4 border-2 border-border border-t-foreground rounded-full animate-spin" />
            </div>
          ) : bids.length === 0 ? (
            <div className="border border-dashed border-border rounded-lg px-4 py-5 text-center">
              <p className="text-xs text-muted-foreground">No bids received yet</p>
            </div>
          ) : (
            <div className="space-y-2">
              {bids.map(bid => {
                const isPending = bid.status === "pending";
                const isAccepted = bid.status === "accepted";
                const isRejected = bid.status === "rejected";
                const isActioning = actioning === bid.id;
                return (
                  <div key={bid.id} className={`border rounded-lg overflow-hidden ${isAccepted ? "border-emerald-700/50 bg-emerald-950/20" : isRejected ? "border-border opacity-60" : "border-border bg-muted/30"}`}>
                    {/* Bid header */}
                    <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">
                          {bid.carrier_name || "Unknown Carrier"}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          {bid.mc_number && <span className="text-xs text-muted-foreground">MC {bid.mc_number}</span>}
                          {bid.dot_number && <span className="text-xs text-muted-foreground">DOT {bid.dot_number}</span>}
                        </div>
                      </div>
                      {isAccepted && (
                        <span className="text-xs font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-700/40 px-2 py-0.5 rounded flex-shrink-0">Accepted</span>
                      )}
                      {isRejected && (
                        <span className="text-xs font-bold text-muted-foreground bg-muted border border-border px-2 py-0.5 rounded flex-shrink-0">Rejected</span>
                      )}
                    </div>
                    {/* Bid amount */}
                    <div className="px-3 pb-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xl font-bold text-foreground tabular-nums">
                          {bid.proposed_amount ? `$${parseFloat(bid.proposed_amount).toLocaleString()}` : fmtMoney(bid.original_amount) || "—"}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">{bidTermLabel(bid.proposed_payment_terms || bid.original_payment_terms)}</div>
                      </div>
                      {bid.proposed_amount && parseFloat(bid.proposed_amount) !== parseFloat(bid.original_amount) && (
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground line-through">${parseFloat(bid.original_amount).toLocaleString()}</div>
                          <div className="text-xs text-orange-400 font-semibold">Counter</div>
                        </div>
                      )}
                    </div>
                    {bid.notes && (
                      <div className="px-3 pb-2 text-xs text-muted-foreground italic border-t border-border/60 pt-2">{bid.notes}</div>
                    )}
                    {/* Actions */}
                    {isPending && (
                      <div className="px-3 pb-3 flex gap-2">
                        <button onClick={() => handleBid(bid.id, "accepted")} disabled={isActioning}
                          className="flex-1 py-1.5 text-xs font-bold text-emerald-400 border border-emerald-700/50 hover:bg-emerald-950/40 rounded transition-colors disabled:opacity-50">
                          {isActioning ? "…" : "Accept"}
                        </button>
                        <button onClick={() => handleBid(bid.id, "rejected")} disabled={isActioning}
                          className="flex-1 py-1.5 text-xs font-bold text-muted-foreground border border-border hover:bg-muted rounded transition-colors disabled:opacity-50">
                          {isActioning ? "…" : "Decline"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {/* Carrier Live Location */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Carrier Location</p>
            {carrierLocation && (
              <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse inline-block" />
                Live
              </span>
            )}
          </div>
          {carrierLocation ? (
            <div>
              <iframe
                src={`https://www.openstreetmap.org/export/embed.html?bbox=${parseFloat(carrierLocation.lng)-0.35},${parseFloat(carrierLocation.lat)-0.25},${parseFloat(carrierLocation.lng)+0.35},${parseFloat(carrierLocation.lat)+0.25}&layer=mapnik&marker=${carrierLocation.lat},${carrierLocation.lng}`}
                className="w-full rounded-lg border border-border"
                style={{ height: "200px" }}
                title="Carrier location"
              />
              <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1.5">
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                Updated {new Date(carrierLocation.updated_at).toLocaleTimeString()} · refreshes every 15s
              </p>
              <a
                href={`https://www.google.com/maps?q=${carrierLocation.lat},${carrierLocation.lng}`}
                target="_blank" rel="noreferrer"
                className="mt-2 flex items-center gap-1.5 text-xs text-orange-400 hover:text-orange-300 transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/></svg>
                Open in Google Maps
              </a>
            </div>
          ) : (
            <div className="border border-dashed border-border rounded-lg px-4 py-5 text-center">
              <svg className="w-6 h-6 text-foreground mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z"/></svg>
              <p className="text-xs text-muted-foreground">Carrier hasn't started sharing location yet</p>
            </div>
          )}
        </div>

      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t border-border flex-shrink-0">
        <a href={`/broker/orders/${order.id}`}
          className="w-full flex items-center justify-center gap-2 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-sm rounded-lg transition-colors">
          View Full Order
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
        </a>
      </div>
    </div>
  );
}

// ── Load board row (Cargado-inspired clean layout) ───────────────────────────
function LoadRow({ order, onSelect }: {
  order: PostedOrder; onSelect: (o: PostedOrder) => void;
}) {
  const days = Math.floor(Number(order.days_posted ?? 0));
  const aging = days >= 7;

  const vehicleDesc = () => {
    const parts = [order.fv_year, order.fv_make, order.fv_model].filter(Boolean);
    if (!parts.length) return `${order.vehicle_count ?? 1} Vehicle${(order.vehicle_count ?? 1) > 1 ? "s" : ""}`;
    const base = parts.join(" ");
    return (order.vehicle_count ?? 1) > 1 ? `${base} +${(order.vehicle_count ?? 1) - 1}` : base;
  };

  const termLabel = PAYMENT_TERMS.find(t => t.key === order.payment_terms)?.label;
  const methodLabel = PAYMENT_METHODS.find(m => m.key === order.payment_method)?.label;
  const equipmentLabel = order.fv_type
    ? order.fv_type.charAt(0).toUpperCase() + order.fv_type.slice(1)
    : "Auto Carrier";

  const originLine = [order.pickup_city, order.pickup_state].filter(Boolean).join(", ");
  const destLine   = [order.dropoff_city, order.dropoff_state].filter(Boolean).join(", ");
  const bids = order.ct_bid_count ?? 0;

  const routeLabel = `${originLine || "unknown origin"} to ${destLine || "unknown destination"}`;
  return (
    <div
      onClick={() => onSelect(order)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(order);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Load ${order.quote_id}, ${routeLabel}, carrier pay ${fmtMoney(order.total_amount) || "not set"}, ${bids} ${bids === 1 ? "bid" : "bids"}`}
      data-testid={`row-load-${order.id}`}
      className="group grid grid-cols-12 gap-4 items-center px-5 sm:px-6 py-4 border-b border-border/60 last:border-b-0 cursor-pointer hover:bg-muted/30 focus:outline-none focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-inset transition-colors">

      {/* ── Col 1: Load tag + Quote ID + customer (col-span 2) ── */}
      <div className="col-span-12 sm:col-span-2 flex sm:flex-col items-center sm:items-start gap-3 sm:gap-1">
        <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-primary bg-primary/10 border border-primary/20 rounded">
          Load
        </span>
        <a href={`/broker/orders/${order.id}`} onClick={(e) => e.stopPropagation()}
          className="font-mono text-xs font-semibold text-primary hover:underline truncate max-w-full"
          data-testid={`link-quote-${order.id}`}>
          {order.quote_id}
        </a>
      </div>

      {/* ── Col 2: Route (col-span 4) ── */}
      <div className="col-span-12 sm:col-span-4 min-w-0">
        <div className="text-[15px] font-bold text-foreground leading-tight truncate">
          <span>{originLine || "—"}</span>
          <span className="mx-1.5 text-muted-foreground font-normal">→</span>
          <span>{destLine || "—"}</span>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground truncate">
          {order.customer_name
            ? <>{order.customer_name}{order.pickup_zip ? <> · {order.pickup_zip}</> : null}</>
            : (order.pickup_zip || "—")}
        </div>
      </div>

      {/* ── Col 3: Pickup / Delivery (col-span 2) ── */}
      <div className="col-span-6 sm:col-span-2 min-w-0">
        <div className="text-xs">
          <span className="font-semibold text-foreground">Pickup:</span>{" "}
          <span className="text-muted-foreground">
            {order.lp_pickup_date ? fmtDate(order.lp_pickup_date) : "ASAP"}
          </span>
        </div>
        <div className="text-xs mt-0.5">
          <span className="font-semibold text-foreground">Delivery:</span>{" "}
          <span className="text-muted-foreground">
            {order.lp_dropoff_date ? fmtDate(order.lp_dropoff_date) : "FCFS"}
          </span>
        </div>
      </div>

      {/* ── Col 4: Equipment / count (col-span 2) ── */}
      <div className="col-span-6 sm:col-span-2 min-w-0">
        <div className="text-[13px] font-semibold text-foreground truncate">{equipmentLabel}</div>
        <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
          <span>{vehicleDesc()}</span>
          {order.fv_operable === false && (
            <span className="text-[10px] font-bold text-amber-500 bg-amber-500/10 border border-amber-500/20 px-1.5 py-px rounded">
              INOP
            </span>
          )}
        </div>
      </div>

      {/* ── Col 5: Carrier Pay + bid CTA (col-span 2) ── */}
      <div className="col-span-12 sm:col-span-2 flex sm:flex-col items-center sm:items-end gap-3 sm:gap-1.5 justify-end">
        <div className="text-right">
          <div className="text-[17px] font-bold text-foreground tabular-nums leading-tight">
            {fmtMoney(order.total_amount) || "—"}
          </div>
          <div className="hidden sm:block text-[10px] uppercase tracking-wide text-muted-foreground mt-0.5">
            Carrier pay
          </div>
        </div>
        <div className="flex items-center gap-2 sm:flex-col sm:items-end sm:gap-1">
          {bids > 0 ? (
            <span data-testid={`badge-bids-${order.id}`}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-500 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
              {bids} {bids === 1 ? "bid" : "bids"}
            </span>
          ) : (
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Awaiting bids
            </span>
          )}
          {aging && (
            <span className="text-[10px] font-bold text-amber-500 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full uppercase tracking-wide">
              {days}d aging
            </span>
          )}
        </div>
      </div>

      {/* ── Helper meta line (full width) ── */}
      <div className="col-span-12 -mt-2 flex items-center gap-3 text-[11px] text-muted-foreground flex-wrap">
        {order.posted_at && (
          <span className="flex items-center gap-1">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            Posted {fmtAgo(order.posted_at)}
          </span>
        )}
        {methodLabel && <span>· {methodLabel}</span>}
        {termLabel && <span>· {termLabel}</span>}
        {order.lp_notes && (
          <span className="truncate max-w-md">· {order.lp_notes}</span>
        )}
        <span className="ml-auto text-primary opacity-0 group-hover:opacity-100 transition-opacity font-semibold">
          View details →
        </span>
      </div>
    </div>
  );
}

// ── Post new order form (collapsible) ────────────────────────────────────────
function PostForm({ onPosted }: { onPosted: () => void }) {
  const [open, setOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<OrderResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderResult | null>(null);
  const [amount, setAmount] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [dropoffDate, setDropoffDate] = useState("");
  const [terms, setTerms] = useState("on_delivery");
  const [method, setMethod] = useState("cod");
  const [notes, setNotes] = useState("");
  const [posting, setPosting] = useState(false);
  const [postErr, setPostErr] = useState("");
  const [postOk, setPostOk] = useState(false);

  useEffect(() => {
    if (!searchQ.trim()) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      const r = await fetch(`/api/hv/orders/search?q=${encodeURIComponent(searchQ)}`);
      if (r.ok) setSearchResults(await r.json());
      setSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQ]);

  const selectOrder = (o: OrderResult) => {
    setSelectedOrder(o);
    setSearchQ(o.quote_id);
    setSearchResults([]);
    setAmount(o.carrier_cost ? String(parseFloat(o.carrier_cost)) : o.total_price ? String(parseFloat(o.total_price)) : "");
    setPickupDate(o.pickup_date ? o.pickup_date.slice(0, 10) : o.ship_date ? o.ship_date.slice(0, 10) : "");
    setDropoffDate(o.dropoff_date ? o.dropoff_date.slice(0, 10) : "");
    setPostErr(""); setPostOk(false);
  };

  const clearOrder = () => { setSelectedOrder(null); setSearchQ(""); setSearchResults([]); };

  const post = async () => {
    if (!selectedOrder || !amount) return;
    setPosting(true); setPostErr(""); setPostOk(false);
    const r = await fetch(`/api/hv/orders/${selectedOrder.id}/post`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ total_amount: amount, payment_terms: terms, payment_method: method, notes, pickup_date: pickupDate || null, dropoff_date: dropoffDate || null }),
    });
    const d = await r.json();
    if (!r.ok) { setPostErr(d.error || "Failed to post"); setPosting(false); return; }
    setPostOk(true);
    clearOrder(); setAmount(""); setPickupDate(""); setDropoffDate(""); setNotes("");
    setPosting(false); setOpen(false);
    onPosted();
  };

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      {/* Clickable header — always visible */}
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-6 py-4 hover:bg-muted/40 transition-colors">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-orange-500/15 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-orange-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
          </div>
          <div className="text-left">
            <div className="text-base font-semibold text-foreground">Post New Order</div>
            <div className="text-sm text-muted-foreground">Search for an order and post it to the load board</div>
          </div>
        </div>
        <svg className={`w-5 h-5 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </button>

      {/* Expandable body */}
      {open && (
        <div className="border-t border-border">
          {postOk && (
            <div className="mx-6 mt-5 flex items-center gap-3 bg-emerald-950/60 border border-emerald-800/40 text-emerald-300 text-sm font-medium px-4 py-3 rounded-lg">
              <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              Order posted to the load board successfully.
            </div>
          )}
          {postErr && (
            <div className="mx-6 mt-5 bg-red-950/60 border border-red-800/40 text-red-300 text-sm px-4 py-3 rounded-lg">{postErr}</div>
          )}

          <div className="p-6 grid lg:grid-cols-2 gap-x-10 gap-y-5">
            {/* Left: search + preview */}
            <div className="space-y-5">
              <div>
                <label className={labelCls}>Search Order</label>
                <div className="relative">
                  <svg className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
                  <input value={searchQ} onChange={e => { setSearchQ(e.target.value); setSelectedOrder(null); }}
                    placeholder="Quote ID, customer name, or phone…"
                    className="w-full pl-10 pr-10 py-2.5 bg-muted/60 border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border transition-colors" />
                  {searching && <div className="absolute right-3.5 top-3 w-4 h-4 border-2 border-muted-foreground/40 border-t-transparent rounded-full animate-spin" />}
                  {selectedOrder && !searching && (
                    <button onClick={clearOrder} className="absolute right-3.5 top-3 text-muted-foreground hover:text-foreground">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  )}
                </div>
                {searchResults.length > 0 && (
                  <div className="mt-1 border border-border rounded-md overflow-hidden bg-card shadow-2xl z-10 relative">
                    {searchResults.map(o => (
                      <button key={o.id} onClick={() => selectOrder(o)}
                        className="w-full text-left px-5 py-3.5 hover:bg-muted border-b border-border last:border-0 transition-colors">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-orange-400">{o.quote_id}</span>
                              <span className={`text-xs font-bold px-2 py-0.5 rounded uppercase ${o.status === "new" ? "bg-blue-500/15 text-blue-400" : "bg-yellow-500/15 text-yellow-400"}`}>{o.status}</span>
                            </div>
                            <div className="text-sm text-muted-foreground mt-0.5">
                              {o.customer_name || "—"} · {[o.pickup_city, o.pickup_state].filter(Boolean).join(", ")} → {[o.dropoff_city, o.dropoff_state].filter(Boolean).join(", ")}
                            </div>
                          </div>
                          <span className="text-sm text-foreground font-semibold flex-shrink-0">
                            {o.total_price ? `$${parseFloat(o.total_price).toLocaleString()}` : ""}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedOrder ? (
                <div className="border border-border rounded-lg overflow-hidden">
                  <div className="bg-muted/50 px-5 py-3 border-b border-border flex items-center justify-between">
                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Selected Order</span>
                    <span className="font-mono text-sm font-bold text-orange-400">{selectedOrder.quote_id}</span>
                  </div>
                  <div className="grid grid-cols-2">
                    {[
                      ["Customer", selectedOrder.customer_name || "—"],
                      ["Vehicles", String(selectedOrder.vehicle_count ?? 0)],
                      ["Pickup", [selectedOrder.pickup_city, selectedOrder.pickup_state].filter(Boolean).join(", ") || "—"],
                      ["Drop-off", [selectedOrder.dropoff_city, selectedOrder.dropoff_state].filter(Boolean).join(", ") || "—"],
                    ].map(([k, v]) => (
                      <div key={k} className="px-5 py-3 border-b border-border">
                        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-0.5">{k}</div>
                        <div className="text-sm text-foreground font-medium truncate">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="border border-dashed border-border rounded-lg px-5 py-8 text-center">
                  <p className="text-sm text-muted-foreground">Search and select an order above to continue</p>
                </div>
              )}
            </div>

            {/* Right: form fields */}
            <div className="space-y-5">
              <div>
                <label className={labelCls}>Carrier Pay Amount ($)</label>
                <input type="number" value={amount} onChange={e => setAmount(e.target.value)}
                  placeholder="0.00" className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Pickup Date</label>
                  <input type="date" value={pickupDate} onChange={e => setPickupDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Drop-off Date</label>
                  <input type="date" value={dropoffDate} onChange={e => setDropoffDate(e.target.value)} className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Payment Terms</label>
                  <select value={terms} onChange={e => setTerms(e.target.value)} className={selectCls}>
                    {PAYMENT_TERMS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Payment Method</label>
                  <select value={method} onChange={e => setMethod(e.target.value)} className={selectCls}>
                    {PAYMENT_METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={labelCls}>Notes / Instructions</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3}
                  className={`${inputCls} resize-none`} placeholder="Special instructions for carriers…" />
              </div>
              <button onClick={post} disabled={posting || !selectedOrder || !amount}
                className="w-full py-3 bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground font-bold text-sm rounded-lg transition-colors flex items-center justify-center gap-2">
                {posting
                  ? <><div className="w-4 h-4 border-2 border-muted-foreground/40 border-t-transparent rounded-full animate-spin" />Posting…</>
                  : "Post to Load Board"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Filter pill ──────────────────────────────────────────────────────────────
function FilterPill({ active, onClick, label, count, testId }: {
  active: boolean; onClick: () => void; label: string; count: number; testId: string;
}) {
  return (
    <button
      onClick={onClick}
      data-testid={testId}
      className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-sm font-semibold rounded-full border transition-colors
        ${active
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-card text-foreground border-border hover:border-foreground/60"}`}>
      <span>{label}</span>
      <span className={`text-[11px] font-bold tabular-nums px-1.5 rounded
        ${active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
        {count}
      </span>
    </button>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
function LoadBoardContent() {
  const [postedOrders, setPostedOrders] = useState<PostedOrder[]>([]);
  const [lbLoading, setLbLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<PostedOrder | null>(null);
  const [filter, setFilter] = useState<LoadFilter>("all");
  const [searchQ, setSearchQ] = useState("");

  const loadBoard = useCallback(async () => {
    setLbLoading(true);
    const r = await fetch("/api/hv/loadboard");
    if (r.ok) setPostedOrders(await r.json());
    setLbLoading(false);
  }, []);

  useEffect(() => { loadBoard(); }, [loadBoard]);

  // ── Counts ────────────────────────────────────────────────────────────────
  const counts = {
    all: postedOrders.length,
    bids: postedOrders.filter(o => (o.ct_bid_count ?? 0) > 0).length,
    aging: postedOrders.filter(o => Math.floor(Number(o.days_posted ?? 0)) >= 7).length,
    fresh: postedOrders.filter(o => Math.floor(Number(o.days_posted ?? 0)) < 1).length,
  };
  const totalCarrierPay = postedOrders.reduce((s, o) => s + (parseFloat(o.total_amount || "0") || 0), 0);

  // ── Filtering ─────────────────────────────────────────────────────────────
  const visible = postedOrders.filter(o => {
    const days = Math.floor(Number(o.days_posted ?? 0));
    if (filter === "bids" && (o.ct_bid_count ?? 0) === 0) return false;
    if (filter === "aging" && days < 7) return false;
    if (filter === "fresh" && days >= 1) return false;
    if (searchQ.trim()) {
      const q = searchQ.toLowerCase();
      const haystack = [
        o.quote_id, o.customer_name,
        o.pickup_city, o.pickup_state, o.pickup_zip,
        o.dropoff_city, o.dropoff_state, o.dropoff_zip,
        o.fv_year, o.fv_make, o.fv_model, o.fv_type,
      ].filter(Boolean).join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const handleSelect = (o: PostedOrder) => {
    setSelectedOrder(prev => prev?.id === o.id ? null : o);
  };

  return (
    <div className="space-y-5 min-h-0">
      {/* ── Page header ────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground" data-testid="text-page-title">Load Board</h1>
          <p className="text-sm text-muted-foreground mt-1">
            <span data-testid="text-load-count" className="font-semibold text-foreground">{postedOrders.length}</span>
            {" "}active load{postedOrders.length !== 1 ? "s" : ""} ·
            {" "}<span className="font-semibold text-foreground tabular-nums" data-testid="text-total-carrier-pay">
              ${totalCarrierPay.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
            {" "}carrier pay outstanding
          </p>
        </div>
        <a href="/broker/dispatch" data-testid="link-dispatch"
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-foreground border border-border hover:border-foreground rounded-lg transition-colors">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>
          Dispatch
        </a>
      </div>

      {selectedOrder ? (
        /* ── Inline order detail card (replaces list) ───────────────────── */
        <div className="space-y-3" data-testid="card-order-detail-inline">
          <button
            onClick={() => setSelectedOrder(null)}
            data-testid="button-back-to-loads"
            className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
            Back to load board
          </button>
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <OrderDetailPanel order={selectedOrder} onClose={() => setSelectedOrder(null)} onBidActioned={loadBoard} />
          </div>
        </div>
      ) : (
        /* ── Loads list ─────────────────────────────────────────────────── */
        <>
          <PostForm onPosted={loadBoard} />

          {/* Search + filter bar */}
          <div className="bg-card border border-border rounded-xl px-4 sm:px-5 py-3 flex flex-col lg:flex-row gap-3 lg:items-center">
            <div className="relative flex-1 min-w-0">
              <svg className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
              <input
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                placeholder="Search by quote ID, customer, city, vehicle…"
                data-testid="input-search"
                className="w-full pl-10 pr-10 py-2.5 bg-muted/50 border border-transparent focus:border-border focus:bg-background rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none transition-colors" />
              {searchQ && (
                <button
                  onClick={() => setSearchQ("")}
                  aria-label="Clear search"
                  data-testid="button-clear-search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded">
                  <svg className="w-4 h-4" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <FilterPill testId="filter-all"   active={filter === "all"}   onClick={() => setFilter("all")}   label="All loads"  count={counts.all} />
              <FilterPill testId="filter-bids"  active={filter === "bids"}  onClick={() => setFilter("bids")}  label="With bids"  count={counts.bids} />
              <FilterPill testId="filter-fresh" active={filter === "fresh"} onClick={() => setFilter("fresh")} label="Fresh"      count={counts.fresh} />
              <FilterPill testId="filter-aging" active={filter === "aging"} onClick={() => setFilter("aging")} label="Aging 7d+"  count={counts.aging} />
            </div>
          </div>

          {/* Results list */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            {lbLoading ? (
              <div className="flex justify-center py-16">
                <div className="w-6 h-6 border-2 border-border border-t-foreground rounded-full animate-spin" />
              </div>
            ) : visible.length === 0 ? (
              <div className="px-6 py-16 text-center" data-testid="text-empty-state">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-muted/60 border border-border mb-4">
                  <svg className="w-6 h-6 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" />
                  </svg>
                </div>
                <p className="text-sm font-semibold text-foreground">
                  {postedOrders.length === 0
                    ? "No active loads on the board"
                    : searchQ
                      ? "No loads match your search"
                      : "No loads in this filter"}
                </p>
                <p className="text-xs text-muted-foreground mt-1.5 max-w-md mx-auto">
                  {postedOrders.length === 0
                    ? "Use the Post New Order panel above to put your first load in front of carriers."
                    : "Try clearing the search or selecting a different filter."}
                </p>
              </div>
            ) : (
              <>
                {visible.map(o => (
                  <LoadRow key={o.id} order={o} onSelect={handleSelect} />
                ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function BrokerLoadBoard() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Load Board">
          <LoadBoardContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
