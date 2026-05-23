import { useState, useEffect } from "react";
import { BrokerShell } from "./broker-shell";
import { useHvAuth } from "@/hooks/use-hv-auth";

// ── Types ──────────────────────────────────────────────────────────────────────
interface Payment {
  id: number;
  quote_id: string;
  order_number: string;
  status: string;
  customer_name: string;
  pickup_city: string;
  pickup_state: string;
  dropoff_city: string;
  dropoff_state: string;
  total_price: number;
  carrier_payment_amount: number;
  carrier_payment_terms: string;
  carrier_payment_method: string;
  delivered_at: string | null;
  created_at: string;
  roadsync_payee_id: string | null;
  roadsync_load_id: string | null;
  roadsync_transaction_id: string | null;
  roadsync_payment_status: string | null;
  roadsync_payment_method: string | null;
  roadsync_payment_eta: string | null;
  roadsync_amount: number | null;
  carrier_name: string;
  carrier_mc: string;
  carrier_dot: string;
  carrier_phone: string;
}

interface Stats {
  settled_count: string;
  settled_total: string;
  scheduled_count: string;
  scheduled_total: string;
  pending_count: string;
  pending_total: string;
  not_initiated_count: string;
  not_initiated_total: string;
}

interface DirectoryResult {
  id: number;
  payee_name: string;
  mc_number: string;
  dot_number: string;
  phone_number: string;
  address_city: string;
  address_state: string;
  is_verified: boolean;
  available_payment_types: string[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmt = (n: number | string | null | undefined) =>
  Number(n || 0).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 });

const fmtDate = (s: string | null) => {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const METHOD_LABELS: Record<string, string> = {
  ACH: "ACH Standard",
  ACH_NEXT_DAY: "ACH Next Day",
  ACH_SAME_DAY: "ACH Same Day",
  PAPER_CHECK: "Paper Check",
  RTP: "Real-Time Pay",
};

const METHOD_SPEEDS: Record<string, string> = {
  ACH: "3–5 days",
  ACH_NEXT_DAY: "Next business day",
  ACH_SAME_DAY: "Same day",
  PAPER_CHECK: "5–7 days",
  RTP: "Instant",
};

function StatusBadge({ status }: { status: string | null }) {
  if (!status) return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">
      <span className="w-1.5 h-1.5 rounded-full bg-muted" />Not Started
    </span>
  );
  const map: Record<string, { bg: string; dot: string; label: string }> = {
    SETTLED:   { bg: "bg-emerald-900/60 text-emerald-300", dot: "bg-emerald-400", label: "Settled" },
    SCHEDULED: { bg: "bg-blue-900/60 text-blue-300",     dot: "bg-blue-400",    label: "Scheduled" },
    PENDING:   { bg: "bg-amber-900/60 text-amber-300",   dot: "bg-amber-400",   label: "Pending" },
    FAILED:    { bg: "bg-red-900/60 text-red-300",       dot: "bg-red-400",     label: "Failed" },
  };
  const s = map[status] || { bg: "bg-muted text-muted-foreground", dot: "bg-muted", label: status };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${s.bg}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

// ── Pay Modal ─────────────────────────────────────────────────────────────────
function PayModal({
  order,
  onClose,
  onSuccess,
}: {
  order: Payment;
  onClose: () => void;
  onSuccess: (updated: Partial<Payment>) => void;
}) {
  const [method, setMethod] = useState("ACH_NEXT_DAY");
  const [scheduleDate, setScheduleDate] = useState("");
  const [amount, setAmount] = useState(String(order.carrier_payment_amount || order.roadsync_amount || ""));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const submit = async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/hv/orders/${order.id}/roadsync/initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ payment_method: method, schedule_date: scheduleDate || undefined, amount }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Payment initiation failed");
      setSuccess(true);
      setTimeout(() => {
        onSuccess({ roadsync_payment_status: d.status, roadsync_payment_method: method, roadsync_transaction_id: d.roadsync_transaction_id, roadsync_payment_eta: d.eta });
        onClose();
      }, 1500);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const methodOptions = [
    { value: "ACH_NEXT_DAY", label: "ACH Next Day", speed: "Next business day", fee: "No fee" },
    { value: "ACH_SAME_DAY", label: "ACH Same Day", speed: "Same day by 5 PM ET", fee: "$2.00" },
    { value: "ACH", label: "ACH Standard", speed: "3–5 business days", fee: "No fee" },
    { value: "PAPER_CHECK", label: "Paper Check", speed: "5–7 business days", fee: "$5.00" },
    { value: "RTP", label: "Real-Time Payment", speed: "Instant 24/7", fee: "$3.00" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" data-testid="pay-modal">
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-border flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <img src="/roadsync-logo.png" alt="RoadSync" className="h-5 object-contain" />
              <span className="text-muted-foreground text-sm">Pay</span>
            </div>
            <h3 className="text-foreground font-semibold text-lg">Initiate Carrier Payment</h3>
            <p className="text-muted-foreground text-sm mt-0.5">{order.order_number} · {order.carrier_name}</p>
          </div>
          <button onClick={onClose} data-testid="btn-close-pay-modal" className="text-muted-foreground hover:text-foreground transition-colors mt-1">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {/* Carrier card */}
          <div className="bg-muted/60 rounded-xl p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center flex-shrink-0">
              <svg className="w-5 h-5 text-orange-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-foreground font-semibold text-sm">{order.carrier_name}</div>
              <div className="text-muted-foreground text-xs">{order.carrier_mc} · DOT {order.carrier_dot}</div>
            </div>
            <div className="text-right">
              <div className="text-foreground font-bold text-lg">{fmt(amount)}</div>
              <div className="text-muted-foreground text-xs">Carrier payment</div>
            </div>
          </div>

          {/* Amount override */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Payment Amount</label>
            <input
              type="number"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              data-testid="input-payment-amount"
              className="w-full bg-muted border border-border text-foreground rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500"
              placeholder="0.00"
            />
          </div>

          {/* Payment method */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-2">Payment Method</label>
            <div className="space-y-2">
              {methodOptions.map(opt => (
                <label
                  key={opt.value}
                  data-testid={`radio-method-${opt.value}`}
                  className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${method === opt.value ? "border-orange-500 bg-orange-500/10" : "border-border bg-muted/40 hover:border-border"}`}
                >
                  <input type="radio" name="method" value={opt.value} checked={method === opt.value} onChange={() => setMethod(opt.value)} className="accent-orange-500" />
                  <div className="flex-1">
                    <div className="text-sm text-foreground font-medium">{opt.label}</div>
                    <div className="text-xs text-muted-foreground">{opt.speed}</div>
                  </div>
                  <div className="text-xs text-muted-foreground font-medium">{opt.fee}</div>
                </label>
              ))}
            </div>
          </div>

          {/* Schedule date (optional) */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Schedule Date <span className="text-muted-foreground">(optional — leave blank to process now)</span></label>
            <input
              type="date"
              value={scheduleDate}
              onChange={e => setScheduleDate(e.target.value)}
              data-testid="input-schedule-date"
              className="w-full bg-muted border border-border text-foreground rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500"
            />
          </div>

          {error && <div className="bg-red-900/40 border border-red-700 text-red-300 rounded-lg px-4 py-2.5 text-sm">{error}</div>}
          {success && (
            <div className="bg-emerald-900/40 border border-emerald-700 text-emerald-300 rounded-lg px-4 py-2.5 text-sm flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              Payment initiated successfully via RoadSync!
            </div>
          )}
        </div>

        <div className="px-6 pb-6 flex gap-3">
          <button onClick={onClose} data-testid="btn-cancel-pay" className="flex-1 px-4 py-2.5 rounded-lg border border-border text-foreground text-sm hover:border-border transition-colors">Cancel</button>
          <button onClick={submit} disabled={loading || success} data-testid="btn-confirm-pay" className="flex-1 px-4 py-2.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:bg-muted disabled:text-muted-foreground text-foreground text-sm font-medium transition-colors flex items-center justify-center gap-2">
            {loading ? (
              <><svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>Processing…</>
            ) : (
              <><img src="/roadsync-logo.png" alt="" className="h-4 object-contain brightness-0 invert" />Initiate via RoadSync</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Directory Search ───────────────────────────────────────────────────────────
function DirectorySearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DirectoryResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (query.length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/hv/roadsync/directory?query=${encodeURIComponent(query)}`, { credentials: "include" });
        if (r.ok) setResults(await r.json());
      } finally { setLoading(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <div className="bg-card border border-border rounded-2xl p-5" data-testid="directory-search">
      <div className="flex items-center gap-3 mb-4">
        <img src="/roadsync-logo.png" alt="RoadSync" className="h-5 object-contain" />
        <div>
          <h3 className="text-foreground font-semibold text-sm">Carrier Directory</h3>
          <p className="text-muted-foreground text-xs">Search 300,000+ verified carriers in the RoadSync network</p>
        </div>
      </div>
      <div className="relative mb-3">
        <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search by carrier name, MC#, or DOT#..."
          data-testid="input-directory-search"
          className="w-full bg-muted border border-border text-foreground rounded-lg pl-9 pr-4 py-2 text-sm focus:outline-none focus:border-orange-500 placeholder:text-muted-foreground"
        />
        {loading && <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-orange-400" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>}
      </div>
      {results.length > 0 && (
        <div className="space-y-2">
          {results.map(r => (
            <div key={r.id} data-testid={`directory-result-${r.id}`} className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg border border-border/50 hover:border-border transition-colors">
              <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-foreground text-sm font-medium">{r.payee_name}</span>
                  {r.is_verified && <span className="bg-emerald-900/60 text-emerald-300 text-[10px] px-1.5 py-0.5 rounded-full font-medium">Verified</span>}
                </div>
                <div className="text-muted-foreground text-xs">{r.mc_number} · DOT {r.dot_number} {r.address_city ? `· ${r.address_city}, ${r.address_state}` : ""}</div>
              </div>
              <div className="flex gap-1 flex-wrap justify-end">
                {r.available_payment_types.slice(0, 2).map(t => (
                  <span key={t} className="bg-muted text-foreground text-[10px] px-1.5 py-0.5 rounded font-mono">{t.replace("_", " ")}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {query.length >= 2 && !loading && results.length === 0 && (
        <div className="text-center py-6 text-muted-foreground text-sm">No carriers found matching "{query}"</div>
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function BrokerPayments() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "SETTLED" | "SCHEDULED" | "PENDING" | "none">("all");
  const [search, setSearch] = useState("");
  const [payOrder, setPayOrder] = useState<Payment | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [pr, sr] = await Promise.all([
        fetch("/api/hv/payments", { credentials: "include" }).then(r => r.json()),
        fetch("/api/hv/payments/stats", { credentials: "include" }).then(r => r.json()),
      ]);
      setPayments(Array.isArray(pr) ? pr : []);
      setStats(sr);
    } catch (e) {
      setPayments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const filtered = payments.filter(p => {
    if (filter === "SETTLED" && p.roadsync_payment_status !== "SETTLED") return false;
    if (filter === "SCHEDULED" && p.roadsync_payment_status !== "SCHEDULED") return false;
    if (filter === "PENDING" && p.roadsync_payment_status !== "PENDING") return false;
    if (filter === "none" && p.roadsync_payment_status !== null) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        p.order_number?.toLowerCase().includes(q) ||
        p.customer_name?.toLowerCase().includes(q) ||
        p.carrier_name?.toLowerCase().includes(q) ||
        p.pickup_city?.toLowerCase().includes(q) ||
        p.dropoff_city?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handlePaySuccess = (id: number, updates: Partial<Payment>) => {
    setPayments(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
    load();
  };

  const FILTER_TABS = [
    { key: "all", label: "All Loads" },
    { key: "SETTLED", label: `Settled (${stats?.settled_count || 0})` },
    { key: "SCHEDULED", label: `Scheduled (${stats?.scheduled_count || 0})` },
    { key: "PENDING", label: `Pending (${stats?.pending_count || 0})` },
    { key: "none", label: `Not Started (${stats?.not_initiated_count || 0})` },
  ] as const;

  return (
    <BrokerShell title="Payments">
      <div className="p-4 md:p-6 space-y-6 max-w-full">

        {/* Header ─────────────────────────────────────────────────────────── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-2xl font-bold text-foreground">Carrier Payments</h1>
              <div className="flex items-center gap-1.5 bg-muted border border-border rounded-lg px-3 py-1">
                <span className="text-muted-foreground text-xs">Powered by</span>
                <img src="/roadsync-logo.png" alt="RoadSync" className="h-4 object-contain" data-testid="img-roadsync-logo" />
              </div>
            </div>
            <p className="text-muted-foreground text-sm">Manage ACH, same-day, and real-time carrier payments via RoadSync</p>
          </div>
          <button
            onClick={load}
            data-testid="btn-refresh-payments"
            className="flex items-center gap-2 px-4 py-2 bg-muted hover:bg-muted border border-border text-foreground rounded-lg text-sm transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
            Refresh
          </button>
        </div>

        {/* Stats Cards ─────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Settled"
            value={fmt(stats?.settled_total)}
            sub={`${stats?.settled_count || 0} loads paid`}
            color="emerald"
            icon={<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
          />
          <StatCard
            label="Upcoming Payments"
            value={fmt(stats?.scheduled_total)}
            sub={`${stats?.scheduled_count || 0} scheduled`}
            color="blue"
            icon={<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
          />
          <StatCard
            label="Action Required"
            value={fmt(stats?.pending_total)}
            sub={`${stats?.pending_count || 0} pending`}
            color="amber"
            icon={<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>}
          />
          <StatCard
            label="Not Initiated"
            value={fmt(stats?.not_initiated_total)}
            sub={`${stats?.not_initiated_count || 0} loads`}
            color="slate"
            icon={<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" /></svg>}
          />
        </div>

        {/* Directory Search ─────────────────────────────────────────────────── */}
        <DirectorySearch />

        {/* Payments Table ──────────────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex gap-1 overflow-x-auto pb-0.5">
              {FILTER_TABS.map(t => (
                <button
                  key={t.key}
                  onClick={() => setFilter(t.key)}
                  data-testid={`filter-tab-${t.key}`}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    filter === t.key ? "bg-orange-500 text-foreground" : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search loads…"
                data-testid="input-search-payments"
                className="bg-muted border border-border text-foreground rounded-lg pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-orange-500 placeholder:text-muted-foreground w-44"
              />
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20">
              <svg className="w-8 h-8 animate-spin text-orange-400" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground text-sm">
              {search ? `No loads matching "${search}"` : "No loads in this category"}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">Order</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider hidden md:table-cell">Route</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider hidden lg:table-cell">Carrier</th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider hidden sm:table-cell">Method</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider hidden xl:table-cell">ETA / Settled</th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map(p => (
                    <>
                      <tr
                        key={p.id}
                        data-testid={`row-payment-${p.id}`}
                        className="hover:bg-muted/30 transition-colors cursor-pointer"
                        onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}
                      >
                        <td className="px-4 py-3.5">
                          <div className="text-foreground font-medium text-xs">{p.order_number}</div>
                          <div className="text-muted-foreground text-[11px]">{p.customer_name}</div>
                        </td>
                        <td className="px-4 py-3.5 hidden md:table-cell">
                          <div className="text-foreground text-xs">{p.pickup_city}, {p.pickup_state}</div>
                          <div className="text-muted-foreground text-[11px] flex items-center gap-1">
                            <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" /></svg>
                            {p.dropoff_city}, {p.dropoff_state}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 hidden lg:table-cell">
                          <div className="text-foreground text-xs">{p.carrier_name}</div>
                          <div className="text-muted-foreground text-[11px]">{p.carrier_mc}</div>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="text-foreground font-semibold text-sm">{fmt(p.roadsync_amount || p.carrier_payment_amount)}</div>
                          {p.roadsync_payment_status === "SETTLED" && (
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              <img src="/roadsync-logo.png" alt="" className="h-2.5 object-contain opacity-60" />
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 hidden sm:table-cell">
                          <div className="text-foreground text-xs">{p.roadsync_payment_method ? METHOD_LABELS[p.roadsync_payment_method] || p.roadsync_payment_method : "—"}</div>
                          {p.roadsync_payment_method && <div className="text-muted-foreground text-[11px]">{METHOD_SPEEDS[p.roadsync_payment_method]}</div>}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={p.roadsync_payment_status} />
                        </td>
                        <td className="px-4 py-3.5 hidden xl:table-cell text-xs text-muted-foreground">
                          {p.roadsync_payment_eta ? fmtDate(p.roadsync_payment_eta) : "—"}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          {(!p.roadsync_payment_status || p.roadsync_payment_status === "FAILED") ? (
                            <button
                              onClick={e => { e.stopPropagation(); setPayOrder(p); }}
                              data-testid={`btn-pay-${p.id}`}
                              className="px-3 py-1.5 bg-orange-500 hover:bg-orange-400 text-foreground text-xs rounded-lg font-medium transition-colors flex items-center gap-1.5 ml-auto"
                            >
                              <img src="/roadsync-logo.png" alt="" className="h-3 object-contain brightness-0 invert" />
                              Pay Now
                            </button>
                          ) : (
                            <button
                              onClick={e => { e.stopPropagation(); setExpandedId(expandedId === p.id ? null : p.id); }}
                              data-testid={`btn-view-${p.id}`}
                              className="px-3 py-1.5 bg-muted hover:bg-muted text-foreground text-xs rounded-lg font-medium transition-colors"
                            >
                              Details
                            </button>
                          )}
                        </td>
                      </tr>
                      {expandedId === p.id && (
                        <tr key={`expanded-${p.id}`} className="bg-muted/20">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 text-xs">
                              <DetailItem label="RoadSync Load ID" value={p.roadsync_load_id} mono />
                              <DetailItem label="Transaction ID" value={p.roadsync_transaction_id} mono />
                              <DetailItem label="Payee ID" value={p.roadsync_payee_id} mono />
                              <DetailItem label="Carrier DOT" value={p.carrier_dot} />
                              <DetailItem label="Carrier Phone" value={p.carrier_phone} />
                              <DetailItem label="Delivered" value={fmtDate(p.delivered_at)} />
                              <DetailItem label="Customer Total" value={fmt(p.total_price)} />
                              <DetailItem label="Carrier Terms" value={p.carrier_payment_terms?.replace("_", " ")} />
                              <DetailItem label="RoadSync ETA" value={fmtDate(p.roadsync_payment_eta)} />
                              <DetailItem label="Order Status" value={p.status} />
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="px-5 py-3 border-t border-border text-xs text-muted-foreground">
            Showing {filtered.length} of {payments.length} loads · Powered by <img src="/roadsync-logo.png" alt="RoadSync" className="inline h-3 object-contain ml-1 opacity-70" />
          </div>
        </div>
      </div>

      {payOrder && (
        <PayModal
          order={payOrder}
          onClose={() => setPayOrder(null)}
          onSuccess={(updates) => { handlePaySuccess(payOrder.id, updates); setPayOrder(null); }}
        />
      )}
    </BrokerShell>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, color, icon }: { label: string; value: string; sub: string; color: "emerald" | "blue" | "amber" | "slate"; icon: React.ReactNode }) {
  const colors = {
    emerald: { bg: "bg-emerald-900/20 border-emerald-800/40", icon: "text-emerald-400 bg-emerald-900/40", value: "text-emerald-300" },
    blue:    { bg: "bg-blue-900/20 border-blue-800/40",       icon: "text-blue-400 bg-blue-900/40",       value: "text-blue-300" },
    amber:   { bg: "bg-amber-900/20 border-amber-800/40",     icon: "text-amber-400 bg-amber-900/40",     value: "text-amber-300" },
    slate:   { bg: "bg-muted/40 border-border/40",     icon: "text-muted-foreground bg-muted",         value: "text-foreground" },
  }[color];
  return (
    <div data-testid={`stat-${label.toLowerCase().replace(/\s+/g, "-")}`} className={`rounded-2xl border p-4 ${colors.bg}`}>
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center mb-3 ${colors.icon}`}>{icon}</div>
      <div className={`text-xl font-bold ${colors.value}`}>{value}</div>
      <div className="text-muted-foreground text-xs mt-0.5">{label}</div>
      <div className="text-muted-foreground text-[11px] mt-0.5">{sub}</div>
    </div>
  );
}

function DetailItem({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div>
      <div className="text-muted-foreground text-[10px] uppercase tracking-wider mb-0.5">{label}</div>
      <div className={`text-foreground ${mono ? "font-mono text-[11px]" : "text-xs"}`}>{value || "—"}</div>
    </div>
  );
}
