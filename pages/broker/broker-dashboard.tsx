import { useEffect, useMemo, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
  PieChart, Pie, Cell,
} from "recharts";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import { formatTtl } from "@/lib/format-time";

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-500/20 text-blue-400",
  contacted: "bg-yellow-500/20 text-yellow-400",
  quoted: "bg-amber-500/20 text-amber-500",
  booked: "bg-emerald-500/20 text-emerald-400",
  dispatched: "bg-purple-500/20 text-purple-400",
  delivered: "bg-teal-500/20 text-teal-400",
  lost: "bg-red-500/20 text-red-400",
  cancelled: "bg-zinc-500/20 text-zinc-400",
};

const STATUS_LABELS: Record<string, string> = {
  new: "Lead In",
  contacted: "Contact Made",
  quoted: "Quoted",
  booked: "Booked",
  dispatched: "Dispatched",
  delivered: "Delivered",
  lost: "Closed Lost",
  cancelled: "Cancelled",
};

const PIPELINE_PIE_COLORS = ["#60a5fa", "#a78bfa", "#f472b6", "#fb923c", "#34d399", "#facc15", "#94a3b8", "#f87171"];
const LOSS_PIE_COLORS = ["#f87171", "#fb923c", "#facc15", "#a78bfa", "#60a5fa", "#94a3b8"];

function fmtCurrency(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function fmtCurrencyFull(n: number) {
  return `$${(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function KpiCard({
  label, value, gradient, testId,
}: { label: string; value: string; gradient: string; testId: string }) {
  return (
    <div
      className={`rounded-xl p-4 text-white shadow-md relative overflow-hidden ${gradient}`}
      data-testid={testId}
    >
      <div className="text-[11px] font-medium opacity-90 uppercase tracking-wide">{label}</div>
      <div className="text-3xl font-extrabold mt-1">{value}</div>
    </div>
  );
}

function ChartCard({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="bg-card border border-border rounded-xl p-5" data-testid={testId}>
      <div className="text-base font-bold text-foreground mb-4">{title}</div>
      {children}
    </div>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-foreground mb-1.5">{label}</label>
      {children}
    </div>
  );
}

function Dashboard() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"overview" | "agents" | "deals">("overview");
  const [filters, setFilters] = useState({ owner: "", status: "", source: "", label: "" });

  useEffect(() => {
    fetch("/api/hv/dashboard/stats")
      .then(r => r.json()).then(setStats).finally(() => setLoading(false));
  }, []);

  const k = stats?.kpi || {};

  const wonMonthly = useMemo(() => (stats?.wonMonthly || []).map((d: any) => ({
    ...d,
    label: d.month ? format(parseISO(d.month), "MMM yyyy") : "",
    value: Number(d.value) || 0,
    deals: Number(d.deals) || 0,
  })), [stats]);

  const projMonthly = useMemo(() => (stats?.projectionMonthly || []).map((d: any) => ({
    ...d,
    label: d.month ? format(parseISO(d.month), "MMM yyyy") : "",
    value: Number(d.value) || 0,
    deals: Number(d.deals) || 0,
  })), [stats]);

  const pipelineDonut = useMemo(() => {
    const rows = (stats?.byStatus || []).map((s: any) => ({
      name: STATUS_LABELS[s.status] || s.status,
      value: Number(s.count) || 0,
      money: Number(s.value) || 0,
    })).filter((r: any) => r.value > 0);
    return rows;
  }, [stats]);

  const pipelineTotal = pipelineDonut.reduce((s: number, r: any) => s + r.value, 0);

  const lossDonut = useMemo(() => (stats?.lossReasons || []).map((s: any) => ({
    name: s.reason,
    value: Number(s.count) || 0,
  })), [stats]);

  const recent = stats?.recent || [];

  // Apply filter chips locally to recent table
  const filteredRecent = recent.filter((l: any) => {
    if (filters.status && l.status !== filters.status) return false;
    if (filters.owner && String(l.assigned_to || "") !== filters.owner) return false;
    if (filters.source && (l.source || "") !== filters.source) return false;
    return true;
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-[1500px] mx-auto" data-testid="dashboard-root">
      {/* ── Header bar with tabs ───────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-extrabold text-foreground">Broker Dashboard</h1>
          <span className="text-[10px] font-bold text-muted-foreground tracking-wider uppercase">Haul.VIN CRM</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="bg-muted/60 rounded-lg p-1 flex">
            {(["overview", "agents", "deals"] as const).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
                className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors capitalize ${
                  tab === t ? "bg-card text-foreground shadow" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <a
            href="/broker/settings"
            data-testid="link-setup-dashboard"
            className="px-4 py-1.5 text-sm font-semibold rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors"
          >
            Setup dashboard
          </a>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-5">
        {/* ── Left: KPIs + line charts ─────────────────────────────────── */}
        <div className="col-span-12 lg:col-span-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard testId="kpi-total-sales" label="Total sales" value={fmtCurrency(k.total_sales || 0)}
              gradient="bg-gradient-to-br from-violet-700 to-indigo-800" />
            <KpiCard testId="kpi-win-rate" label="Win rate" value={`${(k.win_rate || 0).toFixed(2)}%`}
              gradient="bg-gradient-to-br from-violet-600 to-blue-700" />
            <KpiCard testId="kpi-close-rate" label="Close rate" value={`${(k.close_rate || 0).toFixed(2)}%`}
              gradient="bg-gradient-to-br from-blue-600 to-cyan-700" />
            <KpiCard testId="kpi-avg-days-to-close" label="Avg days to close" value={(k.avg_days_to_close || 0).toFixed(2)}
              gradient="bg-gradient-to-br from-emerald-600 to-teal-700" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard testId="kpi-pipeline-value" label="Pipeline value" value={fmtCurrency(k.pipeline_value || 0)}
              gradient="bg-gradient-to-br from-violet-500 to-indigo-700" />
            <KpiCard testId="kpi-open-deals" label="Open deals" value={(k.open_deals || 0).toLocaleString()}
              gradient="bg-gradient-to-br from-fuchsia-500 to-violet-700" />
            <KpiCard testId="kpi-weighted-value" label="Weighted value" value={fmtCurrency(k.weighted_value || 0)}
              gradient="bg-gradient-to-br from-sky-500 to-indigo-700" />
            <KpiCard testId="kpi-avg-open-age" label="Avg open deal age" value={(k.avg_open_deal_age || 0).toFixed(2)}
              gradient="bg-gradient-to-br from-cyan-500 to-emerald-700" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard testId="kpi-avg-ttl" label="Avg time-to-lead" value={formatTtl(k.avg_ttl_seconds)}
              gradient="bg-gradient-to-br from-orange-500 to-rose-700" />
            <KpiCard testId="kpi-median-ttl" label="Median time-to-lead" value={formatTtl(k.median_ttl_seconds)}
              gradient="bg-gradient-to-br from-amber-500 to-orange-700" />
            <KpiCard testId="kpi-contacted-under-5m"
              label="Contacted < 5m"
              value={`${k.contacted_count > 0 ? ((Number(k.contacted_under_5m || 0) / Number(k.contacted_count)) * 100).toFixed(0) : 0}%`}
              gradient="bg-gradient-to-br from-emerald-500 to-green-700" />
            <KpiCard testId="kpi-uncontacted-open" label="Uncontacted open" value={(k.uncontacted_open || 0).toLocaleString()}
              gradient="bg-gradient-to-br from-rose-500 to-red-700" />
          </div>

          <ChartCard title="Won deals (last 12 months)" testId="chart-won-deals">
            {wonMonthly.length === 0 ? (
              <div className="h-[200px] flex items-center justify-center text-muted-foreground text-sm">No data yet</div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={wonMonthly} margin={{ top: 10, right: 16, bottom: 0, left: -10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} tickFormatter={(v) => fmtCurrency(v)} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--popover-foreground)" }} formatter={(v: any, name) => name === "value" ? [fmtCurrencyFull(Number(v)), "Closed value"] : [v, "Won deals"]} />
                  <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => v === "value" ? "Closed value" : "Won deals"} />
                  <Line yAxisId="left" type="monotone" dataKey="value" stroke="#1d4ed8" strokeWidth={2.5} dot={false} />
                  <Line yAxisId="right" type="monotone" dataKey="deals" stroke="#38bdf8" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <ChartCard title="Deals projection (future 12 months)" testId="chart-projection">
            {projMonthly.length === 0 ? (
              <div className="h-[200px] flex items-center justify-center text-muted-foreground text-sm">No data yet</div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={projMonthly} margin={{ top: 10, right: 16, bottom: 0, left: -10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} tickFormatter={(v) => fmtCurrency(v)} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--popover-foreground)" }} formatter={(v: any, name) => name === "value" ? [fmtCurrencyFull(Number(v)), "Projected value"] : [v, "Deals due"]} />
                  <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => v === "value" ? "Projected value" : "Deals due"} />
                  <Line yAxisId="left" type="monotone" dataKey="value" stroke="#1d4ed8" strokeWidth={2.5} dot={false} />
                  <Line yAxisId="right" type="monotone" dataKey="deals" stroke="#38bdf8" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>

        {/* ── Middle: donut charts ─────────────────────────────────────── */}
        <div className="col-span-12 lg:col-span-3 space-y-5">
          <ChartCard title="Sales pipeline" testId="chart-pipeline">
            {pipelineDonut.length === 0 ? (
              <div className="h-[260px] flex items-center justify-center text-muted-foreground text-sm">No data yet</div>
            ) : (
              <div className="relative">
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie data={pipelineDonut} dataKey="value" nameKey="name" innerRadius={58} outerRadius={92} paddingAngle={1} stroke="none">
                      {pipelineDonut.map((_: any, i: number) => <Cell key={i} fill={PIPELINE_PIE_COLORS[i % PIPELINE_PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--popover-foreground)" }} formatter={(v: any, _n: any, p: any) => [`${v} leads (${pipelineTotal > 0 ? ((Number(v) / pipelineTotal) * 100).toFixed(2) : 0}%)`, p?.payload?.name]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                  {pipelineDonut.map((r: any, i: number) => (
                    <div key={r.name} className="flex items-center gap-1.5 truncate">
                      <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: PIPELINE_PIE_COLORS[i % PIPELINE_PIE_COLORS.length] }} />
                      <span className="text-foreground truncate">{r.name} {pipelineTotal > 0 ? `${((r.value / pipelineTotal) * 100).toFixed(2)}%` : ""}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ChartCard>

          <ChartCard title="Deal loss reasons" testId="chart-loss-reasons">
            {lossDonut.length === 0 ? (
              <div className="h-[260px] flex items-center justify-center text-muted-foreground text-sm">No lost deals yet</div>
            ) : (
              <div className="relative">
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie data={lossDonut} dataKey="value" nameKey="name" innerRadius={58} outerRadius={92} paddingAngle={1} stroke="none">
                      {lossDonut.map((_: any, i: number) => <Cell key={i} fill={LOSS_PIE_COLORS[i % LOSS_PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--popover-foreground)" }} formatter={(v: any, _n: any, p: any) => [`${v} leads`, p?.payload?.name]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                  {lossDonut.map((r: any, i: number) => (
                    <div key={r.name} className="flex items-center gap-1.5 truncate">
                      <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: LOSS_PIE_COLORS[i % LOSS_PIE_COLORS.length] }} />
                      <span className="text-foreground truncate">{r.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ChartCard>
        </div>

        {/* ── Right: Filters sidebar ───────────────────────────────────── */}
        <div className="col-span-12 lg:col-span-3 space-y-4">
          <div className="bg-card border border-border rounded-xl p-5 space-y-4" data-testid="dashboard-filters">
            <FilterRow label="Report date">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="px-2 py-1.5 bg-muted rounded border border-border flex-1">Last 12 mo</span>
                <span>–</span>
                <span className="px-2 py-1.5 bg-muted rounded border border-border flex-1">Today</span>
              </div>
            </FilterRow>
            <FilterRow label="Deal Owner">
              <select value={filters.owner} onChange={e => setFilters(f => ({ ...f, owner: e.target.value }))}
                data-testid="filter-owner"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
                <option value="">All</option>
                {(stats?.byUser || []).filter((u: any) => u.assigned_to !== "Unassigned").map((u: any) => (
                  <option key={u.assigned_to} value={u.assigned_to}>{u.name || u.assigned_to}</option>
                ))}
              </select>
            </FilterRow>
            <FilterRow label="Deal Stage">
              <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}
                data-testid="filter-status"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
                <option value="">All</option>
                {Object.keys(STATUS_LABELS).map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </FilterRow>
            <FilterRow label="Pipeline">
              <select value={filters.label} onChange={e => setFilters(f => ({ ...f, label: e.target.value }))}
                data-testid="filter-pipeline"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
                <option value="">All</option>
                <option value="standard">Standard</option>
              </select>
            </FilterRow>
            <FilterRow label="Source">
              <select value={filters.source} onChange={e => setFilters(f => ({ ...f, source: e.target.value }))}
                data-testid="filter-source"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
                <option value="">All</option>
                <option value="manual">Manual</option>
                <option value="web_form">Web Form</option>
                <option value="booking_form">Booking Form</option>
              </select>
            </FilterRow>
          </div>

          <div className="bg-gradient-to-br from-violet-50 to-orange-50 dark:from-violet-950/30 dark:to-orange-950/30 border border-border rounded-xl p-5">
            <div className="flex items-start justify-between mb-3">
              <div className="text-base font-bold text-foreground">Have questions?</div>
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-sm font-bold">N</div>
            </div>
            <div className="space-y-1.5 text-sm">
              <a href="/broker/settings" className="block text-orange-500 hover:text-orange-600 font-medium">Dashboard setup guide</a>
              <a href="mailto:support@haul.vin" className="block text-orange-500 hover:text-orange-600 font-medium">Contact support</a>
              <a href="/broker/leads" className="block text-orange-500 hover:text-orange-600 font-medium">Add a lead</a>
            </div>
          </div>
        </div>
      </div>

      {/* ── Recent leads table ───────────────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-wider">Recent Leads</h2>
          <a href="/broker/leads" className="text-xs text-orange-500 hover:text-orange-600 font-semibold">View all →</a>
        </div>
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  {["Quote ID", "Name", "Route", "Ship Date", "Assigned", "Value", "Status"].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-[10px] font-bold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRecent.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    No leads match your filters — <a href="/broker/leads" className="text-orange-500 hover:underline">view all leads</a>
                  </td></tr>
                )}
                {filteredRecent.slice(0, 12).map((l: any) => (
                  <tr key={l.id} data-testid={`row-recent-lead-${l.id}`}
                    className="border-b border-border/50 hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => window.location.href = `/broker/leads/${l.id}`}>
                    <td className="px-4 py-3 font-mono text-orange-500 text-xs">{l.quote_id}</td>
                    <td className="px-4 py-3 text-foreground font-medium">{l.name || <span className="text-muted-foreground italic">—</span>}</td>
                    <td className="px-4 py-3 text-foreground whitespace-nowrap">
                      {l.pickup_city && l.dropoff_city
                        ? `${l.pickup_city}, ${l.pickup_state || ""} → ${l.dropoff_city}, ${l.dropoff_state || ""}`
                        : <span className="text-muted-foreground italic">—</span>}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                      {l.ship_date ? format(parseISO(l.ship_date), "MMM d, yyyy") : <span className="text-muted-foreground italic">—</span>}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{l.assignee_name || <span className="text-muted-foreground">Unassigned</span>}</td>
                    <td className="px-4 py-3 text-foreground font-semibold">{l.total_price ? fmtCurrencyFull(Number(l.total_price)) : <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-4 py-3">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${STATUS_COLORS[l.status] || "bg-muted text-muted-foreground"}`}>{l.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── Bottom marketing bar ─────────────────────────────────────── */}
      <div className="rounded-xl bg-gradient-to-r from-violet-700 via-purple-700 to-orange-600 px-6 py-3 text-center text-sm font-semibold text-white shadow"
        data-testid="banner-cta">
        Send your first booking form straight from a lead — track signed PDFs, payments, and dispatch in one place.
      </div>
    </div>
  );
}

export default function BrokerDashboard() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Dashboard">
          <Dashboard />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
