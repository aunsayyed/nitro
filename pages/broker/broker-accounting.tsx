import { useState, useEffect, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

// ── Types ───────────────────────────────────────────────────────────────────
interface Entry {
  id: number; order_id?: number; quote_id?: string; customer_name?: string;
  type: string; amount: string; processing_fee: string;
  reference?: string; description?: string; payment_method?: string;
  payment_date?: string; status: string; notes?: string; created_at: string;
}

interface Summary {
  total_received: string; total_paid: string; total_fees: string; entry_count: number;
}

interface OrderResult {
  id: number; quote_id: string; customer_name?: string;
}

// ── Constants ───────────────────────────────────────────────────────────────
const ENTRY_TYPES = [
  { key: "payment_received", label: "Payment Received", color: "text-emerald-400", bg: "bg-emerald-950/50 border-emerald-800/40" },
  { key: "carrier_payment",  label: "Carrier Payment",  color: "text-red-400",     bg: "bg-red-950/50 border-red-800/40" },
  { key: "processing_fee",   label: "Processing Fee",   color: "text-amber-400",   bg: "bg-amber-950/50 border-amber-800/40" },
  { key: "refund",           label: "Refund",           color: "text-blue-400",    bg: "bg-blue-950/50 border-blue-800/40" },
  { key: "adjustment",       label: "Adjustment",       color: "text-purple-400",  bg: "bg-purple-950/50 border-purple-800/40" },
  { key: "other",            label: "Other",            color: "text-muted-foreground",   bg: "bg-muted border-border" },
];

const PAYMENT_METHODS = ["COD","Zelle","Venmo","Bank Transfer","Check","Wire","ACH","Credit Card","Other"];
const STATUS_OPTIONS  = ["completed","pending","failed","cancelled"];

function typeInfo(key: string) { return ENTRY_TYPES.find(t => t.key === key) || ENTRY_TYPES[ENTRY_TYPES.length - 1]; }
function fmtMoney(v?: string | number) {
  const n = parseFloat(String(v || 0));
  return isNaN(n) ? "$0.00" : n < 0 ? `-$${Math.abs(n).toFixed(2)}` : `$${n.toFixed(2)}`;
}
function fmtDate(d?: string | null) {
  if (!d) return "—";
  try { return format(parseISO(d), "MMM d, yyyy"); } catch { return d; }
}

const inputCls = "w-full px-4 py-2.5 bg-muted/60 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-orange-500 transition-colors";
const labelCls = "block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2";

// ── Add / Edit Entry Form ────────────────────────────────────────────────────
function EntryForm({ initial, onSave, onCancel }: {
  initial?: Partial<Entry>; onSave: () => void; onCancel: () => void;
}) {
  const [type, setType] = useState(initial?.type || "payment_received");
  const [amount, setAmount] = useState(initial?.amount ? String(parseFloat(initial.amount)) : "");
  const [fee, setFee] = useState(initial?.processing_fee ? String(parseFloat(initial.processing_fee)) : "");
  const [ref, setRef] = useState(initial?.reference || "");
  const [desc, setDesc] = useState(initial?.description || "");
  const [method, setMethod] = useState(initial?.payment_method || "");
  const [date, setDate] = useState(initial?.payment_date ? initial.payment_date.slice(0, 10) : "");
  const [status, setStatus] = useState(initial?.status || "completed");
  const [notes, setNotes] = useState(initial?.notes || "");
  const [orderId, setOrderId] = useState<number | undefined>(initial?.order_id);
  const [orderSearch, setOrderSearch] = useState(initial?.quote_id || "");
  const [orderResults, setOrderResults] = useState<OrderResult[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!orderSearch.trim() || orderId) { setOrderResults([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/hv/orders/search?q=${encodeURIComponent(orderSearch)}`);
      if (r.ok) setOrderResults(await r.json());
    }, 300);
    return () => clearTimeout(t);
  }, [orderSearch, orderId]);

  const save = async () => {
    if (!amount) { setErr("Amount is required"); return; }
    setSaving(true); setErr("");
    const body = { type, amount, processing_fee: fee || 0, reference: ref || null, description: desc || null, payment_method: method || null, payment_date: date || null, status, notes: notes || null, order_id: orderId || null };
    const url = initial?.id ? `/api/hv/accounting/${initial.id}` : "/api/hv/accounting";
    const r = await fetch(url, { method: initial?.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) { const d = await r.json(); setErr(d.error || "Save failed"); setSaving(false); return; }
    setSaving(false);
    onSave();
  };

  return (
    <div className="bg-card border border-border rounded-xl p-6 space-y-5">
      <h3 className="text-base font-semibold text-foreground">{initial?.id ? "Edit Entry" : "New Entry"}</h3>
      {err && <div className="bg-red-950/60 border border-red-800/40 text-red-300 text-sm px-4 py-3 rounded-lg">{err}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {/* Type */}
        <div>
          <label className={labelCls}>Entry Type</label>
          <select value={type} onChange={e => setType(e.target.value)} className={inputCls + " cursor-pointer"}>
            {ENTRY_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </div>

        {/* Order reference */}
        <div className="relative">
          <label className={labelCls}>Link to Order (optional)</label>
          {orderId ? (
            <div className="flex items-center gap-2">
              <div className="flex-1 px-4 py-2.5 bg-muted border border-border rounded-lg text-sm text-orange-400 font-mono font-bold">{orderSearch}</div>
              <button onClick={() => { setOrderId(undefined); setOrderSearch(""); }}
                className="p-2.5 bg-muted border border-border rounded-lg text-muted-foreground hover:text-foreground transition-colors">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          ) : (
            <div>
              <input value={orderSearch} onChange={e => setOrderSearch(e.target.value)}
                placeholder="Search by quote ID or customer…" className={inputCls} />
              {orderResults.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-card border border-border rounded-lg shadow-2xl overflow-hidden">
                  {orderResults.map(o => (
                    <button key={o.id} onClick={() => { setOrderId(o.id); setOrderSearch(o.quote_id); setOrderResults([]); }}
                      className="w-full text-left px-4 py-3 hover:bg-muted border-b border-border last:border-0 transition-colors">
                      <span className="font-mono text-sm font-bold text-orange-400">{o.quote_id}</span>
                      <span className="text-sm text-muted-foreground ml-2">{o.customer_name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Amount */}
        <div>
          <label className={labelCls}>Amount ($)</label>
          <input type="number" step="0.01" min="0" value={amount} onChange={e => setAmount(e.target.value)}
            placeholder="0.00" className={inputCls} />
        </div>

        {/* Processing fee */}
        <div>
          <label className={labelCls}>Processing Fee ($)</label>
          <input type="number" step="0.01" min="0" value={fee} onChange={e => setFee(e.target.value)}
            placeholder="0.00" className={inputCls} />
          <p className="text-xs text-muted-foreground mt-1">e.g. credit card, ACH, or platform fees</p>
        </div>

        {/* Reference # */}
        <div>
          <label className={labelCls}>Reference / Check #</label>
          <input value={ref} onChange={e => setRef(e.target.value)} placeholder="REF-001, CHK-1234…" className={inputCls} />
        </div>

        {/* Payment method */}
        <div>
          <label className={labelCls}>Payment Method</label>
          <select value={method} onChange={e => setMethod(e.target.value)} className={inputCls + " cursor-pointer"}>
            <option value="">— Select —</option>
            {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>

        {/* Date */}
        <div>
          <label className={labelCls}>Payment Date</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
        </div>

        {/* Status */}
        <div>
          <label className={labelCls}>Status</label>
          <select value={status} onChange={e => setStatus(e.target.value)} className={inputCls + " cursor-pointer"}>
            {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
          </select>
        </div>
      </div>

      {/* Description + notes */}
      <div>
        <label className={labelCls}>Description</label>
        <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Brief description of this entry…" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Internal Notes</label>
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
          className={inputCls + " resize-none"} placeholder="Private notes…" />
      </div>

      {/* Buttons */}
      <div className="flex items-center gap-3 pt-1">
        <button onClick={save} disabled={saving}
          className="px-6 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground font-bold text-sm rounded-lg transition-colors flex items-center gap-2">
          {saving ? <><div className="w-4 h-4 border-2 border-muted-foreground/40 border-t-transparent rounded-full animate-spin" />Saving…</> : initial?.id ? "Update Entry" : "Add Entry"}
        </button>
        <button onClick={onCancel} className="px-5 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground border border-border hover:border-border rounded-lg transition-colors">
          Cancel
        </button>
      </div>
    </div>
  );
}

// ── Summary cards ────────────────────────────────────────────────────────────
function SummaryCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color: string }) {
  return (
    <div className="bg-card border border-border rounded-xl px-5 py-4">
      <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">{label}</p>
      <p className={`text-2xl font-bold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
function AccountingContent() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [filterType, setFilterType] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterType) params.set("type", filterType);
    const [eRes, sRes] = await Promise.all([
      fetch(`/api/hv/accounting?${params}`),
      fetch("/api/hv/accounting/summary"),
    ]);
    if (eRes.ok) setEntries(await eRes.json());
    if (sRes.ok) setSummary(await sRes.json());
    setLoading(false);
  }, [filterType]);

  useEffect(() => { load(); }, [load]);

  const deleteEntry = async (id: number) => {
    if (!confirm("Delete this entry?")) return;
    await fetch(`/api/hv/accounting/${id}`, { method: "DELETE" });
    load();
  };

  const filtered = entries.filter(e => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (e.quote_id || "").toLowerCase().includes(q)
      || (e.customer_name || "").toLowerCase().includes(q)
      || (e.reference || "").toLowerCase().includes(q)
      || (e.description || "").toLowerCase().includes(q);
  });

  const net = summary ? parseFloat(summary.total_received) - parseFloat(summary.total_paid) : 0;

  return (
    <div className="space-y-6 max-w-7xl">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Accounting</h1>
          <p className="text-sm text-muted-foreground mt-1">Track payments, fees, and financial records</p>
        </div>
        {!showForm && !editing && (
          <button onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm rounded-lg transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
            New Entry
          </button>
        )}
      </div>

      {/* Summary cards */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <SummaryCard label="Total Received" value={fmtMoney(summary.total_received)} color="text-emerald-400" sub={`${summary.entry_count} entries`}/>
          <SummaryCard label="Total Paid Out" value={fmtMoney(summary.total_paid)} color="text-red-400" />
          <SummaryCard label="Processing Fees" value={fmtMoney(summary.total_fees)} color="text-amber-400" sub="All time"/>
          <SummaryCard label="Net" value={fmtMoney(net)} color={net >= 0 ? "text-emerald-400" : "text-red-400"} sub="Received minus paid"/>
        </div>
      )}

      {/* Form */}
      {(showForm || editing) && (
        <EntryForm
          initial={editing || undefined}
          onSave={() => { setShowForm(false); setEditing(null); load(); }}
          onCancel={() => { setShowForm(false); setEditing(null); }} />
      )}

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <svg className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search by order, customer, reference…"
            className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:border-orange-500 focus:outline-none" />
        </div>
        <select value={filterType} onChange={e => setFilterType(e.target.value)}
          className="px-4 py-2.5 bg-card border border-border rounded-lg text-sm text-foreground focus:outline-none focus:border-orange-500 cursor-pointer">
          <option value="">All Types</option>
          {ENTRY_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-20">
          <div className="w-7 h-7 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-background/40">
                  {["Type","Order","Date","Reference","Amount","Fee","Net","Method","Status",""].map(h => (
                    <th key={h} className="px-5 py-3.5 text-left text-xs font-bold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-5 py-16 text-center">
                      <p className="text-muted-foreground text-base font-medium">No entries yet</p>
                      <button onClick={() => setShowForm(true)} className="text-orange-400 text-sm hover:text-orange-300 mt-2 inline-block">
                        Add your first entry →
                      </button>
                    </td>
                  </tr>
                )}
                {filtered.map(e => {
                  const t = typeInfo(e.type);
                  const amt = parseFloat(e.amount || "0");
                  const fee = parseFloat(e.processing_fee || "0");
                  const net = ["payment_received"].includes(e.type) ? amt - fee : -(amt + fee);
                  return (
                    <tr key={e.id} className="border-b border-border/50 hover:bg-muted/20 transition-colors">
                      <td className="px-5 py-4">
                        <span className={`text-xs font-bold px-2.5 py-1 rounded border ${t.bg} ${t.color}`}>{t.label}</span>
                      </td>
                      <td className="px-5 py-4">
                        {e.quote_id
                          ? <a href={`/broker/orders/${e.order_id}`} className="font-mono text-sm font-bold text-orange-400 hover:text-orange-300">{e.quote_id}</a>
                          : <span className="text-muted-foreground text-sm">—</span>}
                        {e.customer_name && <div className="text-xs text-muted-foreground mt-0.5">{e.customer_name}</div>}
                      </td>
                      <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">{fmtDate(e.payment_date || e.created_at)}</td>
                      <td className="px-5 py-4 text-sm text-foreground font-mono">{e.reference || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-5 py-4 text-sm font-bold text-foreground tabular-nums whitespace-nowrap">{fmtMoney(e.amount)}</td>
                      <td className="px-5 py-4 text-sm text-amber-400 tabular-nums whitespace-nowrap">
                        {fee > 0 ? fmtMoney(fee) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className={`px-5 py-4 text-sm font-bold tabular-nums whitespace-nowrap ${net >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                        {fmtMoney(net)}
                      </td>
                      <td className="px-5 py-4 text-sm text-muted-foreground">{e.payment_method || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-5 py-4">
                        <span className={`text-xs font-bold px-2 py-1 rounded border uppercase ${
                          e.status === "completed" ? "bg-emerald-950/50 text-emerald-400 border-emerald-800/40" :
                          e.status === "pending"   ? "bg-yellow-950/50 text-yellow-400 border-yellow-800/40" :
                          e.status === "failed"    ? "bg-red-950/50 text-red-400 border-red-800/40" :
                          "bg-muted text-muted-foreground border-border"}`}>
                          {e.status}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <button onClick={() => { setEditing(e); setShowForm(false); }}
                            className="text-sm text-muted-foreground hover:text-foreground transition-colors font-medium">Edit</button>
                          <button onClick={() => deleteEntry(e.id)}
                            className="text-sm text-muted-foreground hover:text-red-400 transition-colors">Del</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BrokerAccounting() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Accounting">
          <AccountingContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
