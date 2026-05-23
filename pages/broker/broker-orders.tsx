import { useState, useEffect, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

interface Order {
  id: number; quote_id: string; order_number?: string; status: string;
  customer_name?: string; customer_phone?: string;
  pickup_city?: string; pickup_state?: string;
  dropoff_city?: string; dropoff_state?: string;
  ship_date?: string; total_price?: string;
  vehicle_count?: number; assignee_name?: string;
  carrier_name?: string; dispatched_at?: string;
  picked_up_at?: string; delivered_at?: string; created_at: string;
}

const TABS = [
  { key: "new",       label: "New Orders",           color: "text-blue-400" },
  { key: "posted",    label: "On Load Board",         color: "text-yellow-400" },
  { key: "delivered", label: "Completed",             color: "text-emerald-400" },
  { key: "cancelled", label: "Cancelled",             color: "text-muted-foreground" },
];

const STATUS_BADGE: Record<string, string> = {
  new:        "bg-blue-500/15 text-blue-400 border-blue-500/20",
  posted:     "bg-yellow-500/15 text-yellow-400 border-yellow-500/20",
  dispatched: "bg-purple-500/15 text-purple-400 border-purple-500/20",
  picked_up:  "bg-orange-500/15 text-orange-400 border-orange-500/20",
  delivered:  "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
  cancelled:  "bg-muted/40 text-muted-foreground border-border",
};

const STATUS_LABEL: Record<string, string> = {
  new: "New", posted: "Posted", dispatched: "Dispatched",
  picked_up: "Picked Up", delivered: "Delivered", cancelled: "Cancelled",
};

function OrdersContent() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("new");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({ status: activeTab });
    if (search) q.set("search", search);
    const r = await fetch(`/api/hv/orders?${q}`);
    if (r.ok) setOrders(await r.json());
    setLoading(false);
  }, [activeTab, search]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const openOrder = (id: number) => { window.location.href = `/broker/orders/${id}`; };

  const fmtDate = (d?: string | null) => {
    if (!d) return null;
    try { return format(parseISO(d), "MMM d, yyyy"); } catch { return d; }
  };

  return (
    <div className="space-y-6 max-w-7xl">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Orders</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Dispatched orders are on the{" "}
            <a href="/broker/dispatch" className="text-orange-400 hover:text-orange-300 underline underline-offset-2">Dispatch</a> screen
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/broker/loadboard"
            className="flex items-center gap-2 px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-foreground font-semibold rounded-lg text-sm transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" /></svg>
            Load Board
          </a>
          <a href="/broker/leads"
            className="flex items-center gap-2 px-4 py-2.5 bg-muted hover:bg-muted border border-border text-foreground font-semibold rounded-lg text-sm transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
            Leads
          </a>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-card border border-border rounded-xl p-1.5">
        {TABS.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={`flex-1 px-3 py-2.5 text-sm font-semibold rounded-lg transition-colors ${activeTab === tab.key ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <svg className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by quote ID, name, or phone…"
          className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-lg text-foreground text-sm focus:border-orange-500 focus:outline-none placeholder:text-muted-foreground" />
      </div>

      <div className="text-sm text-muted-foreground font-medium">{orders.length} order{orders.length !== 1 ? "s" : ""}</div>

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
                  {["Quote ID", "Customer", "Phone", "Route", "Vehicles", activeTab === "delivered" ? "Delivered" : "Ship Date", "Total", "Status", "Carrier", ""].map(h => (
                    <th key={h} className="px-5 py-3.5 text-left text-xs font-bold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-5 py-20 text-center">
                      <div className="text-muted-foreground text-base font-medium">
                        No {TABS.find(t => t.key === activeTab)?.label.toLowerCase()} yet
                      </div>
                      {activeTab === "new" && (
                        <a href="/broker/leads" className="text-orange-400 text-sm hover:text-orange-300 mt-2 inline-block">
                          Convert a lead to create an order →
                        </a>
                      )}
                      {activeTab === "delivered" && (
                        <p className="text-muted-foreground text-sm mt-2">Orders marked as delivered on the Dispatch screen will appear here.</p>
                      )}
                    </td>
                  </tr>
                )}
                {orders.map(o => (
                  <tr key={o.id} onClick={() => openOrder(o.id)}
                    className="border-b border-border/50 hover:bg-muted/30 cursor-pointer transition-colors">
                    <td className="px-5 py-4 font-mono text-orange-400 text-sm font-bold whitespace-nowrap">{o.quote_id}</td>
                    <td className="px-5 py-4 text-foreground font-semibold text-sm whitespace-nowrap">{o.customer_name || <span className="text-muted-foreground font-normal italic">—</span>}</td>
                    <td className="px-5 py-4 text-foreground text-sm whitespace-nowrap">{o.customer_phone || <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-5 py-4 text-foreground text-sm whitespace-nowrap">
                      {o.pickup_city && o.dropoff_city
                        ? <span className="flex items-center gap-1.5">
                            <span>{o.pickup_city}, {o.pickup_state || ""}</span>
                            <span className="text-muted-foreground">→</span>
                            <span>{o.dropoff_city}, {o.dropoff_state || ""}</span>
                          </span>
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className="text-sm font-semibold bg-muted text-foreground px-2.5 py-1 rounded-full">{o.vehicle_count ?? 0}</span>
                    </td>
                    <td className="px-5 py-4 text-muted-foreground text-sm whitespace-nowrap">
                      {activeTab === "delivered"
                        ? fmtDate(o.delivered_at) || <span className="text-muted-foreground">—</span>
                        : fmtDate(o.ship_date) || <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-5 py-4 text-emerald-400 font-bold text-sm whitespace-nowrap">
                      {o.total_price ? `$${parseFloat(o.total_price).toLocaleString()}` : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className="px-5 py-4">
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full border uppercase tracking-wide ${STATUS_BADGE[o.status] || "bg-muted text-muted-foreground border-border"}`}>
                        {STATUS_LABEL[o.status] || o.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-muted-foreground text-sm whitespace-nowrap">{o.carrier_name || <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-5 py-4" onClick={e => e.stopPropagation()}>
                      <button onClick={() => openOrder(o.id)} className="text-sm text-orange-400 hover:text-orange-300 font-semibold whitespace-nowrap">
                        Open →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BrokerOrders() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Orders">
          <OrdersContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
