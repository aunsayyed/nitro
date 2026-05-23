import { useState, useEffect, useCallback, useMemo } from "react";
import { format, startOfMonth, endOfMonth, subMonths, subDays, startOfQuarter, startOfYear, endOfYear, parseISO } from "date-fns";
import { useHvAuth, BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

type Scope = "own" | "team" | "all";
type Granularity = "day" | "month" | "year";
type ColType = "text" | "int" | "money" | "pct" | "duration";
type Column = { key: string; label: string; type: ColType };
type ReportData = {
  title: string;
  columns: Column[];
  rows: Record<string, any>[];
  summary: Record<string, number | string>;
  meta?: Record<string, any>;
};
type UserOpt = { id: string; name: string; email: string; team_id: number | null; team_name?: string };
type TeamOpt = { id: number; name: string };
type SourceOpt = { id: number; name: string; cost_monthly: number };

const REPORT_GROUPS: { label: string; reports: { key: string; name: string; desc: string }[] }[] = [
  {
    label: "Leads",
    reports: [
      { key: "total_leads", name: "Total Leads", desc: "Lead intake over time" },
      { key: "lead_source", name: "Leads by Source", desc: "Where your leads come from" },
      { key: "leads_by_team", name: "Leads by Team", desc: "Distribution across teams" },
      { key: "leads_by_user", name: "Leads by User", desc: "Per-rep lead count and conversion" },
      { key: "time_to_lead", name: "Time-to-Lead (TTL)", desc: "How fast reps reach leads" },
      { key: "conversion_funnel", name: "Conversion Funnel", desc: "Lead → Contact → Quote → Won" },
    ],
  },
  {
    label: "Sales",
    reports: [
      { key: "sales", name: "Sales Report", desc: "Won deals over time" },
      { key: "deals_by_source", name: "Deals by Lead Source", desc: "Which sources convert" },
      { key: "order_value", name: "Order Value", desc: "Order totals over time" },
      { key: "top_routes", name: "Top Lanes", desc: "Most common routes" },
      { key: "payment_methods", name: "Payment Methods", desc: "How customers pay" },
    ],
  },
  {
    label: "Financial",
    reports: [
      { key: "margin", name: "Margin Report", desc: "Revenue vs carrier cost" },
      { key: "financial_health", name: "Financial Health", desc: "Overall KPIs in one view" },
      { key: "acquisition_cost", name: "Acquisition Cost (CAC)", desc: "Spend ÷ leads/won per source" },
    ],
  },
  {
    label: "Operations",
    reports: [
      { key: "fulfillment", name: "Fulfillment", desc: "Order status breakdown" },
      { key: "lost_deals", name: "Lost Deals", desc: "Lost leads with reasons" },
    ],
  },
];

type Preset = { key: string; label: string; range: () => { from: Date; to: Date } };
const today = () => new Date();
const PRESETS: Preset[] = [
  { key: "this_month", label: "This Month", range: () => ({ from: startOfMonth(today()), to: endOfMonth(today()) }) },
  { key: "last_month", label: "Last Month", range: () => { const d = subMonths(today(), 1); return { from: startOfMonth(d), to: endOfMonth(d) }; } },
  { key: "7d", label: "Last 7 Days", range: () => ({ from: subDays(today(), 6), to: today() }) },
  { key: "30d", label: "Last 30 Days", range: () => ({ from: subDays(today(), 29), to: today() }) },
  { key: "90d", label: "Last 90 Days", range: () => ({ from: subDays(today(), 89), to: today() }) },
  { key: "this_quarter", label: "This Quarter", range: () => ({ from: startOfQuarter(today()), to: today() }) },
  { key: "ytd", label: "YTD", range: () => ({ from: startOfYear(today()), to: today() }) },
  { key: "this_year", label: "This Year", range: () => ({ from: startOfYear(today()), to: endOfYear(today()) }) },
  { key: "custom", label: "Custom", range: () => ({ from: startOfMonth(today()), to: endOfMonth(today()) }) },
];

// ── Formatters ─────────────────────────────────────────────────────────────
function fmtMoney(n: any): string {
  const v = Number(n) || 0;
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
function fmtPct(n: any): string {
  const v = Number(n) || 0;
  return (v * 100).toFixed(1) + "%";
}
function fmtInt(n: any): string {
  return (Number(n) || 0).toLocaleString();
}
function fmtDuration(sec: any): string {
  const s = Number(sec);
  if (!s || !isFinite(s)) return "—";
  if (s < 60) return Math.round(s) + "s";
  if (s < 3600) return Math.round(s / 60) + "m";
  if (s < 86400) return (s / 3600).toFixed(1) + "h";
  return (s / 86400).toFixed(1) + "d";
}
function fmtCell(v: any, t: ColType): string {
  if (v === null || v === undefined || v === "") return "—";
  if (t === "money") return fmtMoney(v);
  if (t === "pct") return fmtPct(v);
  if (t === "int") return fmtInt(v);
  if (t === "duration") return fmtDuration(v);
  return String(v);
}

// ── Component ──────────────────────────────────────────────────────────────
function ReportsContent() {
  const { user } = useHvAuth();
  const u = user as any;
  const isSuper = u?.role === "super_admin" || u?.role === "super";
  const allowedScope: Scope = useMemo(() => {
    if (isSuper) return "all";
    const r = u?.permissions?.reports;
    return r === "all" || r === "team" || r === "own" ? r : "own";
  }, [u, isSuper]);

  const [scope, setScope] = useState<Scope>(allowedScope);
  useEffect(() => { setScope(allowedScope); }, [allowedScope]);

  const [reportType, setReportType] = useState<string>("financial_health");
  const [granularity, setGranularity] = useState<Granularity>("month");
  const [presetKey, setPresetKey] = useState<string>("this_month");
  const initial = PRESETS[0].range();
  const [from, setFrom] = useState<string>(format(initial.from, "yyyy-MM-dd"));
  const [to, setTo] = useState<string>(format(initial.to, "yyyy-MM-dd"));
  const [filterUserId, setFilterUserId] = useState<string>("");
  const [filterTeamId, setFilterTeamId] = useState<string>("");
  const [filterSourceId, setFilterSourceId] = useState<string>("");

  const [users, setUsers] = useState<UserOpt[]>([]);
  const [teams, setTeams] = useState<TeamOpt[]>([]);
  const [sources, setSources] = useState<SourceOpt[]>([]);

  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");

  // Load filter dropdowns once
  useEffect(() => {
    (async () => {
      const [u, t, s] = await Promise.all([
        fetch("/api/hv/reports/users").then(r => r.ok ? r.json() : []),
        fetch("/api/hv/reports/teams").then(r => r.ok ? r.json() : []),
        fetch("/api/hv/reports/sources").then(r => r.ok ? r.json() : []),
      ]);
      setUsers(Array.isArray(u) ? u : []);
      setTeams(Array.isArray(t) ? t : []);
      setSources(Array.isArray(s) ? s : []);
    })();
  }, []);

  // When team filter changes, narrow user list
  const filteredUsers = useMemo(
    () => filterTeamId ? users.filter(u => String(u.team_id) === filterTeamId) : users,
    [filterTeamId, users]
  );
  useEffect(() => {
    if (filterTeamId && filterUserId && !filteredUsers.find(u => u.id === filterUserId)) setFilterUserId("");
  }, [filterTeamId, filteredUsers, filterUserId]);

  // Apply preset
  const applyPreset = (key: string) => {
    setPresetKey(key);
    if (key === "custom") return;
    const p = PRESETS.find(x => x.key === key);
    if (!p) return;
    const r = p.range();
    setFrom(format(r.from, "yyyy-MM-dd"));
    setTo(format(r.to, "yyyy-MM-dd"));
  };

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const q = new URLSearchParams();
      q.set("type", reportType);
      q.set("scope", scope);
      q.set("from", from);
      q.set("to", to);
      q.set("granularity", granularity);
      if (filterUserId) q.set("user_id", filterUserId);
      if (filterTeamId) q.set("team_id", filterTeamId);
      if (filterSourceId) q.set("source_id", filterSourceId);
      const r = await fetch(`/api/hv/reports?${q}`);
      if (!r.ok) {
        const t = await r.text();
        throw new Error(t || `HTTP ${r.status}`);
      }
      const j = await r.json();
      setData(j);
    } catch (e: any) {
      setError(e.message || "Failed to load report");
      setData(null);
    } finally { setLoading(false); }
  }, [reportType, scope, from, to, granularity, filterUserId, filterTeamId, filterSourceId]);

  useEffect(() => { load(); }, [load]);

  // ── PDF Generation ───────────────────────────────────────────────────────
  const downloadPdf = () => {
    if (!data) return;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
    const W = doc.internal.pageSize.getWidth();
    const margin = 36;
    const companyName = (user as any)?.company_name || "Haul.VIN Broker";

    // Header
    doc.setFontSize(18);
    doc.setTextColor(20, 20, 20);
    doc.text(data.title, margin, 50);

    doc.setFontSize(9);
    doc.setTextColor(120, 120, 120);
    doc.text(companyName, margin, 66);

    // Meta line
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
    const scopeLabel = scope === "all" ? "Company" : scope === "team" ? "Team" : "Mine";
    const metaLine = `Period: ${from} → ${to}  •  Scope: ${scopeLabel}  •  Generated: ${format(new Date(), "MMM d, yyyy h:mm a")}`;
    doc.text(metaLine, margin, 82);

    // Summary cards row
    let y = 100;
    if (data.summary && Object.keys(data.summary).length) {
      const items = Object.entries(data.summary);
      const cardW = (W - margin * 2) / Math.min(items.length, 4);
      const cardH = 50;
      items.slice(0, 8).forEach(([k, v], i) => {
        const col = i % 4;
        const row = Math.floor(i / 4);
        const x = margin + col * cardW;
        const yc = y + row * (cardH + 8);
        doc.setDrawColor(220, 220, 220);
        doc.setFillColor(248, 248, 248);
        doc.roundedRect(x, yc, cardW - 8, cardH, 4, 4, "FD");
        doc.setFontSize(8);
        doc.setTextColor(110, 110, 110);
        doc.text(String(k).toUpperCase(), x + 10, yc + 16);
        doc.setFontSize(13);
        doc.setTextColor(20, 20, 20);
        const vStr = formatSummaryValue(k, v, data.meta);
        doc.text(vStr, x + 10, yc + 36);
      });
      y += Math.ceil(Math.min(items.length, 8) / 4) * (cardH + 8) + 8;
    }

    // Table
    autoTable(doc, {
      startY: y,
      head: [data.columns.map(c => c.label)],
      body: data.rows.map(row => data.columns.map(c => fmtCell(row[c.key], c.type))),
      styles: { fontSize: 9, cellPadding: 6, textColor: [40, 40, 40] },
      headStyles: { fillColor: [255, 102, 51], textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      margin: { left: margin, right: margin },
      didDrawPage: (d) => {
        const pageStr = `Page ${doc.getNumberOfPages()}`;
        doc.setFontSize(8); doc.setTextColor(150, 150, 150);
        doc.text(pageStr, W - margin, doc.internal.pageSize.getHeight() - 16, { align: "right" });
      },
    });

    const fname = `${data.title.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}_${from}_to_${to}.pdf`;
    doc.save(fname);
  };

  function formatSummaryValue(label: string, v: any, meta?: any): string {
    const fd = meta?.format_as_duration as string[] | undefined;
    if (fd?.includes(label)) return fmtDuration(v);
    if (typeof v === "number") {
      const lower = label.toLowerCase();
      if (lower.includes("revenue") || lower.includes("value") || lower.includes("margin") || lower.includes("spend") || lower.includes("cost")) return fmtMoney(v);
      if (lower.includes("%") || lower.includes(" pct") || lower.endsWith(" %")) return fmtPct(v);
      return fmtInt(v);
    }
    return String(v);
  }

  // ── Render ───────────────────────────────────────────────────────────────
  const currentReport = REPORT_GROUPS.flatMap(g => g.reports).find(r => r.key === reportType);
  const showGranularity = ["total_leads", "sales", "order_value", "margin", "financial_health"].includes(reportType);
  const showUserFilter = scope !== "own";
  const showTeamFilter = scope === "all";

  return (
    <div className="grid grid-cols-12 gap-4 max-w-[1600px]">
      {/* ── Left Sidebar: Report List ── */}
      <aside className="col-span-12 lg:col-span-3 xl:col-span-3">
        <div className="bg-card border border-border rounded-lg overflow-hidden sticky top-2">
          <div className="px-4 py-3 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground">Reports</h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">Pick a report to generate</p>
          </div>
          <div className="max-h-[calc(100vh-180px)] overflow-y-auto">
            {REPORT_GROUPS.map(group => (
              <div key={group.label}>
                <div className="px-4 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-background/40">
                  {group.label}
                </div>
                {group.reports.map(r => (
                  <button
                    key={r.key}
                    onClick={() => setReportType(r.key)}
                    data-testid={`report-${r.key}`}
                    className={`w-full text-left px-4 py-2.5 border-l-2 transition-colors ${
                      reportType === r.key
                        ? "border-orange-500 bg-orange-50 dark:bg-orange-950/30"
                        : "border-transparent hover:bg-muted/40"
                    }`}
                  >
                    <div className={`text-sm font-medium ${reportType === r.key ? "text-orange-700 dark:text-orange-300" : "text-foreground"}`}>{r.name}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">{r.desc}</div>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* ── Main: Filters + Preview ── */}
      <main className="col-span-12 lg:col-span-9 xl:col-span-9 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-lg font-semibold text-foreground tracking-tight">{currentReport?.name || "Report"}</h1>
            <p className="text-xs text-muted-foreground mt-0.5">{currentReport?.desc}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={load}
              disabled={loading}
              data-testid="button-refresh"
              className="px-3 py-2 text-xs font-medium text-foreground bg-muted hover:bg-muted/70 rounded-md disabled:opacity-50"
            >
              {loading ? "Loading…" : "Refresh"}
            </button>
            <button
              onClick={downloadPdf}
              disabled={!data || loading}
              data-testid="button-download-pdf"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-md disabled:opacity-50 transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              Download PDF
            </button>
          </div>
        </div>

        {/* Scope tabs */}
        <div className="flex items-center gap-1 bg-muted rounded-md p-1 w-fit">
          {(["own", "team", "all"] as Scope[]).map(s => {
            const isAllowed = (
              s === "own" ||
              (s === "team" && (allowedScope === "team" || allowedScope === "all")) ||
              (s === "all" && allowedScope === "all")
            );
            const labels = { own: "Mine", team: "Team", all: "Company" };
            return (
              <button
                key={s}
                disabled={!isAllowed}
                onClick={() => setScope(s)}
                data-testid={`scope-${s}`}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  scope === s ? "bg-orange-500 text-white" : isAllowed ? "text-muted-foreground hover:text-foreground" : "text-muted-foreground/40 cursor-not-allowed"
                }`}
              >
                {labels[s]}
              </button>
            );
          })}
        </div>

        {/* Filters */}
        <div className="bg-card border border-border rounded-lg p-4 space-y-3">
          {/* Date presets */}
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map(p => (
              <button
                key={p.key}
                onClick={() => applyPreset(p.key)}
                data-testid={`preset-${p.key}`}
                className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                  presetKey === p.key ? "bg-orange-500 text-white border-orange-500" : "bg-muted text-foreground border-border hover:border-foreground/40"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Date inputs + granularity + filters */}
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] font-semibold text-muted-foreground uppercase mb-1">From</label>
              <input
                type="date" value={from}
                onChange={e => { setFrom(e.target.value); setPresetKey("custom"); }}
                data-testid="input-from"
                className="px-2.5 py-1.5 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-muted-foreground uppercase mb-1">To</label>
              <input
                type="date" value={to}
                onChange={e => { setTo(e.target.value); setPresetKey("custom"); }}
                data-testid="input-to"
                className="px-2.5 py-1.5 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40"
              />
            </div>
            {showGranularity && (
              <div>
                <label className="block text-[10px] font-semibold text-muted-foreground uppercase mb-1">Group By</label>
                <select
                  value={granularity}
                  onChange={e => setGranularity(e.target.value as Granularity)}
                  data-testid="select-granularity"
                  className="px-2.5 py-1.5 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40"
                >
                  <option value="day">Day</option>
                  <option value="month">Month</option>
                  <option value="year">Year</option>
                </select>
              </div>
            )}
            {showTeamFilter && (
              <div>
                <label className="block text-[10px] font-semibold text-muted-foreground uppercase mb-1">Team</label>
                <select
                  value={filterTeamId}
                  onChange={e => setFilterTeamId(e.target.value)}
                  data-testid="select-team"
                  className="px-2.5 py-1.5 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40 min-w-[140px]"
                >
                  <option value="">All Teams</option>
                  {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            )}
            {showUserFilter && (
              <div>
                <label className="block text-[10px] font-semibold text-muted-foreground uppercase mb-1">User</label>
                <select
                  value={filterUserId}
                  onChange={e => setFilterUserId(e.target.value)}
                  data-testid="select-user"
                  className="px-2.5 py-1.5 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40 min-w-[160px]"
                >
                  <option value="">All Users</option>
                  {filteredUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className="block text-[10px] font-semibold text-muted-foreground uppercase mb-1">Source</label>
              <select
                value={filterSourceId}
                onChange={e => setFilterSourceId(e.target.value)}
                data-testid="select-source"
                className="px-2.5 py-1.5 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40 min-w-[140px]"
              >
                <option value="">All Sources</option>
                {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="bg-red-950/40 border border-red-800/40 text-red-400 text-xs px-3 py-2 rounded">{error}</div>
        )}

        {/* Summary cards */}
        {data?.summary && Object.keys(data.summary).length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {Object.entries(data.summary).map(([k, v]) => (
              <div key={k} className="bg-card border border-border rounded-lg p-3" data-testid={`summary-${k.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{k}</div>
                <div className="mt-1 text-xl font-semibold text-foreground">{formatSummaryValue(k, v, data.meta)}</div>
              </div>
            ))}
          </div>
        )}

        {/* Table */}
        {data && (
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">{data.title}</h3>
              <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded">{data.rows.length} rows</span>
            </div>
            <div className="overflow-x-auto max-h-[60vh]">
              <table className="w-full text-sm">
                <thead className="bg-background/40 sticky top-0">
                  <tr className="border-b border-border">
                    {data.columns.map(c => (
                      <th key={c.key} className="px-4 py-2 text-left text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr><td colSpan={data.columns.length} className="px-4 py-8 text-center text-xs text-muted-foreground">No data for the selected period and filters.</td></tr>
                  )}
                  {data.rows.map((row, i) => (
                    <tr key={i} className="border-b border-border hover:bg-muted/30">
                      {data.columns.map(c => (
                        <td key={c.key} className={`px-4 py-2 text-xs text-foreground whitespace-nowrap ${["money", "int", "pct", "duration"].includes(c.type) ? "font-mono tabular-nums" : ""}`}>
                          {fmtCell(row[c.key], c.type)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.meta?.byReason && Array.isArray(data.meta.byReason) && data.meta.byReason.length > 0 && (
              <div className="border-t border-border px-4 py-3 bg-background/40">
                <h4 className="text-xs font-semibold text-foreground mb-2">Lost Deals — By Reason</h4>
                <div className="space-y-1.5">
                  {data.meta.byReason.map((br: any, i: number) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-foreground">{br.reason}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">{br.count} deals · {fmtMoney(br.lost_value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!data && !loading && !error && (
          <div className="text-center py-12 text-sm text-muted-foreground">Pick a report on the left to begin.</div>
        )}
      </main>
    </div>
  );
}

export default function BrokerReports() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Reports">
          <ReportsContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
