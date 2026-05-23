import { useState, useEffect, useCallback } from "react";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

interface DispatchOrder {
  id: number; quote_id: string; status: string; dispatch_source?: string;
  customer_name?: string; customer_phone?: string; customer_email?: string;
  pickup_city?: string; pickup_state?: string;
  dropoff_city?: string; dropoff_state?: string;
  pickup_date?: string; dropoff_date?: string; ship_date?: string;
  carrier_name?: string; carrier_dot?: string; carrier_mc?: string; carrier_phone?: string;
  carrier_authority?: string;
  carrier_payment_amount?: string; carrier_payment_terms?: string; carrier_payment_method?: string;
  dispatched_at?: string; picked_up_at?: string; delivered_at?: string;
  vehicle_count?: number; total_price?: string; assignee_name?: string;
}

const TERMS: Record<string, string> = {
  on_delivery: "On Delivery", "2bd": "2 Business Days",
  net5: "Net 5", net10: "Net 10", net15: "Net 15", net30: "Net 30",
};
const METHODS: Record<string, string> = {
  cod: "COD", zelle: "Zelle", venmo: "Venmo", bank: "Bank Transfer", check: "Check", wire: "Wire",
};

function fmtDate(d?: string | null) {
  if (!d) return "—";
  try { return format(parseISO(d), "MMM d, yyyy"); } catch { return d; }
}
function fmtDateTime(d?: string | null) {
  if (!d) return "—";
  try { return format(parseISO(d), "MMM d, h:mm a"); } catch { return d; }
}
function fmtMoney(v?: string | null) {
  const n = parseFloat(String(v || "0"));
  return isNaN(n) || n === 0 ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 0 })}`;
}
function fmtAge(d?: string | null) {
  if (!d) return "";
  try { return formatDistanceToNow(parseISO(d), { addSuffix: true }); } catch { return ""; }
}

function StatusPill({ order }: { order: DispatchOrder }) {
  if (order.delivered_at) return (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-foreground bg-muted px-2 py-0.5 rounded uppercase tracking-wider">
      <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />Delivered
    </span>
  );
  if (order.picked_up_at) return (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-foreground bg-muted px-2 py-0.5 rounded uppercase tracking-wider">
      <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />In Transit
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-foreground bg-muted px-2 py-0.5 rounded uppercase tracking-wider">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Dispatched
    </span>
  );
}

function Timeline({ order }: { order: DispatchOrder }) {
  const steps = [
    { label: "Dispatched", ts: order.dispatched_at, done: !!order.dispatched_at },
    { label: "Picked Up", ts: order.picked_up_at, done: !!order.picked_up_at },
    { label: "Delivered", ts: order.delivered_at, done: !!order.delivered_at },
  ];
  return (
    <div className="flex items-start gap-0">
      {steps.map((s, i) => (
        <div key={s.label} className="flex items-center">
          <div className="flex flex-col items-center min-w-[80px]">
            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
              s.done ? "border-white bg-white" : "border-border bg-transparent"
            }`}>
              {s.done && <svg className="w-2.5 h-2.5 text-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
            </div>
            <div className="text-center mt-1.5">
              <div className={`text-[9px] font-semibold uppercase tracking-wide whitespace-nowrap ${s.done ? "text-foreground" : "text-muted-foreground"}`}>{s.label}</div>
              {s.ts && <div className="text-[9px] text-muted-foreground">{fmtDateTime(s.ts)}</div>}
            </div>
          </div>
          {i < steps.length - 1 && (
            <div className={`w-12 h-px flex-shrink-0 -mt-5 ${steps[i + 1].done ? "bg-white/30" : "bg-muted"}`} />
          )}
        </div>
      ))}
    </div>
  );
}

function DispatchRow({ order, onRefresh }: { order: DispatchOrder; onRefresh: () => void }) {
  const [actioning, setActioning] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const isLB = order.dispatch_source === "loadboard";

  const markPickup = async () => {
    setActioning("pickup");
    await fetch(`/api/hv/orders/${order.id}/pickup`, { method: "PUT" });
    onRefresh(); setActioning(null);
  };
  const markDelivered = async () => {
    setActioning("deliver");
    await fetch(`/api/hv/orders/${order.id}/deliver`, { method: "PUT" });
    onRefresh(); setActioning(null);
  };

  return (
    <>
      {/* Main row */}
      <tr className="border-b border-border/60 hover:bg-muted/20 transition-colors cursor-pointer" onClick={() => setExpanded(e => !e)}>
        <td className="px-4 py-3">
          <div className="flex items-center gap-2">
            <svg className={`w-3 h-3 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
            <a href={`/broker/orders/${order.id}`} onClick={e => e.stopPropagation()}
              className="font-mono text-[11px] font-bold text-orange-400 hover:text-orange-300 whitespace-nowrap">
              {order.quote_id}
            </a>
          </div>
        </td>
        <td className="px-4 py-3">
          <StatusPill order={order} />
        </td>
        <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">{order.customer_name || "—"}</td>
        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
          {[order.pickup_city, order.pickup_state].filter(Boolean).join(", ")} → {[order.dropoff_city, order.dropoff_state].filter(Boolean).join(", ")}
        </td>
        <td className="px-4 py-3 text-xs text-muted-foreground text-center">{order.vehicle_count ?? 0}</td>
        <td className="px-4 py-3 text-xs font-semibold text-foreground whitespace-nowrap">{order.carrier_name || "—"}</td>
        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{fmtMoney(order.carrier_payment_amount)}</td>
        <td className="px-4 py-3">
          <span className={`text-[10px] font-medium ${isLB ? "text-yellow-500" : "text-muted-foreground"}`}>
            {isLB ? "Load Board" : "Manual"}
          </span>
        </td>
        <td className="px-4 py-3 text-[11px] text-muted-foreground whitespace-nowrap">{fmtAge(order.dispatched_at)}</td>
        <td className="px-4 py-3 text-right" onClick={e => e.stopPropagation()}>
          <div className="flex items-center justify-end gap-2">
            {!order.picked_up_at && (
              <button onClick={markPickup} disabled={!!actioning}
                className="px-2.5 py-1 text-[11px] font-semibold text-foreground bg-muted hover:bg-muted disabled:opacity-40 rounded transition-colors whitespace-nowrap">
                {actioning === "pickup" ? "…" : "Mark Picked Up"}
              </button>
            )}
            {order.picked_up_at && !order.delivered_at && (
              <button onClick={markDelivered} disabled={!!actioning}
                className="px-2.5 py-1 text-[11px] font-semibold text-foreground bg-muted hover:bg-muted disabled:opacity-40 rounded transition-colors whitespace-nowrap">
                {actioning === "deliver" ? "…" : "Mark Delivered"}
              </button>
            )}
            {order.delivered_at && (
              <span className="text-[11px] text-muted-foreground">Complete</span>
            )}
          </div>
        </td>
      </tr>

      {/* Expanded detail row */}
      {expanded && (
        <tr className="border-b border-border">
          <td colSpan={10} className="bg-background/60">
            <div className="px-8 py-5 grid md:grid-cols-4 gap-6">
              {/* Timeline */}
              <div className="md:col-span-2">
                <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Progress</div>
                <Timeline order={order} />
              </div>
              {/* Carrier detail */}
              <div>
                <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Carrier</div>
                <div className="space-y-1.5 text-xs">
                  {order.carrier_name && <div className="text-foreground font-medium">{order.carrier_name}</div>}
                  {order.carrier_dot && <div className="text-muted-foreground">DOT: <span className="font-mono text-foreground">{order.carrier_dot}</span></div>}
                  {order.carrier_mc && <div className="text-muted-foreground">MC: <span className="font-mono text-foreground">{order.carrier_mc}</span></div>}
                  {order.carrier_phone && <div className="text-muted-foreground">{order.carrier_phone}</div>}
                  {order.carrier_authority && (
                    <div className={`text-[10px] font-semibold uppercase ${order.carrier_authority === "authorized" ? "text-emerald-400" : "text-red-400"}`}>
                      {order.carrier_authority}
                    </div>
                  )}
                </div>
              </div>
              {/* Dates + Payment */}
              <div>
                <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Schedule & Payment</div>
                <div className="space-y-1.5 text-xs">
                  {order.pickup_date && <div className="text-muted-foreground">Pickup: <span className="text-foreground">{fmtDate(order.pickup_date)}</span></div>}
                  {order.dropoff_date && <div className="text-muted-foreground">Drop-off: <span className="text-foreground">{fmtDate(order.dropoff_date)}</span></div>}
                  {order.carrier_payment_terms && <div className="text-muted-foreground">Terms: <span className="text-foreground">{TERMS[order.carrier_payment_terms] || order.carrier_payment_terms}</span></div>}
                  {order.carrier_payment_method && <div className="text-muted-foreground">Method: <span className="text-foreground">{METHODS[order.carrier_payment_method] || order.carrier_payment_method}</span></div>}
                </div>
              </div>
            </div>
            {isLB && (
              <div className="px-8 pb-5">
                <div className="border border-border rounded-md px-4 py-3 text-xs text-muted-foreground flex items-center gap-2">
                  <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" /></svg>
                  Live tracking, pickup photos, and eBOL will be available here once the full load board integration is enabled.
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function DispatchContent() {
  const [orders, setOrders] = useState<DispatchOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [sourceFilter, setSourceFilter] = useState<"all" | "manual" | "loadboard">("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "delivered" | "all">("active");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/hv/dispatch");
    if (r.ok) setOrders(await r.json());
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = orders.filter(o => {
    if (sourceFilter === "manual" && o.dispatch_source !== "manual") return false;
    if (sourceFilter === "loadboard" && o.dispatch_source !== "loadboard") return false;
    if (statusFilter === "active" && o.delivered_at) return false;
    if (statusFilter === "delivered" && !o.delivered_at) return false;
    return true;
  });

  const counts = {
    active: orders.filter(o => !o.delivered_at).length,
    delivered: orders.filter(o => !!o.delivered_at).length,
    inTransit: orders.filter(o => o.picked_up_at && !o.delivered_at).length,
    manual: orders.filter(o => o.dispatch_source !== "loadboard").length,
    lb: orders.filter(o => o.dispatch_source === "loadboard").length,
  };

  const filterBtnCls = (active: boolean) =>
    `px-3 py-1 text-xs font-medium rounded transition-colors ${active ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`;

  return (
    <div className="space-y-5 max-w-6xl">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-foreground tracking-tight">Dispatch</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Track all dispatched shipments</p>
        </div>
        <a href="/broker/loadboard"
          className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-foreground border border-border hover:border-border hover:text-foreground rounded-md transition-colors">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" /></svg>
          Load Board
        </a>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-px bg-muted border border-border rounded-lg overflow-hidden">
        {[
          { label: "Active", val: counts.active, color: "text-emerald-400" },
          { label: "In Transit", val: counts.inTransit, color: "text-blue-400" },
          { label: "Delivered", val: counts.delivered, color: "text-foreground" },
          { label: "Manual", val: counts.manual, color: "text-muted-foreground" },
          { label: "Load Board", val: counts.lb, color: "text-yellow-400" },
        ].map(s => (
          <div key={s.label} className="bg-card px-4 py-3">
            <div className={`text-lg font-semibold ${s.color}`}>{s.val}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Filters + Table */}
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-border flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-1 bg-muted/60 rounded-md p-0.5">
            <button onClick={() => setStatusFilter("active")} className={filterBtnCls(statusFilter === "active")}>Active</button>
            <button onClick={() => setStatusFilter("delivered")} className={filterBtnCls(statusFilter === "delivered")}>Delivered</button>
            <button onClick={() => setStatusFilter("all")} className={filterBtnCls(statusFilter === "all")}>All</button>
          </div>
          <div className="h-4 w-px bg-muted" />
          <div className="flex items-center gap-1 bg-muted/60 rounded-md p-0.5">
            <button onClick={() => setSourceFilter("all")} className={filterBtnCls(sourceFilter === "all")}>All Sources</button>
            <button onClick={() => setSourceFilter("manual")} className={filterBtnCls(sourceFilter === "manual")}>Manual</button>
            <button onClick={() => setSourceFilter("loadboard")} className={filterBtnCls(sourceFilter === "loadboard")}>Load Board</button>
          </div>
          <span className="text-[11px] text-muted-foreground ml-auto">{filtered.length} order{filtered.length !== 1 ? "s" : ""}</span>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-border border-t-foreground rounded-full animate-spin" /></div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm text-muted-foreground">No dispatched orders</p>
            <a href="/broker/orders" className="text-xs text-muted-foreground hover:text-foreground mt-2 inline-block transition-colors">Go to Orders →</a>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  {["Order", "Status", "Customer", "Route", "Veh.", "Carrier", "Carrier Pay", "Source", "Dispatched", "Actions"].map(h => (
                    <th key={h} className="px-4 py-2.5 text-left text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(o => <DispatchRow key={o.id} order={o} onRefresh={load} />)}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function BrokerDispatch() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Dispatch">
          <DispatchContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
