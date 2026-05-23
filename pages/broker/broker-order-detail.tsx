import { useState, useEffect, useCallback } from "react";
import { useParams } from "wouter";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import { TintBadge } from "@/components/tint-badge";

interface Vehicle { id: number; year?: string; make?: string; model?: string; vin?: string; operable?: boolean; size?: string; carrier_cost?: string; broker_fee?: string; total_price?: string; }
interface LoadPost { id: number; status: string; total_amount?: string; payment_terms?: string; payment_method?: string; notes?: string; pickup_date?: string; dropoff_date?: string; posted_at: string; }
interface Bid { id: number; proposed_amount?: string; original_amount?: string; proposed_payment_terms?: string; original_payment_terms?: string; notes?: string; status: string; bid_type?: string; pickup_date?: string; dropoff_date?: string; created_at: string; carrier_name?: string; mc_number?: string; dot_number?: string; carrier_email?: string; carrier_phone?: string; }
interface PaymentEntry { id: string; method: string; amount: string; processing_fee: boolean; fee_percent: string; reference: string; }
interface OrderPayment { id: string; method: string; amount: string; date: string; reference: string; note: string; }
interface Order {
  id: number; lead_id?: number; quote_id: string; status: string; source?: string;
  customer_name?: string; customer_email?: string; customer_phone?: string;
  pickup_address?: string; pickup_city?: string; pickup_state?: string; pickup_zip?: string;
  dropoff_address?: string; dropoff_city?: string; dropoff_state?: string; dropoff_zip?: string;
  ship_date?: string; pickup_date?: string; dropoff_date?: string;
  carrier_cost?: string; broker_fee?: string; total_price?: string;
  insurance_added?: boolean; insurance_quote_amount?: string | number | null; insurance_sold_amount?: string | number | null;
  payment_type?: string; payment_data?: string; order_payments?: string;
  notes?: string; assigned_to?: string; assignee_name?: string;
  signature_data?: string; signature_ip?: string; signed_at?: string; contract_url?: string;
  carrier_name?: string; carrier_dot?: string; carrier_mc?: string; carrier_phone?: string;
  carrier_address?: string; carrier_authority?: string;
  carrier_payment_amount?: string; carrier_payment_terms?: string; carrier_payment_method?: string;
  dispatched_at?: string; load_post_id?: number; created_at: string;
  vehicles: Vehicle[]; load_post: LoadPost | null; bids?: Bid[];
}

const STATUS_BADGE: Record<string, string> = {
  new: "bg-blue-500/15 text-blue-400 border-blue-500/20",
  posted: "bg-yellow-500/15 text-yellow-400 border-yellow-500/20",
  dispatched: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
  cancelled: "bg-muted/40 text-muted-foreground border-border",
};
const PAYMENT_TERMS = [
  { key: "on_delivery", label: "On Delivery" }, { key: "2bd", label: "2 Business Days" },
  { key: "net5", label: "Net 5" }, { key: "net10", label: "Net 10" },
  { key: "net15", label: "Net 15" }, { key: "net30", label: "Net 30" },
];
const PAYMENT_METHODS = [
  { key: "cod", label: "COD" }, { key: "zelle", label: "Zelle" },
  { key: "venmo", label: "Venmo" }, { key: "bank", label: "Bank Transfer" },
  { key: "check", label: "Check" }, { key: "wire", label: "Wire" },
];
const COLLECT_METHODS = [
  { key: "credit_card", label: "Credit Card" }, { key: "zelle", label: "Zelle" },
  { key: "cash", label: "Cash" }, { key: "check", label: "Check" }, { key: "wire", label: "Wire" },
];
const SOURCE_LABELS: Record<string, string> = {
  manual: "Manual Entry", website: "Website", referral: "Referral", phone: "Phone",
  email: "Email", social: "Social Media", partner: "Partner",
};

function Section({ title, icon, children, action }: { title: string; icon?: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-6 py-4 border-b border-border">
        <div className="flex items-center gap-2.5">
          {icon && <div className="text-orange-400">{icon}</div>}
          <h3 className="text-sm font-bold text-foreground">{title}</h3>
        </div>
        {action}
      </div>
      <div className="p-6">{children}</div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">{children}</div>;
}
function Val({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <div className={`text-sm text-foreground ${className || ""}`}>{children || <span className="text-muted-foreground">—</span>}</div>;
}
function Field({ label, value }: { label: string; value?: string | null }) {
  return <div><Label>{label}</Label><Val>{value}</Val></div>;
}

function fmtDate(d?: string | null) {
  if (!d) return null;
  try { return format(parseISO(d), "MMM d, yyyy"); } catch { return d; }
}
function fmtMoney(v?: string | null) {
  const n = parseFloat(v || "0");
  return isNaN(n) || n === 0 ? null : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function PaymentBadge({ collected, brokerFee, total }: { collected: number; brokerFee: number; total: number }) {
  if (collected <= 0) return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/20">
      <span className="w-1.5 h-1.5 rounded-full bg-red-400" />No Money Collected
    </span>
  );
  if (total > 0 && collected >= total) return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Full Amount Collected
    </span>
  );
  if (brokerFee > 0 && collected >= brokerFee) return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/20">
      <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />Broker Fee Collected
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/20">
      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />Partial Payment
    </span>
  );
}

function OrderDetailContent() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [newPayment, setNewPayment] = useState<OrderPayment>({ id: "", method: "credit_card", amount: "", date: new Date().toISOString().slice(0, 10), reference: "", note: "" });

  const load = useCallback(async () => {
    const r = await fetch(`/api/hv/orders/${id}`);
    if (r.ok) setOrder(await r.json());
    setLoading(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const cancel = async () => {
    if (!confirm("Cancel this order?")) return;
    setCancelling(true);
    await fetch(`/api/hv/orders/${id}/cancel`, { method: "PUT" });
    setOrder(o => o ? { ...o, status: "cancelled" } : o);
    setCancelling(false);
  };

  const saveOrderPayments = async (payments: OrderPayment[]) => {
    setSavingPayment(true);
    await fetch(`/api/hv/orders/${id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_payments: JSON.stringify(payments) }),
    });
    await load();
    setSavingPayment(false);
  };

  const addPayment = async () => {
    if (!order || !newPayment.amount) return;
    const payment: OrderPayment = { ...newPayment, id: crypto.randomUUID() };
    const existing: OrderPayment[] = (() => {
      try { return JSON.parse(order.order_payments || "[]") || []; } catch { return []; }
    })();
    await saveOrderPayments([...existing, payment]);
    setNewPayment({ id: "", method: "credit_card", amount: "", date: new Date().toISOString().slice(0, 10), reference: "", note: "" });
  };

  const removePayment = async (pid: string) => {
    if (!order) return;
    const existing: OrderPayment[] = (() => {
      try { return JSON.parse(order.order_payments || "[]") || []; } catch { return []; }
    })();
    await saveOrderPayments(existing.filter(p => p.id !== pid));
  };

  if (loading) return <div className="flex justify-center py-24"><div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" /></div>;
  if (!order) return <div className="text-center py-24 text-muted-foreground">Order not found</div>;

  const dealEntries: PaymentEntry[] = JSON.parse(order.payment_data || "[]");
  const orderPayments: OrderPayment[] = JSON.parse(order.order_payments || "[]");
  const totalPrice = parseFloat(order.total_price || "0");
  const brokerFee = parseFloat(order.broker_fee || "0");
  const collected = orderPayments.reduce((s, p) => s + parseFloat(p.amount || "0"), 0);
  const balanceDue = Math.max(0, totalPrice - collected);

  const vCarrierTotal = order.vehicles.reduce((s, v) => s + parseFloat(String(v.carrier_cost || 0)), 0);
  const vBrokerTotal = order.vehicles.reduce((s, v) => s + parseFloat(String(v.broker_fee || 0)), 0);
  const vTotal = order.vehicles.reduce((s, v) => s + parseFloat(String(v.total_price || 0)), 0);
  const carrierCostFinal = vCarrierTotal > 0 ? vCarrierTotal : parseFloat(String(order.carrier_cost || 0));
  const brokerFeeFinal = vBrokerTotal > 0 ? vBrokerTotal : brokerFee;
  const totalFinal = vTotal > 0 ? vTotal : totalPrice;
  const balanceDueFinal = Math.max(0, totalFinal - collected);
  const collectedPct = totalFinal > 0 ? Math.min(100, (collected / totalFinal) * 100) : 0;

  return (
    <div className="max-w-7xl space-y-6">

      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <a href="/broker/orders" className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
          </a>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-mono text-orange-400 font-bold text-xl">{order.quote_id}</span>
              <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border uppercase ${STATUS_BADGE[order.status] || "bg-muted text-muted-foreground"}`}>{order.status}</span>
              {order.source && (
                <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full border border-border bg-muted text-muted-foreground uppercase">
                  {SOURCE_LABELS[order.source] || order.source}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 mt-1 text-sm text-muted-foreground">
              <span>{order.customer_name || "Unnamed Customer"}</span>
              <span>·</span>
              <span>Created {fmtDate(order.created_at)}</span>
              {order.lead_id && (
                <a href={`/broker/leads/${order.lead_id}`} className="text-orange-400 hover:text-orange-300 text-xs font-medium">← View Lead</a>
              )}
            </div>
          </div>
        </div>
        {order.status !== "cancelled" && order.status !== "dispatched" && (
          <button onClick={cancel} disabled={cancelling}
            className="px-4 py-2 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 border border-red-500/25 rounded-lg transition-colors disabled:opacity-50">
            {cancelling ? "Cancelling…" : "Cancel Order"}
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
      {/* ── Left column (main: customer/vehicles/deal/RateScout/dispatch) ── */}
      <div className="lg:col-span-2 space-y-5">

      {/* ── Customer & Route ── */}
      <Section title="Customer & Route" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>}>
        <div className="grid md:grid-cols-2 gap-8">
          <div className="space-y-4">
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Customer Info</div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Name" value={order.customer_name} />
              <Field label="Phone" value={order.customer_phone} />
              <div className="col-span-2"><Field label="Email" value={order.customer_email} /></div>
              <Field label="Payment Type" value={order.payment_type?.replace(/_/g, " ")} />
              <Field label="Assigned To" value={order.assignee_name} />
              <Field label="Ship Date" value={fmtDate(order.ship_date)} />
              <Field label="Lead Source" value={order.source ? (SOURCE_LABELS[order.source] || order.source) : null} />
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Route</div>
            <div className="space-y-3">
              <div className="flex gap-3">
                <div className="flex flex-col items-center pt-1 gap-1">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 flex-shrink-0" />
                  <div className="w-px flex-1 bg-muted min-h-[40px]" />
                  <div className="w-2.5 h-2.5 rounded-full bg-orange-400 flex-shrink-0" />
                </div>
                <div className="flex-1 space-y-4">
                  <div>
                    <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider mb-1">Pickup</div>
                    <div className="text-sm text-foreground font-medium">{[order.pickup_address, order.pickup_city, order.pickup_state, order.pickup_zip].filter(Boolean).join(", ") || <span className="text-muted-foreground">Not specified</span>}</div>
                    {order.pickup_date && <div className="text-xs text-muted-foreground mt-0.5">Date: {fmtDate(order.pickup_date)}</div>}
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-orange-400 uppercase tracking-wider mb-1">Drop-off</div>
                    <div className="text-sm text-foreground font-medium">{[order.dropoff_address, order.dropoff_city, order.dropoff_state, order.dropoff_zip].filter(Boolean).join(", ") || <span className="text-muted-foreground">Not specified</span>}</div>
                    {order.dropoff_date && <div className="text-xs text-muted-foreground mt-0.5">Date: {fmtDate(order.dropoff_date)}</div>}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Section>

      {/* ── Vehicles ── */}
      {order.vehicles.length > 0 && (
        <Section title={`Vehicles (${order.vehicles.length})`} icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>}>
          <div className="overflow-x-auto -mx-6">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  {["#","Vehicle","VIN","Condition","Size","Carrier Cost","Broker Fee","Total"].map(h => (
                    <th key={h} className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-6 py-2 text-left first:pl-6 last:pr-6">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {order.vehicles.map((v, i) => (
                  <tr key={v.id || i} className="border-b border-border/50 hover:bg-muted/20 transition-colors">
                    <td className="px-6 py-3 text-muted-foreground text-sm">{i + 1}</td>
                    <td className="px-6 py-3">
                      <div className="text-sm font-semibold text-foreground">{[v.year, v.make, v.model].filter(Boolean).join(" ") || "—"}</div>
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-muted-foreground">{v.vin || "—"}</td>
                    <td className="px-6 py-3">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${v.operable !== false ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}`}>
                        {v.operable !== false ? "Operable" : "Inoperable"}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-xs text-muted-foreground">{v.size || "—"}</td>
                    <td className="px-6 py-3 text-sm text-foreground">{fmtMoney(v.carrier_cost) || "—"}</td>
                    <td className="px-6 py-3 text-sm text-foreground">{fmtMoney(v.broker_fee) || "—"}</td>
                    <td className="px-6 py-3 text-sm font-bold text-emerald-400">{fmtMoney(v.total_price) || "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {(() => {
                  const vCarrier = order.vehicles.reduce((s, v) => s + parseFloat(String(v.carrier_cost || 0)), 0);
                  const vBroker = order.vehicles.reduce((s, v) => s + parseFloat(String(v.broker_fee || 0)), 0);
                  const vTotal = order.vehicles.reduce((s, v) => s + parseFloat(String(v.total_price || 0)), 0);
                  const dCarrier = vCarrier > 0 ? vCarrier : parseFloat(String(order.carrier_cost || 0));
                  const dBroker = vBroker > 0 ? vBroker : parseFloat(String(order.broker_fee || 0));
                  const dTotal = vTotal > 0 ? vTotal : parseFloat(String(order.total_price || 0));
                  return (
                    <tr className="bg-muted/30">
                      <td colSpan={5} className="px-6 py-3 text-xs font-bold text-muted-foreground uppercase">Totals</td>
                      <td className="px-6 py-3 text-sm font-bold text-foreground">{dCarrier > 0 ? `$${dCarrier.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</td>
                      <td className="px-6 py-3 text-sm font-bold text-foreground">{dBroker > 0 ? `$${dBroker.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</td>
                      <td className="px-6 py-3 text-sm font-bold text-emerald-400">{dTotal > 0 ? `$${dTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</td>
                    </tr>
                  );
                })()}
              </tfoot>
            </table>
          </div>
        </Section>
      )}

      {/* ── Cargo Insurance (Tint) — only shown when added on the lead ── */}
      {order.insurance_added && (
        <Section
          title="Cargo Insurance"
          icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" /></svg>}
          action={<TintBadge size="md" />}>
          <div className="grid grid-cols-3 gap-6">
            <div>
              <Label>Cost (Premium)</Label>
              <Val className="font-semibold" data-testid="text-order-insurance-cost">
                {order.insurance_quote_amount != null ? `$${Number(order.insurance_quote_amount).toFixed(2)}` : "—"}
              </Val>
            </div>
            <div>
              <Label>Sold to Customer</Label>
              <Val className="font-semibold text-emerald-400" data-testid="text-order-insurance-sold">
                {order.insurance_sold_amount != null ? `$${Number(order.insurance_sold_amount).toFixed(2)}` : "—"}
              </Val>
            </div>
            <div>
              <Label>Margin</Label>
              <Val className="font-semibold text-foreground" data-testid="text-order-insurance-margin">
                {order.insurance_sold_amount != null && order.insurance_quote_amount != null
                  ? `$${(Number(order.insurance_sold_amount) - Number(order.insurance_quote_amount)).toFixed(2)}`
                  : "—"}
              </Val>
            </div>
          </div>
        </Section>
      )}

      {/* ── Deal Structure (was "Payment"; now includes Contract & Agreement + Invoice) ── */}
      <Section
        title="Deal Structure"
        icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" /></svg>}
        action={<PaymentBadge collected={collected} brokerFee={brokerFeeFinal} total={totalFinal} />}>

        <div className="grid md:grid-cols-2 gap-8">
          {/* Left: deal structure from lead */}
          <div>
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">Deal Structure (from Lead)</div>
            {dealEntries.length === 0 ? (
              <div className="text-sm text-muted-foreground py-4">No payment structure recorded on the lead.</div>
            ) : (
              <div className="space-y-2">
                {dealEntries.map((e) => {
                  const feeAmt = e.processing_fee ? parseFloat(e.amount || "0") * parseFloat(e.fee_percent || "2.9") / 100 : 0;
                  const total = parseFloat(e.amount || "0") + feeAmt;
                  return (
                    <div key={e.id} className="flex items-center justify-between gap-3 bg-muted/50 rounded-lg px-4 py-2.5">
                      <div>
                        <div className="text-xs font-semibold text-foreground capitalize">{e.method.replace(/_/g, " ")}</div>
                        {e.reference && <div className="text-[10px] text-muted-foreground">Ref: {e.reference}</div>}
                        {e.processing_fee && <div className="text-[10px] text-muted-foreground">{e.fee_percent}% processing fee</div>}
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-emerald-400">${total.toFixed(2)}</div>
                        {feeAmt > 0 && <div className="text-[10px] text-muted-foreground">+${feeAmt.toFixed(2)} fee</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: actual recorded payments */}
          <div>
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">Recorded Payments</div>

            {/* Summary bar */}
            <div className="bg-muted/60 rounded-xl p-4 mb-4 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Total Price</span>
                <span className="text-foreground font-semibold">{totalFinal > 0 ? `$${totalFinal.toFixed(2)}` : "—"}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Broker Fee</span>
                <span className="text-foreground font-semibold">{brokerFeeFinal > 0 ? `$${brokerFeeFinal.toFixed(2)}` : "—"}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Collected</span>
                <span className="text-emerald-400 font-bold">${collected.toFixed(2)}</span>
              </div>
              {balanceDueFinal > 0 && (
                <div className="flex justify-between text-xs border-t border-border pt-2">
                  <span className="text-muted-foreground">Balance Due</span>
                  <span className="text-red-400 font-bold">${balanceDueFinal.toFixed(2)}</span>
                </div>
              )}
              {totalFinal > 0 && (
                <div className="mt-2">
                  <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${collectedPct}%` }} />
                  </div>
                </div>
              )}
            </div>

            {/* Payment list */}
            {orderPayments.length > 0 && (
              <div className="space-y-2 mb-4">
                {orderPayments.map(p => (
                  <div key={p.id} className="flex items-center justify-between gap-2 bg-muted/40 rounded-lg px-3 py-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground capitalize">{p.method.replace(/_/g, " ")}</span>
                        {p.date && <span className="text-[10px] text-muted-foreground">{fmtDate(p.date)}</span>}
                      </div>
                      {(p.reference || p.note) && (
                        <div className="text-[10px] text-muted-foreground truncate">{[p.reference, p.note].filter(Boolean).join(" · ")}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-emerald-400">${parseFloat(p.amount).toFixed(2)}</span>
                      <button onClick={() => removePayment(p.id)} className="text-muted-foreground hover:text-red-400 transition-colors">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Add payment form */}
            <div className="border border-border rounded-xl p-4 space-y-3">
              <div className="text-xs font-semibold text-muted-foreground">Record a Payment</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-1 uppercase">Method</label>
                  <select value={newPayment.method} onChange={e => setNewPayment(p => ({ ...p, method: e.target.value }))}
                    className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500">
                    {COLLECT_METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-1 uppercase">Amount ($)</label>
                  <input type="number" value={newPayment.amount} onChange={e => setNewPayment(p => ({ ...p, amount: e.target.value }))}
                    placeholder="0.00" className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500" />
                </div>
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-1 uppercase">Date</label>
                  <input type="date" value={newPayment.date} onChange={e => setNewPayment(p => ({ ...p, date: e.target.value }))}
                    className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500" />
                </div>
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-1 uppercase">Reference #</label>
                  <input value={newPayment.reference} onChange={e => setNewPayment(p => ({ ...p, reference: e.target.value }))}
                    placeholder="Confirmation / check #" className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] text-muted-foreground mb-1 uppercase">Note (optional)</label>
                  <input value={newPayment.note} onChange={e => setNewPayment(p => ({ ...p, note: e.target.value }))}
                    placeholder="Any notes about this payment…" className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500" />
                </div>
              </div>
              <button onClick={addPayment} disabled={savingPayment || !newPayment.amount}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-foreground font-bold rounded-lg text-xs transition-colors flex items-center justify-center gap-2">
                {savingPayment ? <><div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />Saving…</> : "+ Record Payment"}
              </button>
            </div>
          </div>
        </div>

        {/* Contract & Agreement (full-width subsection) */}
        <div className="mt-6 pt-6 border-t border-border">
          <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">Contract &amp; Agreement</div>
          {order.signed_at ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4">
                <svg className="w-5 h-5 text-emerald-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                <div>
                  <div className="text-sm font-bold text-emerald-300" data-testid="text-contract-status">Signed Contract</div>
                  <div className="text-xs text-emerald-400/70">{format(parseISO(order.signed_at), "MMM d, yyyy h:mm a")}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Signer IP" value={order.signature_ip} />
                <Field label="Signed At" value={format(parseISO(order.signed_at), "MMM d, yyyy h:mm a")} />
              </div>
              {order.contract_url && (
                <a href={order.contract_url} target="_blank" rel="noopener noreferrer"
                  data-testid="link-contract-pdf"
                  className="inline-flex items-center gap-2 text-sm text-orange-400 hover:text-orange-300 font-semibold">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" /></svg>
                  View Signed PDF
                </a>
              )}
            </div>
          ) : (
            <div className="bg-muted/40 rounded-xl px-4 py-6 text-center space-y-1" data-testid="text-contract-empty">
              <div className="text-muted-foreground text-sm">No signature on file</div>
              <div className="text-xs text-foreground">Collected when the customer completes the booking form</div>
            </div>
          )}
        </div>
      </Section>

      {/* ── RateScout (carrier marketplace) ── */}
      <LoadBoardSection order={order} onUpdate={load} />

      {/* ── Manual Dispatch ── */}
      <DispatchSection order={order} onUpdate={load} />

      </div>
      {/* ── Right column (Pricing sidebar) ── */}
      <div className="space-y-5">
        <Section title="Pricing" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}>
          <div className="space-y-4">
            <div className="bg-muted/40 rounded-xl p-4 space-y-2.5">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Carrier Cost</span>
                <span className="text-foreground font-semibold" data-testid="text-pricing-carrier">{carrierCostFinal > 0 ? `$${carrierCostFinal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Broker Fee</span>
                <span className="text-foreground font-semibold" data-testid="text-pricing-broker-fee">{brokerFeeFinal > 0 ? `$${brokerFeeFinal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</span>
              </div>
              <div className="flex justify-between text-sm font-bold border-t border-border pt-2.5">
                <span className="text-foreground">Total Charge</span>
                <span className="text-emerald-400" data-testid="text-pricing-total">{totalFinal > 0 ? `$${totalFinal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</span>
              </div>
            </div>

            <div className="bg-muted/40 rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Collection Status</div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Collected</span>
                <span className="text-emerald-400 font-bold" data-testid="text-pricing-collected">${collected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              {balanceDueFinal > 0 && (
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Balance Due</span>
                  <span className="text-red-400 font-bold" data-testid="text-pricing-balance">${balanceDueFinal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              )}
              {totalFinal > 0 && (
                <div className="pt-1">
                  <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${collectedPct}%` }} />
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-1 text-center" data-testid="text-pricing-pct">{Math.round(collectedPct)}% collected</div>
                </div>
              )}
            </div>

            {order.vehicles.length > 0 && (
              <div className="bg-muted/40 rounded-xl p-4 space-y-2">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Per-Vehicle</div>
                {order.vehicles.map((v, i) => (
                  <div key={v.id || i} className="flex justify-between items-center text-xs py-1.5 border-b border-border/40 last:border-b-0">
                    <span className="text-foreground truncate flex-1">{[v.year, v.make, v.model].filter(Boolean).join(" ") || `Vehicle ${i + 1}`}</span>
                    <span className="text-emerald-400 font-semibold ml-2" data-testid={`text-pricing-vehicle-${i}`}>{fmtMoney(v.total_price) || "—"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Section>
      </div>
      </div>
    </div>
  );
}

function BidsList({ orderId, bids, loadPost, onUpdate }: { orderId: number; bids: Bid[]; loadPost: LoadPost | null; onUpdate: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const decide = async (bidId: number, status: "accepted" | "rejected") => {
    setBusy(bidId); setErr("");
    const r = await fetch(`/api/hv/loadboard/bids/${bidId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!r.ok) { setErr((await r.json()).error || "Failed"); setBusy(null); return; }
    onUpdate();
    setBusy(null);
  };

  const pending = bids.filter(b => b.status === "pending");
  const others = bids.filter(b => b.status !== "pending");
  const askPrice = parseFloat(loadPost?.total_amount || "0");
  const proposed = pending.map(b => parseFloat(b.proposed_amount || "0")).filter(n => n > 0).sort((a, b) => a - b);
  const lo = proposed[0];
  const hi = proposed[proposed.length - 1];
  const median = proposed.length ? proposed[Math.floor(proposed.length / 2)] : undefined;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-foreground">Incoming Bids <span className="ml-2 text-xs font-semibold text-muted-foreground">{bids.length} total{pending.length ? ` · ${pending.length} pending` : ""}</span></div>
      </div>
      {bids.length === 0 ? (
        <div className="text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-4 py-6 text-center">No bids yet — your post is live on the carrier marketplace. Check back soon.</div>
      ) : (
        <>
          {proposed.length > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center" data-testid="ratescout-stats-order">
              <div className="bg-muted/40 rounded-lg p-3"><div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Low Bid</div><div className="text-sm font-bold text-foreground">${lo!.toLocaleString()}</div></div>
              <div className="bg-muted/40 rounded-lg p-3"><div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Median</div><div className="text-sm font-bold text-foreground">${median!.toLocaleString()}</div></div>
              <div className="bg-muted/40 rounded-lg p-3"><div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">High Bid</div><div className="text-sm font-bold text-foreground">${hi!.toLocaleString()}</div></div>
            </div>
          )}
          {err && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs px-3 py-2 rounded-lg">{err}</div>}
          <div className="space-y-2">
            {[...pending, ...others].map(b => {
              const amt = parseFloat(b.proposed_amount || "0");
              const delta = askPrice ? Math.round(((amt - askPrice) / askPrice) * 100) : 0;
              return (
                <div key={b.id} className="bg-muted/40 border border-border rounded-lg p-3" data-testid={`row-bid-${b.id}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-foreground truncate">{b.carrier_name || "Unknown carrier"}</span>
                        {b.mc_number && <span className="text-[10px] font-semibold text-muted-foreground">MC {b.mc_number}</span>}
                        {b.dot_number && <span className="text-[10px] font-semibold text-muted-foreground">DOT {b.dot_number}</span>}
                        {b.bid_type === "counter" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/25">COUNTER</span>}
                        {b.status === "accepted" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">ACCEPTED</span>}
                        {b.status === "rejected" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/25">REJECTED</span>}
                      </div>
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
                        {b.carrier_phone && <span>{b.carrier_phone}</span>}
                        {b.carrier_email && <span className="truncate">{b.carrier_email}</span>}
                      </div>
                      {b.notes && <div className="mt-2 text-xs text-muted-foreground italic">"{b.notes}"</div>}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-base font-bold text-foreground">${amt.toLocaleString()}</div>
                      {askPrice > 0 && (
                        <div className={`text-[10px] font-bold ${delta > 0 ? "text-red-400" : delta < 0 ? "text-emerald-400" : "text-muted-foreground"}`}>{delta > 0 ? "+" : ""}{delta}% vs ask</div>
                      )}
                      {b.proposed_payment_terms && <div className="text-[10px] text-muted-foreground mt-0.5">{PAYMENT_TERMS.find(t => t.key === b.proposed_payment_terms)?.label || b.proposed_payment_terms}</div>}
                    </div>
                  </div>
                  {b.status === "pending" && (
                    <div className="mt-3 flex items-center gap-2">
                      <button data-testid={`button-accept-bid-${b.id}`} onClick={() => decide(b.id, "accepted")} disabled={busy === b.id}
                        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors">Accept</button>
                      <button data-testid={`button-reject-bid-${b.id}`} onClick={() => decide(b.id, "rejected")} disabled={busy === b.id}
                        className="px-3 py-1.5 bg-muted hover:bg-muted/70 border border-border disabled:opacity-50 text-foreground text-xs font-bold rounded-lg transition-colors">Reject</button>
                      <span className="text-[10px] text-muted-foreground ml-auto">{fmtDate(b.created_at)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function LoadBoardSection({ order, onUpdate }: { order: Order; onUpdate: () => void }) {
  const [amount, setAmount] = useState(order.load_post?.total_amount || order.total_price || "");
  const [terms, setTerms] = useState(order.load_post?.payment_terms || "on_delivery");
  const [method, setMethod] = useState(order.load_post?.payment_method || "cod");
  const [notes, setNotes] = useState(order.load_post?.notes || "");
  const [pickupDate, setPickupDate] = useState(order.pickup_date ? order.pickup_date.slice(0, 10) : "");
  const [dropoffDate, setDropoffDate] = useState(order.dropoff_date ? order.dropoff_date.slice(0, 10) : "");
  const [posting, setPosting] = useState(false);
  const [err, setErr] = useState("");

  const post = async () => {
    setPosting(true); setErr("");
    const r = await fetch(`/api/hv/orders/${order.id}/post`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ total_amount: amount, payment_terms: terms, payment_method: method, notes, pickup_date: pickupDate || null, dropoff_date: dropoffDate || null }),
    });
    const d = await r.json();
    if (!r.ok) { setErr(d.error || "Failed"); setPosting(false); return; }
    onUpdate();
    setPosting(false);
  };

  const isActive = order.status === "posted" || order.status === "dispatched" || order.status === "cancelled";

  return (
    <Section
      title="RateScout"
      icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" /></svg>}
      action={order.status === "posted" ? <span className="text-[9px] font-bold px-2.5 py-1 rounded-full bg-yellow-500/15 text-yellow-400 border border-yellow-500/25">POSTED</span> : order.status === "dispatched" ? <span className="text-[9px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">DISPATCHED</span> : null}>

      {order.status === "posted" && order.load_post ? (
        <div className="space-y-5">
          <div className="flex items-start gap-4 bg-yellow-500/10 border border-yellow-500/20 rounded-xl p-5">
            <div className="w-10 h-10 bg-yellow-500/15 rounded-xl flex items-center justify-center flex-shrink-0">
              <svg className="w-5 h-5 text-yellow-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" /></svg>
            </div>
            <div className="flex-1">
              <div className="text-sm font-bold text-yellow-300 mb-2">Posted to Load Board</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div><Label>Amount</Label><Val>${parseFloat(order.load_post.total_amount || "0").toLocaleString()}</Val></div>
                <div><Label>Terms</Label><Val>{PAYMENT_TERMS.find(t => t.key === order.load_post!.payment_terms)?.label}</Val></div>
                <div><Label>Method</Label><Val>{PAYMENT_METHODS.find(m => m.key === order.load_post!.payment_method)?.label}</Val></div>
                <div><Label>Posted</Label><Val>{fmtDate(order.load_post.posted_at)}</Val></div>
                {order.load_post.pickup_date && <div><Label>Pickup Date</Label><Val>{fmtDate(order.load_post.pickup_date)}</Val></div>}
                {order.load_post.dropoff_date && <div><Label>Dropoff Date</Label><Val>{fmtDate(order.load_post.dropoff_date)}</Val></div>}
                {order.load_post.notes && <div className="col-span-2"><Label>Notes</Label><Val>{order.load_post.notes}</Val></div>}
              </div>
            </div>
          </div>
          <button className="px-4 py-2.5 bg-yellow-500/10 hover:bg-yellow-500/15 border border-yellow-500/30 text-yellow-400 font-semibold rounded-lg text-sm transition-colors inline-flex items-center gap-2">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" /></svg>
            View on Load Board
          </button>

          <BidsList orderId={order.id} bids={order.bids || []} loadPost={order.load_post} onUpdate={onUpdate} />
        </div>
      ) : order.status === "dispatched" ? (
        <div className="text-sm text-muted-foreground py-2">Load board not applicable — order has been dispatched.</div>
      ) : order.status === "cancelled" ? (
        <div className="text-sm text-muted-foreground py-2">Order is cancelled.</div>
      ) : (
        <div className="space-y-5">
          {err && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-4 py-3 rounded-lg">{err}</div>}

          <div className="grid md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-2">Carrier Payment Amount ($)</label>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)}
                className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="0.00" />
              <div className="text-[10px] text-muted-foreground mt-1">Posted as one total across all vehicles</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-2">Pickup Date</label>
                <input type="date" value={pickupDate} onChange={e => setPickupDate(e.target.value)}
                  className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-2">Drop-off Date</label>
                <input type="date" value={dropoffDate} onChange={e => setDropoffDate(e.target.value)}
                  className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-2">Carrier Payment Terms</label>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_TERMS.map(t => (
                <button key={t.key} onClick={() => setTerms(t.key)}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${terms === t.key ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-muted-foreground hover:border-border"}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-2">Carrier Payment Method</label>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_METHODS.map(m => (
                <button key={m.key} onClick={() => setMethod(m.key)}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${method === m.key ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-muted-foreground hover:border-border"}`}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-2">Notes / Special Instructions</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3}
              className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500 resize-none" placeholder="Any special instructions for carriers…" />
          </div>

          <button onClick={post} disabled={posting || !amount}
            className="px-6 py-3 bg-yellow-500 hover:bg-yellow-600 disabled:opacity-50 text-foreground font-bold rounded-xl text-sm transition-colors flex items-center gap-2">
            {posting ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Posting…</> : <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" /></svg>
              Post to Load Board
            </>}
          </button>
        </div>
      )}
    </Section>
  );
}

function DispatchSection({ order, onUpdate }: { order: Order; onUpdate: () => void }) {
  const [searchType, setSearchType] = useState<"dot" | "mc">("dot");
  const [searchVal, setSearchVal] = useState("");
  const [looking, setLooking] = useState(false);
  const [foundCarrier, setFoundCarrier] = useState<any>(null);
  const [lookupErr, setLookupErr] = useState("");
  const [saveCarrier, setSaveCarrier] = useState(true);
  const [attaching, setAttaching] = useState(false);
  const [payAmount, setPayAmount] = useState(order.carrier_payment_amount || "");
  const [payTerms, setPayTerms] = useState(order.carrier_payment_terms || "on_delivery");
  const [payMethod, setPayMethod] = useState(order.carrier_payment_method || "cod");
  const [pickupDate, setPickupDate] = useState(order.pickup_date ? order.pickup_date.slice(0, 10) : "");
  const [dropoffDate, setDropoffDate] = useState(order.dropoff_date ? order.dropoff_date.slice(0, 10) : "");
  const [dispatching, setDispatching] = useState(false);
  const [dispErr, setDispErr] = useState("");

  const activeCarrier = foundCarrier || (order.carrier_name ? {
    dot: order.carrier_dot, mc: order.carrier_mc, name: order.carrier_name,
    address: order.carrier_address, phone: order.carrier_phone, authority_status: order.carrier_authority,
  } : null);

  const lookup = async () => {
    if (!searchVal.trim()) return;
    setLooking(true); setLookupErr(""); setFoundCarrier(null);
    const q = searchType === "dot" ? `dot=${searchVal}` : `mc=${searchVal}`;
    const r = await fetch(`/api/hv/carriers/lookup?${q}`);
    const d = await r.json();
    if (!r.ok) { setLookupErr(d.error || "Carrier not found"); setLooking(false); return; }
    setFoundCarrier(d);
    setLooking(false);
  };

  const attachCarrier = async () => {
    if (!foundCarrier) return;
    setAttaching(true);
    const r = await fetch(`/api/hv/orders/${order.id}/attach-carrier`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dot: foundCarrier.dot, mc: foundCarrier.mc, carrier_name: foundCarrier.name, carrier_address: foundCarrier.address, carrier_phone: foundCarrier.phone, authority_status: foundCarrier.authority_status, save_carrier: saveCarrier }),
    });
    setAttaching(false);
    if (r.ok) { onUpdate(); setFoundCarrier(null); }
  };

  const dispatch = async () => {
    if (!activeCarrier) return;
    setDispatching(true); setDispErr("");
    const r = await fetch(`/api/hv/orders/${order.id}/dispatch`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dot: activeCarrier.dot, mc: activeCarrier.mc, carrier_name: activeCarrier.name, carrier_address: activeCarrier.address, carrier_phone: activeCarrier.phone, authority_status: activeCarrier.authority_status, save_carrier: saveCarrier, carrier_payment_amount: payAmount, carrier_payment_terms: payTerms, carrier_payment_method: payMethod, pickup_date: pickupDate || null, dropoff_date: dropoffDate || null }),
    });
    if (!r.ok) { setDispErr((await r.json()).error || "Failed"); setDispatching(false); return; }
    onUpdate();
  };

  return (
    <Section
      title="Manual Dispatch"
      icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>}
      action={order.status === "dispatched" ? <span className="text-[9px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">DISPATCHED</span> : null}>

      {order.status === "cancelled" ? (
        <div className="text-sm text-muted-foreground py-2">Order is cancelled.</div>
      ) : (
        <div className="space-y-6">

          {dispErr && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-4 py-3 rounded-lg">{dispErr}</div>}

          {/* Dispatched carrier summary */}
          {order.status === "dispatched" && order.carrier_name && (
            <div className="flex items-start gap-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-5 mb-2">
              <div className="w-10 h-10 bg-emerald-500/15 rounded-xl flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-sm font-bold text-emerald-300">Dispatched to {order.carrier_name}</div>
                  {order.dispatched_at && <div className="text-xs text-muted-foreground">{format(parseISO(order.dispatched_at), "MMM d, h:mm a")}</div>}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div><Label>DOT</Label><Val>{order.carrier_dot}</Val></div>
                  <div><Label>MC</Label><Val>{order.carrier_mc}</Val></div>
                  <div><Label>Phone</Label><Val>{order.carrier_phone}</Val></div>
                  <div><Label>Authority</Label><Val className={order.carrier_authority === "authorized" ? "text-emerald-400" : "text-red-400"}>{order.carrier_authority}</Val></div>
                  <div className="col-span-2"><Label>Address</Label><Val>{order.carrier_address}</Val></div>
                  <div><Label>Pickup Date</Label><Val>{fmtDate(order.pickup_date)}</Val></div>
                  <div><Label>Dropoff Date</Label><Val>{fmtDate(order.dropoff_date)}</Val></div>
                  <div><Label>Pay Amount</Label><Val>{fmtMoney(order.carrier_payment_amount)}</Val></div>
                  <div><Label>Pay Terms</Label><Val>{PAYMENT_TERMS.find(t => t.key === order.carrier_payment_terms)?.label}</Val></div>
                  <div><Label>Pay Method</Label><Val>{PAYMENT_METHODS.find(m => m.key === order.carrier_payment_method)?.label}</Val></div>
                </div>
              </div>
            </div>
          )}

          {/* Carrier search — always visible unless cancelled */}
          <div>
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Look Up Carrier</div>
            <div className="flex gap-2">
              <div className="flex bg-muted border border-border rounded-lg overflow-hidden">
                {(["dot", "mc"] as const).map(t => (
                  <button key={t} onClick={() => setSearchType(t)}
                    className={`px-3 py-2.5 text-xs font-bold transition-colors ${searchType === t ? "bg-orange-500 text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                    {t.toUpperCase()}
                  </button>
                ))}
              </div>
              <input value={searchVal} onChange={e => setSearchVal(e.target.value)} onKeyDown={e => e.key === "Enter" && lookup()}
                placeholder={searchType === "dot" ? "US DOT Number…" : "MC Number…"}
                className="flex-1 px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
              <button onClick={lookup} disabled={looking || !searchVal.trim()}
                className="px-5 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-foreground font-bold rounded-lg text-sm transition-colors">
                {looking ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : "Search"}
              </button>
            </div>
            {lookupErr && <div className="text-red-400 text-xs mt-2">{lookupErr}</div>}
          </div>

          {/* Carrier search result */}
          {foundCarrier && (
            <div className={`border rounded-xl p-5 space-y-4 ${foundCarrier.authority_status === "authorized" ? "border-emerald-500/30 bg-emerald-500/5" : "border-red-500/30 bg-red-500/5"}`}>
              {foundCarrier.authority_status !== "authorized" && (
                <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2.5">
                  <svg className="w-4 h-4 text-red-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
                  <span className="text-red-400 text-xs font-semibold">Unauthorized Authority — Proceed with Caution</span>
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div><Label>Carrier Name</Label><div className="font-bold text-foreground text-sm">{foundCarrier.name || "—"}</div></div>
                <div><Label>Authority</Label><div className={`font-bold capitalize text-sm ${foundCarrier.authority_status === "authorized" ? "text-emerald-400" : "text-red-400"}`}>{foundCarrier.authority_status}</div></div>
                <div><Label>DOT</Label><Val>{foundCarrier.dot}</Val></div>
                <div><Label>MC</Label><Val>{foundCarrier.mc}</Val></div>
                <div className="col-span-2"><Label>Address</Label><Val>{foundCarrier.address}</Val></div>
                <div><Label>Phone</Label><Val>{foundCarrier.phone}</Val></div>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1 border-t border-border/50">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={saveCarrier} onChange={e => setSaveCarrier(e.target.checked)} className="accent-orange-500" />
                  <span className="text-xs text-muted-foreground">Save to my carrier list</span>
                </label>
                <button onClick={attachCarrier} disabled={attaching}
                  className="px-4 py-2 bg-muted hover:bg-muted disabled:opacity-50 text-foreground font-semibold rounded-lg text-xs transition-colors flex items-center gap-2">
                  {attaching ? <><div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />Attaching…</> : "Attach to Order"}
                </button>
              </div>
            </div>
          )}

          {/* Attached carrier (from order) — when not dispatched */}
          {!foundCarrier && order.carrier_name && order.status !== "dispatched" && (
            <div className="bg-muted/50 border border-border rounded-xl p-4">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Attached Carrier</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div><Label>Name</Label><div className="font-bold text-foreground">{order.carrier_name}</div></div>
                <div><Label>Authority</Label><div className={`font-bold capitalize ${order.carrier_authority === "authorized" ? "text-emerald-400" : "text-red-400"}`}>{order.carrier_authority}</div></div>
                <div><Label>DOT</Label><Val>{order.carrier_dot}</Val></div>
                <div><Label>MC</Label><Val>{order.carrier_mc}</Val></div>
                <div><Label>Phone</Label><Val>{order.carrier_phone}</Val></div>
                <div className="col-span-3"><Label>Address</Label><Val>{order.carrier_address}</Val></div>
              </div>
            </div>
          )}

          {/* Dates + Payment + Dispatch button — only when not dispatched */}
          {order.status !== "dispatched" && (
            <div className="space-y-5 border-t border-border pt-5">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Dispatch Details</div>

              <div className="grid md:grid-cols-2 gap-5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-2">Pickup Date</label>
                    <input type="date" value={pickupDate} onChange={e => setPickupDate(e.target.value)}
                      className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-2">Drop-off Date</label>
                    <input type="date" value={dropoffDate} onChange={e => setDropoffDate(e.target.value)}
                      className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-2">Carrier Payment Amount ($)</label>
                  <input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="0.00" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-2">Payment Terms</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_TERMS.map(t => (
                    <button key={t.key} onClick={() => setPayTerms(t.key)}
                      className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${payTerms === t.key ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-muted-foreground hover:border-border"}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-2">Payment Method</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map(m => (
                    <button key={m.key} onClick={() => setPayMethod(m.key)}
                      className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${payMethod === m.key ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-muted-foreground hover:border-border"}`}>
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <button onClick={dispatch} disabled={dispatching || !activeCarrier || !payAmount}
                  className="px-8 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-foreground font-bold rounded-xl text-sm transition-colors flex items-center gap-2">
                  {dispatching ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Dispatching…</> : <>
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>
                    Move to Dispatched
                  </>}
                </button>
              </div>
              {!activeCarrier && <div className="text-xs text-muted-foreground text-right">Search and attach a carrier before dispatching</div>}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

export default function BrokerOrderDetail() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell>
          <OrderDetailContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
