import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth, useHvAuth } from "./broker-shell";

type Scope = "own" | "team" | "all";

interface CommissionLead {
  id: number;
  customer_name: string;
  assigned_to: string | null;
  assignee_name: string | null;
  team_name: string | null;
  status: string;
  total_price: string | number | null;
  carrier_cost: string | number | null;
  margin: number;
  commission: number;
  rate_source: "user" | "team" | "none";
  rate_label: string;
  earned_at: string | null;
  pickup_city: string | null;
  pickup_state: string | null;
  dropoff_city: string | null;
  dropoff_state: string | null;
  quote_id: string | null;
}

interface ByUserRow {
  user_id: string | null;
  user_name: string;
  team_id: number | null;
  team_name: string | null;
  leads: number;
  revenue: number;
  margin: number;
  commission: number;
}

interface ByMonthRow {
  month: string;
  leads: number;
  revenue: number;
  margin: number;
  commission: number;
}

interface CommissionsResponse {
  scope: Scope;
  allowed: Scope;
  isSuper: boolean;
  from: string;
  to: string;
  totals: { revenue: number; margin: number; commission: number; leads: number };
  byUser: ByUserRow[];
  byMonth: ByMonthRow[];
  leads: CommissionLead[];
}

interface UserOpt {
  id: string;
  name: string;
  email: string;
  team_id: number | null;
  team_name: string | null;
}

const BRAND = "#FF6633";

const fmtMoney = (n: number | string | null | undefined) => {
  const v = Number(n) || 0;
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
};
const fmtMoneyShort = (n: number) => {
  if (Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(1)}k`;
  return fmtMoney(n);
};
const toDateInput = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

type PresetKey =
  | "this_month" | "last_month" | "this_quarter" | "this_year"
  | "ytd" | "last_7" | "last_30" | "last_90" | "custom";

function presetRange(k: PresetKey): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear(); const m = now.getMonth();
  if (k === "this_month") {
    return { from: toDateInput(new Date(y, m, 1)), to: toDateInput(new Date(y, m + 1, 0)) };
  }
  if (k === "last_month") {
    return { from: toDateInput(new Date(y, m - 1, 1)), to: toDateInput(new Date(y, m, 0)) };
  }
  if (k === "this_quarter") {
    const qStart = Math.floor(m / 3) * 3;
    return { from: toDateInput(new Date(y, qStart, 1)), to: toDateInput(new Date(y, qStart + 3, 0)) };
  }
  if (k === "this_year") {
    return { from: toDateInput(new Date(y, 0, 1)), to: toDateInput(new Date(y, 11, 31)) };
  }
  if (k === "ytd") {
    return { from: toDateInput(new Date(y, 0, 1)), to: toDateInput(now) };
  }
  if (k === "last_7") {
    const f = new Date(now); f.setDate(now.getDate() - 6);
    return { from: toDateInput(f), to: toDateInput(now) };
  }
  if (k === "last_30") {
    const f = new Date(now); f.setDate(now.getDate() - 29);
    return { from: toDateInput(f), to: toDateInput(now) };
  }
  if (k === "last_90") {
    const f = new Date(now); f.setDate(now.getDate() - 89);
    return { from: toDateInput(f), to: toDateInput(now) };
  }
  return { from: toDateInput(new Date(y, m, 1)), to: toDateInput(new Date(y, m + 1, 0)) };
}

function CommissionsPage() {
  const { user } = useHvAuth();
  const isSuper = user?.role === "super_admin" || user?.role === "super";

  const [scope, setScope] = useState<Scope>("own");
  const [preset, setPreset] = useState<PresetKey>("this_month");
  const initial = presetRange("this_month");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [userFilter, setUserFilter] = useState<string>("all");
  const [teamFilter, setTeamFilter] = useState<string>("all");

  const [data, setData] = useState<CommissionsResponse | null>(null);
  const [users, setUsers] = useState<UserOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Distinct teams derived from users list
  const teamOpts = useMemo(() => {
    const m = new Map<number, string>();
    for (const u of users) if (u.team_id != null) m.set(u.team_id, u.team_name || `Team ${u.team_id}`);
    return Array.from(m.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [users]);

  // Whenever preset changes (and not custom), update from/to
  useEffect(() => {
    if (preset === "custom") return;
    const r = presetRange(preset);
    setFrom(r.from);
    setTo(r.to);
  }, [preset]);

  // Fetch commissions
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ scope, from, to });
        if (userFilter && userFilter !== "all") params.set("user_id", userFilter);
        if (teamFilter && teamFilter !== "all") params.set("team_id", teamFilter);
        const r = await fetch(`/api/hv/commissions?${params.toString()}`, { credentials: "include" });
        if (!r.ok) throw new Error((await r.json()).error || "Failed to load commissions");
        const j = await r.json();
        if (!cancelled) setData(j);
      } catch (e: any) {
        if (!cancelled) setError(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [scope, from, to, userFilter, teamFilter]);

  // Load user list for super-admin / team filter
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/hv/commissions/users", { credentials: "include" });
        if (r.ok) setUsers(await r.json());
      } catch { /* noop */ }
    })();
  }, []);

  const allowed: Scope = data?.allowed || "own";
  const allowedRank = { own: 0, team: 1, all: 2 } as const;
  const canTeam = allowedRank[allowed] >= 1;
  const canAll = allowedRank[allowed] >= 2;

  // If caller is downgraded and current scope is too high, clamp it
  useEffect(() => {
    if (!data) return;
    if (allowedRank[scope] > allowedRank[allowed]) setScope(allowed);
  }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = data?.totals || { revenue: 0, margin: 0, commission: 0, leads: 0 };
  const avgPerLead = totals.leads > 0 ? totals.commission / totals.leads : 0;

  const showRepBreakdown = scope !== "own" || isSuper;

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 max-w-7xl mx-auto" data-testid="page-commissions">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">Commissions</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Earnings on won deals (booked, dispatched, delivered) for the selected date range.
        </p>
      </div>

      {/* Scope tabs */}
      <div className="flex flex-wrap gap-2 mb-4">
        {(["own", "team", "all"] as Scope[]).map(s => {
          const disabled = (s === "team" && !canTeam) || (s === "all" && !canAll);
          const active = scope === s;
          return (
            <button
              key={s}
              disabled={disabled}
              onClick={() => setScope(s)}
              data-testid={`scope-${s}`}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                active ? "text-white" : "bg-card border border-border text-foreground hover:bg-muted"
              } ${disabled ? "opacity-40 cursor-not-allowed" : ""}`}
              style={active ? { backgroundColor: BRAND } : {}}
            >
              {s === "own" ? "Mine" : s === "team" ? "Team" : "Company"}
            </button>
          );
        })}
        {data && (
          <span className="ml-auto text-xs text-muted-foreground self-center">
            {totals.leads} won deal{totals.leads === 1 ? "" : "s"} • {fmtMoney(totals.commission)} earned
          </span>
        )}
      </div>

      {/* Filter bar */}
      <div className="bg-card border border-border rounded-xl p-4 mb-6">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[260px]">
            <label className="block text-xs font-semibold text-muted-foreground mb-1">Date Range</label>
            <div className="flex flex-wrap gap-1.5">
              {([
                ["this_month", "This Month"],
                ["last_month", "Last Month"],
                ["last_7", "Last 7d"],
                ["last_30", "Last 30d"],
                ["last_90", "Last 90d"],
                ["this_quarter", "This Quarter"],
                ["ytd", "YTD"],
                ["this_year", "This Year"],
                ["custom", "Custom"],
              ] as [PresetKey, string][]).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setPreset(k)}
                  data-testid={`preset-${k}`}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition ${
                    preset === k ? "text-white border-transparent" : "bg-background border-border text-foreground hover:bg-muted"
                  }`}
                  style={preset === k ? { backgroundColor: BRAND } : {}}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">From</label>
            <input
              type="date"
              value={from}
              onChange={e => { setFrom(e.target.value); setPreset("custom"); }}
              data-testid="input-from"
              className="px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">To</label>
            <input
              type="date"
              value={to}
              onChange={e => { setTo(e.target.value); setPreset("custom"); }}
              data-testid="input-to"
              className="px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm"
            />
          </div>
        </div>

        {/* Super-admin / team-lead filters */}
        {(canTeam || canAll) && (
          <div className="flex flex-wrap gap-3 mt-3 pt-3 border-t border-border">
            {canTeam && (
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">User</label>
                <select
                  value={userFilter}
                  onChange={e => setUserFilter(e.target.value)}
                  data-testid="select-user-filter"
                  className="px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm min-w-[200px]"
                >
                  <option value="all">All users</option>
                  {users
                    .filter(u => teamFilter === "all" || (u.team_id != null && String(u.team_id) === teamFilter))
                    .map(u => (
                      <option key={u.id} value={u.id}>
                        {u.name}{u.team_name ? ` · ${u.team_name}` : ""}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {canAll && teamOpts.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Team</label>
                <select
                  value={teamFilter}
                  onChange={e => { setTeamFilter(e.target.value); setUserFilter("all"); }}
                  data-testid="select-team-filter"
                  className="px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm min-w-[180px]"
                >
                  <option value="all">All teams</option>
                  {teamOpts.map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
                </select>
              </div>
            )}
            {(userFilter !== "all" || teamFilter !== "all") && (
              <button
                onClick={() => { setUserFilter("all"); setTeamFilter("all"); }}
                data-testid="button-clear-filters"
                className="self-end px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-400 text-sm" data-testid="text-error">
          {error}
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        <SummaryCard label="Revenue" value={fmtMoney(totals.revenue)} testId="card-revenue" />
        <SummaryCard label="Margin" value={fmtMoney(totals.margin)} testId="card-margin" />
        <SummaryCard label="Commission" value={fmtMoney(totals.commission)} accent testId="card-commission" />
        <SummaryCard label="Won Deals" value={String(totals.leads)} testId="card-leads" />
        <SummaryCard label="Avg / Deal" value={fmtMoney(avgPerLead)} testId="card-avg" />
      </div>

      {loading && (
        <div className="text-center py-12">
          <div className="inline-block w-6 h-6 border-2 border-[#FF6633] border-t-transparent rounded-full animate-spin" />
          <div className="text-sm text-muted-foreground mt-2">Loading commissions…</div>
        </div>
      )}

      {!loading && data && (
        <div className="space-y-6">
          {/* By Rep */}
          {showRepBreakdown && data.byUser.length > 0 && (
            <Section title="By Rep">
              <table className="w-full text-sm" data-testid="table-by-user">
                <thead>
                  <tr className="text-left text-xs font-semibold text-muted-foreground border-b border-border">
                    <th className="px-4 py-2">Rep</th>
                    <th className="px-4 py-2">Team</th>
                    <th className="px-4 py-2 text-right">Deals</th>
                    <th className="px-4 py-2 text-right">Revenue</th>
                    <th className="px-4 py-2 text-right">Margin</th>
                    <th className="px-4 py-2 text-right">Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byUser.map(u => (
                    <tr key={u.user_id || "u"} className="border-b border-border/50 hover:bg-muted/40" data-testid={`row-user-${u.user_id || "unassigned"}`}>
                      <td className="px-4 py-2 font-semibold text-foreground">{u.user_name}</td>
                      <td className="px-4 py-2 text-muted-foreground">{u.team_name || "—"}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{u.leads}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(u.revenue)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(u.margin)}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-bold" style={{ color: BRAND }}>{fmtMoney(u.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {/* By Month */}
          {data.byMonth.length > 0 && (
            <Section title="By Month">
              <div className="px-4 py-3">
                <MonthlyBars rows={data.byMonth} />
              </div>
              <table className="w-full text-sm" data-testid="table-by-month">
                <thead>
                  <tr className="text-left text-xs font-semibold text-muted-foreground border-b border-border">
                    <th className="px-4 py-2">Month</th>
                    <th className="px-4 py-2 text-right">Deals</th>
                    <th className="px-4 py-2 text-right">Revenue</th>
                    <th className="px-4 py-2 text-right">Margin</th>
                    <th className="px-4 py-2 text-right">Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byMonth.map(m => (
                    <tr key={m.month} className="border-b border-border/50 hover:bg-muted/40" data-testid={`row-month-${m.month}`}>
                      <td className="px-4 py-2 font-mono text-foreground">{m.month}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{m.leads}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(m.revenue)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(m.margin)}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-bold" style={{ color: BRAND }}>{fmtMoney(m.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {/* Detail Leads */}
          <Section title={`Won Deals (${data.leads.length})`}>
            {data.leads.length === 0 ? (
              <div className="px-4 py-12 text-center text-sm text-muted-foreground" data-testid="text-no-leads">
                No won deals in this date range.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="table-leads">
                  <thead>
                    <tr className="text-left text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Customer</th>
                      <th className="px-4 py-2">Route</th>
                      <th className="px-4 py-2">Rep</th>
                      <th className="px-4 py-2 text-right">Revenue</th>
                      <th className="px-4 py-2 text-right">Carrier</th>
                      <th className="px-4 py-2 text-right">Margin</th>
                      <th className="px-4 py-2 text-center">Rate</th>
                      <th className="px-4 py-2 text-right">Commission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leads.map(l => (
                      <tr key={l.id} className="border-b border-border/50 hover:bg-muted/40" data-testid={`row-lead-${l.id}`}>
                        <td className="px-4 py-2 whitespace-nowrap text-muted-foreground tabular-nums">
                          {l.earned_at ? format(parseISO(l.earned_at), "MMM d, yyyy") : "—"}
                        </td>
                        <td className="px-4 py-2 font-semibold">
                          <Link href={`/broker/leads/${l.id}`} className="text-foreground hover:text-[#FF6633]" data-testid={`link-lead-${l.id}`}>
                            {l.customer_name || "—"}
                          </Link>
                          {l.quote_id && <div className="text-xs font-mono text-muted-foreground">{l.quote_id}</div>}
                        </td>
                        <td className="px-4 py-2 text-xs text-muted-foreground whitespace-nowrap">
                          {l.pickup_city ? `${l.pickup_city}, ${l.pickup_state || ""}` : "—"}
                          {" → "}
                          {l.dropoff_city ? `${l.dropoff_city}, ${l.dropoff_state || ""}` : "—"}
                        </td>
                        <td className="px-4 py-2">{l.assignee_name || "Unassigned"}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(l.total_price)}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{fmtMoney(l.carrier_cost)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(l.margin)}</td>
                        <td className="px-4 py-2 text-center">
                          <span
                            title={`Source: ${l.rate_source}`}
                            className="inline-block px-2 py-0.5 rounded text-xs font-mono"
                            style={{
                              backgroundColor: l.rate_source === "user" ? `${BRAND}22` : l.rate_source === "team" ? "rgba(99,102,241,0.15)" : "transparent",
                              color: l.rate_source === "user" ? BRAND : l.rate_source === "team" ? "rgb(99,102,241)" : "var(--muted-foreground)",
                            }}
                          >
                            {l.rate_label}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums font-bold" style={{ color: BRAND }}>{fmtMoney(l.commission)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, accent, testId }: { label: string; value: string; accent?: boolean; testId?: string }) {
  return (
    <div
      className={`rounded-xl border p-4 ${accent ? "border-[#FF6633]/40 bg-[#FF6633]/5" : "border-border bg-card"}`}
      data-testid={testId}
    >
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${accent ? "text-[#FF6633]" : "text-foreground"}`}>{value}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-border">
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
      </div>
      {children}
    </div>
  );
}

function MonthlyBars({ rows }: { rows: ByMonthRow[] }) {
  const max = Math.max(...rows.map(r => r.commission), 1);
  return (
    <div className="flex items-end gap-2 h-24" data-testid="chart-monthly-bars">
      {rows.map(r => {
        const h = Math.max(2, (r.commission / max) * 90);
        return (
          <div key={r.month} className="flex-1 flex flex-col items-center gap-1 min-w-[28px]">
            <div className="text-[10px] font-mono text-muted-foreground tabular-nums">
              {r.commission > 0 ? fmtMoneyShort(r.commission) : ""}
            </div>
            <div
              className="w-full rounded-t"
              style={{ height: `${h}px`, backgroundColor: BRAND, opacity: 0.85 }}
              title={`${r.month}: ${fmtMoney(r.commission)}`}
            />
            <div className="text-[10px] font-mono text-muted-foreground">{r.month.slice(5)}</div>
          </div>
        );
      })}
    </div>
  );
}

export default function BrokerCommissions() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell>
          <CommissionsPage />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
