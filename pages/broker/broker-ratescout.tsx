import { useState, useEffect, useCallback } from "react";
import { Link } from "wouter";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

// ── Types ───────────────────────────────────────────────────────────────────
interface RsPost {
  lp_id: number;
  total_amount?: string;
  payment_terms?: string;
  payment_method?: string;
  lp_notes?: string;
  posted_at: string;
  lp_pickup_date?: string;
  lp_dropoff_date?: string;
  lp_status: string;
  days_posted?: number;
  lead_id: number;
  quote_id: string;
  customer_name?: string;
  customer_phone?: string;
  pickup_city?: string; pickup_state?: string; pickup_zip?: string;
  dropoff_city?: string; dropoff_state?: string; dropoff_zip?: string;
  ship_date?: string;
  kanban_status?: string;
  lead_total_price?: string;
  vehicle_count?: number;
  fv_year?: string; fv_make?: string; fv_model?: string; fv_type?: string; fv_operable?: boolean;
  bid_count?: number;
  pending_bid_count?: number;
  bid_lo?: string;
  bid_hi?: string;
  bid_avg?: string;
}

interface RsBid {
  id: number; load_post_id: number; company_id: number; status: string;
  proposed_amount: string; original_amount: string;
  proposed_payment_terms: string; original_payment_terms: string;
  notes?: string; created_at: string; bid_type?: string;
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

// ── Bid panel (expanded inline under a row) ─────────────────────────────────
function BidPanel({ post, onAfterAction }: { post: RsPost; onAfterAction: () => void }) {
  const [bids, setBids] = useState<RsBid[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch(`/api/hv/loadboard/${post.lp_id}/bids`, { credentials: "include" });
    if (r.ok) setBids(await r.json());
    setLoading(false);
  }, [post.lp_id]);

  useEffect(() => { load(); }, [load]);

  const decide = async (bidId: number, status: "accepted" | "rejected") => {
    setActing(bidId);
    await fetch(`/api/hv/loadboard/bids/${bidId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await load();
    onAfterAction();
    setActing(null);
  };

  const askPrice = parseFloat(post.total_amount || "0");

  return (
    <div className="bg-muted/20 border-t border-border px-4 sm:px-6 py-5">
      {loading ? (
        <div className="flex justify-center py-6">
          <div className="w-5 h-5 border-2 border-border border-t-foreground rounded-full animate-spin" />
        </div>
      ) : bids.length === 0 ? (
        <div className="text-center py-6 text-sm text-muted-foreground">
          No bids yet. RateScout posts typically gather 3–10 carrier responses within 24 hours.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">
            Carrier Responses ({bids.length})
          </div>
          {bids.map(b => {
            const amt = parseFloat(b.proposed_amount || "0");
            const delta = askPrice > 0 ? Math.round(((amt - askPrice) / askPrice) * 100) : 0;
            const termLabel = PAYMENT_TERMS.find(t => t.key === b.proposed_payment_terms)?.label;
            return (
              <div key={b.id} data-testid={`row-rs-bid-${b.id}`}
                className="bg-card border border-border rounded-lg p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-foreground truncate">{b.carrier_name || "Unknown carrier"}</span>
                      {b.mc_number && <span className="text-[10px] font-semibold text-muted-foreground">MC {b.mc_number}</span>}
                      {b.bid_type === "counter" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 border border-blue-500/25">COUNTER</span>}
                      {b.status === "accepted" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/25">ACCEPTED</span>}
                      {b.status === "rejected" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 border border-red-500/25">REJECTED</span>}
                    </div>
                    {termLabel && <div className="mt-0.5 text-[11px] text-muted-foreground">{termLabel}</div>}
                    {b.notes && <div className="mt-1 text-[11px] text-muted-foreground italic">"{b.notes}"</div>}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="text-base font-bold text-foreground tabular-nums">${amt.toLocaleString()}</div>
                    {askPrice > 0 && (
                      <div className={`text-[10px] font-bold ${delta > 0 ? "text-red-500" : delta < 0 ? "text-emerald-500" : "text-muted-foreground"}`}>
                        {delta > 0 ? "+" : ""}{delta}% vs ask
                      </div>
                    )}
                  </div>
                </div>
                {b.status === "pending" && (
                  <div className="mt-2 flex items-center gap-2">
                    <button data-testid={`button-rs-accept-${b.id}`} onClick={() => decide(b.id, "accepted")} disabled={acting === b.id}
                      className="px-3 py-1 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] font-bold rounded-lg transition-colors">
                      Accept
                    </button>
                    <button data-testid={`button-rs-reject-${b.id}`} onClick={() => decide(b.id, "rejected")} disabled={acting === b.id}
                      className="px-3 py-1 bg-muted hover:bg-muted/70 border border-border disabled:opacity-50 text-foreground text-[11px] font-bold rounded-lg transition-colors">
                      Reject
                    </button>
                    <span className="text-[10px] text-muted-foreground ml-auto">{format(parseISO(b.created_at), "MMM d, h:mm a")}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Single RateScout row ────────────────────────────────────────────────────
function ScoutRow({ post, expanded, onToggle, onAfterAction }: {
  post: RsPost; expanded: boolean; onToggle: () => void; onAfterAction: () => void;
}) {
  const vehicleDesc = () => {
    const parts = [post.fv_year, post.fv_make, post.fv_model, post.fv_type].filter(Boolean);
    if (!parts.length) return `${post.vehicle_count ?? 1} Vehicle${(post.vehicle_count ?? 1) > 1 ? "s" : ""}`;
    const base = parts.join(" ");
    return (post.vehicle_count ?? 1) > 1 ? `${base} +${(post.vehicle_count ?? 1) - 1} more` : base;
  };

  const askPrice = parseFloat(post.total_amount || "0");
  const lo = post.bid_lo ? parseFloat(post.bid_lo) : null;
  const hi = post.bid_hi ? parseFloat(post.bid_hi) : null;
  const avg = post.bid_avg ? parseFloat(post.bid_avg) : null;
  const pendingCount = post.pending_bid_count ?? 0;

  const originLine = [post.pickup_city, post.pickup_state].filter(Boolean).join(", ");
  const destLine = [post.dropoff_city, post.dropoff_state].filter(Boolean).join(", ");

  return (
    <div data-testid={`row-ratescout-${post.lp_id}`} className="border-b border-border/70 last:border-b-0">
      <div onClick={onToggle}
        className={`group flex items-stretch gap-0 cursor-pointer transition-colors
          ${expanded ? "bg-orange-500/5 border-l-2 border-l-orange-500/60" : "hover:bg-muted/25"}`}>

        {/* Route */}
        <div className="flex-none w-64 px-6 py-5 border-r border-border/60">
          <div className="space-y-1">
            <div className="flex items-start gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-400 flex-shrink-0 mt-1" />
              <div>
                <div className="text-sm font-semibold text-foreground leading-tight">{originLine || "—"}</div>
                {post.pickup_zip && <div className="text-xs text-muted-foreground mt-0.5">{post.pickup_zip}</div>}
              </div>
            </div>
            <div className="ml-[4px] pl-4 border-l border-dashed border-border h-4" />
            <div className="flex items-start gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 flex-shrink-0 mt-1" />
              <div>
                <div className="text-sm font-semibold text-foreground leading-tight">{destLine || "—"}</div>
                {post.dropoff_zip && <div className="text-xs text-muted-foreground mt-0.5">{post.dropoff_zip}</div>}
              </div>
            </div>
          </div>
        </div>

        {/* Vehicle */}
        <div className="flex-none w-52 px-6 py-5 border-r border-border/60 flex flex-col justify-center">
          <div className="text-sm font-medium text-foreground leading-snug">{vehicleDesc()}</div>
          {post.fv_operable === false && (
            <span className="mt-1.5 text-xs font-bold text-amber-500 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded w-fit">
              INOPERABLE
            </span>
          )}
        </div>

        {/* Lead ID + customer */}
        <div className="flex-none w-48 px-6 py-5 border-r border-border/60 flex flex-col justify-center">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Lead</div>
          <Link href={`/broker/leads/${post.lead_id}`} onClick={(e) => e.stopPropagation()}
            data-testid={`link-rs-lead-${post.lead_id}`}
            className="font-mono text-sm font-bold text-orange-500 hover:underline truncate">
            {post.quote_id}
          </Link>
          {post.customer_name && (
            <div className="text-xs text-muted-foreground mt-1.5 truncate">{post.customer_name}</div>
          )}
        </div>

        {/* Ask + timing */}
        <div className="flex-1 px-6 py-5 flex flex-col justify-center gap-2 border-r border-border/60">
          <div className="flex items-baseline gap-2">
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Asking</div>
            <div className="text-lg font-bold text-foreground tabular-nums">{fmtMoney(post.total_amount) || "—"}</div>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
            {post.posted_at && (
              <span className="flex items-center gap-1.5">
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                Posted {fmtAgo(post.posted_at)}
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 9v7.5" /></svg>
              {post.lp_pickup_date ? `Available ${fmtDate(post.lp_pickup_date)}` : "Available ASAP"}
            </span>
          </div>
          {post.lp_notes && (
            <div className="text-xs text-muted-foreground truncate max-w-md">{post.lp_notes}</div>
          )}
        </div>

        {/* Market intel */}
        <div className="flex-none w-44 px-5 py-5 flex flex-col items-end justify-center gap-1">
          {(post.bid_count ?? 0) > 0 ? (
            <>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold text-foreground tabular-nums">{post.bid_count}</span>
                <span className="text-xs text-muted-foreground">bid{(post.bid_count ?? 0) !== 1 ? "s" : ""}</span>
              </div>
              {avg !== null && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  avg ${Math.round(avg).toLocaleString()}
                </div>
              )}
              {lo !== null && hi !== null && lo !== hi && (
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  ${Math.round(lo).toLocaleString()}–${Math.round(hi).toLocaleString()}
                </div>
              )}
              {pendingCount > 0 && askPrice > 0 && lo !== null && (
                <div className={`mt-0.5 text-[10px] font-bold ${lo > askPrice ? "text-red-500" : "text-emerald-500"}`}>
                  {lo > askPrice ? `+${Math.round(((lo - askPrice) / askPrice) * 100)}% over ask` : `Match at ask`}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="text-sm font-semibold text-muted-foreground">Listening…</div>
              <div className="text-xs text-muted-foreground">No bids yet</div>
            </>
          )}
          <div className={`mt-1 text-xs font-semibold transition-opacity ${expanded ? "text-orange-500 opacity-100" : "text-muted-foreground opacity-0 group-hover:opacity-100"}`}>
            {expanded ? "Hide bids ▲" : "View bids ▼"}
          </div>
        </div>
      </div>

      {/* Inline bid panel */}
      {expanded && <BidPanel post={post} onAfterAction={onAfterAction} />}
    </div>
  );
}

// ── Page content ────────────────────────────────────────────────────────────
function RateScoutContent() {
  const [posts, setPosts] = useState<RsPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/hv/ratescout", { credentials: "include" });
    if (r.ok) setPosts(await r.json());
    setLoading(false);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const totalBids = posts.reduce((s, p) => s + (p.bid_count ?? 0), 0);
  const totalPending = posts.reduce((s, p) => s + (p.pending_bid_count ?? 0), 0);

  return (
    <div className="space-y-5 min-h-0">

      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="max-w-2xl">
          <h1 className="text-xl sm:text-2xl font-bold text-foreground" data-testid="text-page-title">RateScout</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Anonymous market intel for leads you haven't quoted yet. See what carriers will actually
            run a lane for <span className="font-semibold text-foreground">before</span> you commit to a price.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <Link href="/broker/loadboard"
            data-testid="link-to-loadboard"
            className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-muted-foreground border border-border hover:border-foreground hover:text-foreground rounded-lg transition-colors">
            Load Board →
          </Link>
        </div>
      </div>

      {/* Explainer card */}
      <div className="bg-orange-500/5 border border-orange-500/20 rounded-xl p-4 flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-orange-500/15 flex items-center justify-center flex-shrink-0">
          <svg className="w-5 h-5 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
          </svg>
        </div>
        <div className="text-xs text-muted-foreground leading-relaxed">
          <span className="block text-sm font-semibold text-foreground mb-1">RateScout vs Load Board</span>
          <span className="font-semibold text-foreground">RateScout</span> posts a lane <em>anonymously</em> to gauge carrier interest <em>before</em> you quote the customer.
          {" "}<span className="font-semibold text-foreground">Load Board</span> posts a confirmed order openly under your company so carriers can book it now.
          To start a RateScout, open any lead and use the RateScout section.
        </div>
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-card border border-border rounded-lg p-4">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Active Scouts</div>
          <div className="mt-1 text-2xl font-bold text-foreground tabular-nums" data-testid="stat-active-scouts">{posts.length}</div>
        </div>
        <div className="bg-card border border-border rounded-lg p-4">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Bids</div>
          <div className="mt-1 text-2xl font-bold text-foreground tabular-nums" data-testid="stat-total-bids">{totalBids}</div>
        </div>
        <div className="bg-card border border-border rounded-lg p-4">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Awaiting Decision</div>
          <div className="mt-1 text-2xl font-bold text-foreground tabular-nums" data-testid="stat-pending-bids">{totalPending}</div>
        </div>
        <div className="bg-card border border-border rounded-lg p-4">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Avg Bids / Scout</div>
          <div className="mt-1 text-2xl font-bold text-foreground tabular-nums" data-testid="stat-avg-bids">
            {posts.length ? (totalBids / posts.length).toFixed(1) : "0"}
          </div>
        </div>
      </div>

      {/* List */}
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-foreground">Active Scouts</h2>
            <span className="text-xs font-bold text-muted-foreground bg-muted px-2.5 py-0.5 rounded-full">{posts.length}</span>
          </div>
          <span className="text-xs font-bold text-emerald-500 uppercase tracking-wider">Listening</span>
        </div>

        {loading ? (
          <div className="flex justify-center py-14">
            <div className="w-6 h-6 border-2 border-border border-t-foreground rounded-full animate-spin" />
          </div>
        ) : posts.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-12 h-12 mx-auto rounded-full bg-muted flex items-center justify-center mb-3">
              <svg className="w-6 h-6 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
              </svg>
            </div>
            <p className="text-sm font-semibold text-foreground">No active scouts</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
              Open a lead and post it to RateScout to see what carriers will run it for. Anonymous and free.
            </p>
            <Link href="/broker/leads"
              data-testid="link-go-to-leads"
              className="inline-flex items-center gap-2 mt-4 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold rounded-lg transition-colors">
              Go to Leads
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[1100px]">
              <div className="flex items-center border-b border-border bg-background/30">
                <div className="flex-none w-64 px-6 py-2.5 text-xs font-bold text-muted-foreground uppercase tracking-wider">Route</div>
                <div className="flex-none w-52 px-6 py-2.5 text-xs font-bold text-muted-foreground uppercase tracking-wider border-l border-border/60">Vehicle</div>
                <div className="flex-none w-48 px-6 py-2.5 text-xs font-bold text-muted-foreground uppercase tracking-wider border-l border-border/60">Lead</div>
                <div className="flex-1 px-6 py-2.5 text-xs font-bold text-muted-foreground uppercase tracking-wider border-l border-border/60">Asking & Timing</div>
                <div className="flex-none w-44 px-5 py-2.5 text-xs font-bold text-muted-foreground uppercase tracking-wider border-l border-border/60 text-right">Market</div>
              </div>
              {posts.map(p => (
                <ScoutRow key={p.lp_id}
                  post={p}
                  expanded={expandedId === p.lp_id}
                  onToggle={() => setExpandedId(prev => prev === p.lp_id ? null : p.lp_id)}
                  onAfterAction={refresh} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function BrokerRateScout() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="RateScout">
          <RateScoutContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
