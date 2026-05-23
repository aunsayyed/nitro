import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

// ── Types ────────────────────────────────────────────────────────────────────
interface Lead {
  id: number; quote_id: string; name?: string; phone?: string; email?: string;
  pickup_city?: string; pickup_state?: string; dropoff_city?: string; dropoff_state?: string;
  ship_date?: string; kanban_status: string; assignee_name?: string;
  last_activity_at?: string; last_called_at?: string; call_count?: number;
  source?: string; lead_source_id?: number; total_price?: string;
}

interface LeadSource { id: number; name: string; }

type CallState = "idle" | "calling" | "in_call" | "disposing";
type DialerMode = "momentum" | "strategic";

const KANBAN = [
  { key: "new_leads",   label: "New Leads",   bg: "bg-blue-500/15 text-blue-400 border-blue-500/30" },
  { key: "no_answer",   label: "No Answer",   bg: "bg-muted/50 text-muted-foreground border-border" },
  { key: "quoted",      label: "Quoted",      bg: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30" },
  { key: "in_progress", label: "In Progress", bg: "bg-orange-500/15 text-orange-400 border-orange-500/30" },
  { key: "booked",      label: "Booked",      bg: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
];

const OUTCOMES = [
  { key: "no_answer",       label: "No Answer",              emoji: "📵", kanban: "no_answer" },
  { key: "voicemail",       label: "Left Voicemail",         emoji: "📬", kanban: "no_answer" },
  { key: "spoke_interested",label: "Spoke — Interested",     emoji: "🤝", kanban: "in_progress" },
  { key: "spoke_not_int",   label: "Spoke — Not Interested", emoji: "❌", kanban: null },
  { key: "quote_given",     label: "Quote Provided",         emoji: "💰", kanban: "quoted" },
  { key: "booked",          label: "Booked",                 emoji: "✅", kanban: "booked" },
  { key: "callback",        label: "Callback Scheduled",     emoji: "📅", kanban: "in_progress" },
  { key: "other",           label: "Other",                  emoji: "💬", kanban: null },
];

const STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","AB","BC","MB","NB","NL","NS","ON","PE","QC","SK"];

function kbadge(status: string) {
  return KANBAN.find(k => k.key === status)?.bg || "bg-muted text-muted-foreground border-border";
}
function klabel(status: string) {
  return KANBAN.find(k => k.key === status)?.label || status;
}
function fmtPhone(p?: string) {
  if (!p) return "";
  const d = p.replace(/\D/g, "");
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  if (d.length === 11) return `+${d[0]} (${d.slice(1,4)}) ${d.slice(4,7)}-${d.slice(7)}`;
  return p;
}
function timeSince(s?: string | null) {
  if (!s) return null;
  try { return formatDistanceToNow(parseISO(s), { addSuffix: true }); } catch { return null; }
}

// ── Phone Keypad ─────────────────────────────────────────────────────────────
function PhoneKeypad({ onKey, disabled }: { onKey: (k: string) => void; disabled?: boolean }) {
  const keys = ["1","2","3","4","5","6","7","8","9","*","0","#"];
  const sub: Record<string, string> = { "1":"", "2":"ABC", "3":"DEF", "4":"GHI", "5":"JKL", "6":"MNO", "7":"PQRS", "8":"TUV", "9":"WXYZ", "*":"", "0":"+", "#":"" };
  return (
    <div className="grid grid-cols-3 gap-3">
      {keys.map(k => (
        <button
          key={k}
          onClick={() => onKey(k)}
          disabled={disabled}
          data-testid={`button-keypad-${k === "*" ? "star" : k === "#" ? "hash" : k}`}
          className="group relative flex flex-col items-center justify-center h-16 rounded-2xl bg-background border border-border shadow-sm hover:shadow-md hover:border-primary/40 hover:-translate-y-0.5 active:translate-y-0 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-sm select-none"
        >
          <span className="text-2xl font-semibold text-foreground leading-none">{k}</span>
          {sub[k] && <span className="text-[9px] text-muted-foreground mt-1 tracking-[0.15em] font-semibold">{sub[k]}</span>}
        </button>
      ))}
    </div>
  );
}

// ── Dialer Sub-Tab Strip ─────────────────────────────────────────────────────
type DialerTab = "dialer" | "recent" | "contacts";
function DialerTabs({ active, onChange }: { active: DialerTab; onChange: (t: DialerTab) => void }) {
  const tabs: { key: DialerTab; label: string; icon: ReactNode }[] = [
    { key: "dialer",   label: "Dialer",   icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" /></svg> },
    { key: "recent",   label: "Recent",   icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg> },
    { key: "contacts", label: "Contacts", icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg> },
  ];
  return (
    <div className="flex border-b border-border">
      {tabs.map(t => {
        const isActive = active === t.key;
        return (
          <button
            key={t.key}
            onClick={() => onChange(t.key)}
            data-testid={`tab-dialer-${t.key}`}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-semibold transition-colors relative
              ${isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t.icon}
            {t.label}
            {isActive && <span className="absolute bottom-0 left-2 right-2 h-0.5 bg-primary rounded-full" />}
          </button>
        );
      })}
    </div>
  );
}

// ── Dialer Panel (left) ───────────────────────────────────────────────────────
interface DialerPanelProps {
  lead: Lead | null;
  queue: Lead[];
  callState: CallState;
  onCallStart: () => void;
  onCallEnd: () => void;
  onDispose: (outcome: string, notes: string, callbackAt: string, kanbanUpdate: string | null) => void;
  onSkip: () => void;
  onSelectLead: (idx: number) => void;
}

const CALLER_IDS = [
  { value: "+19385290845", label: "+1 (938) 529-0845" },
  { value: "+18888880001", label: "+1 (888) 888-0001 — Main" },
];

function DialerPanel({ lead, queue, callState, onCallStart, onCallEnd, onDispose, onSkip, onSelectLead }: DialerPanelProps) {
  const [display, setDisplay] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [outcome, setOutcome] = useState("");
  const [dispNotes, setDispNotes] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [tab, setTab] = useState<DialerTab>("dialer");
  const [callerId, setCallerId] = useState(CALLER_IDS[0].value);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (lead?.phone) setDisplay(fmtPhone(lead.phone));
    else setDisplay("");
    setOutcome(""); setDispNotes(""); setCallbackAt(""); setElapsed(0);
  }, [lead?.id]);

  useEffect(() => {
    if (callState === "in_call") {
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed(e => e + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [callState]);

  const fmtElapsed = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const handleDispose = () => {
    if (!outcome) return;
    const info = OUTCOMES.find(o => o.key === outcome);
    onDispose(outcome, dispNotes, callbackAt, info?.kanban || null);
  };

  const addKey = (k: string) => {
    if (callState === "idle" || callState === "in_call") setDisplay(d => d + k);
  };
  const delKey = () => setDisplay(d => d.slice(0, -1));
  const clearDisplay = () => setDisplay("");

  // Recent: queue sorted by last_activity_at desc
  const recentLeads = [...queue]
    .filter(l => l.last_activity_at || l.last_called_at)
    .sort((a, b) => {
      const at = a.last_activity_at || a.last_called_at || "";
      const bt = b.last_activity_at || b.last_called_at || "";
      return bt.localeCompare(at);
    })
    .slice(0, 25);

  // Contacts: queue sorted alphabetically
  const contactLeads = [...queue].sort((a, b) =>
    (a.name || "Unnamed").localeCompare(b.name || "Unnamed")
  );

  const statusText =
    callState === "idle" ? "Ready" :
    callState === "calling" ? "Connecting…" :
    callState === "in_call" ? `In Call — ${fmtElapsed(elapsed)}` : "Call ended";

  return (
    <div className="w-[420px] flex-shrink-0 flex flex-col gap-4">
      {/* ── Phone Dialer Card ─────────────────────────────────────────── */}
      <div className="bg-card border border-border rounded-3xl shadow-lg overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between px-5 pt-5 pb-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
              <svg className="w-4 h-4 text-primary" fill="currentColor" viewBox="0 0 24 24"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z" /></svg>
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground leading-tight" data-testid="text-dialer-title">Phone Dialer</h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">Make calls instantly</p>
            </div>
          </div>
          <button
            data-testid="button-dialer-settings"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
            title="Dialer settings"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a6.759 6.759 0 010 .255c-.008.378.137.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
          </button>
        </div>

        {/* Tabs */}
        <DialerTabs active={tab} onChange={setTab} />

        {/* Body */}
        <div className="px-5 py-4">
          {tab === "dialer" && (
            <>
              {/* Calling From dropdown */}
              <div className="mb-4">
                <label className="block text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Calling From</label>
                <div className="relative">
                  <select
                    value={callerId}
                    onChange={(e) => setCallerId(e.target.value)}
                    data-testid="select-caller-id"
                    className="w-full appearance-none px-4 py-2.5 bg-background border border-border rounded-xl text-sm font-semibold text-foreground focus:outline-none focus:border-primary cursor-pointer pr-9"
                  >
                    {CALLER_IDS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                  <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>
                </div>
              </div>

              {/* Active lead callout */}
              {lead && (
                <div className="mb-4 p-3 bg-primary/5 border border-primary/20 rounded-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-foreground truncate" data-testid="text-active-lead-name">{lead.name || "Unknown"}</span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border uppercase ${kbadge(lead.kanban_status)}`}>{klabel(lead.kanban_status)}</span>
                      </div>
                      {(lead.pickup_city || lead.dropoff_city) && (
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                          {lead.pickup_city}{lead.pickup_state && `, ${lead.pickup_state}`} → {lead.dropoff_city}{lead.dropoff_state && `, ${lead.dropoff_state}`}
                        </div>
                      )}
                      {lead.call_count !== undefined && lead.call_count > 0 && (
                        <div className="text-[10px] text-muted-foreground mt-0.5">{lead.call_count} previous call{lead.call_count !== 1 ? "s" : ""}</div>
                      )}
                    </div>
                    {callState === "idle" && (
                      <button
                        onClick={onSkip}
                        data-testid="button-skip-lead"
                        className="flex-shrink-0 text-[10px] font-bold uppercase text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted/60 transition-colors"
                      >
                        Skip
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Number display */}
              <div className="relative mb-5 min-h-[40px] flex items-center justify-center">
                <div
                  data-testid="text-dial-display"
                  className={`text-3xl font-light tracking-wider truncate max-w-full px-8
                    ${callState === "calling" ? "text-emerald-500 animate-pulse" :
                      callState === "in_call" ? "text-primary" :
                      "text-foreground"}`}
                >
                  {display || (callState === "calling" ? "Connecting…" : callState === "in_call" ? fmtElapsed(elapsed) : <span className="text-muted-foreground/40 text-base">Enter a number</span>)}
                </div>
                {display && callState === "idle" && (
                  <button
                    onClick={clearDisplay}
                    data-testid="button-clear-display"
                    className="absolute right-0 w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                    title="Clear"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                )}
              </div>

              {/* Keypad */}
              <PhoneKeypad onKey={addKey} disabled={callState !== "idle" && callState !== "in_call"} />

              {/* Backspace (only when typing in idle) */}
              {display && callState === "idle" && (
                <div className="flex justify-end mt-2">
                  <button
                    onClick={delKey}
                    data-testid="button-backspace"
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9.75 14.25 12m0 0 2.25 2.25M14.25 12l2.25-2.25M14.25 12 12 14.25m-2.58 4.92-6.374-6.375a1.125 1.125 0 010-1.59L9.42 4.83c.21-.211.497-.33.795-.33H19.5a2.25 2.25 0 012.25 2.25v10.5a2.25 2.25 0 01-2.25 2.25h-9.284c-.298 0-.585-.119-.795-.33z" /></svg>
                    Backspace
                  </button>
                </div>
              )}

              {/* Big Call/End button */}
              <div className="mt-5">
                {callState === "idle" && (
                  <button
                    onClick={onCallStart}
                    disabled={!lead?.phone}
                    data-testid="button-call-now"
                    title={!lead?.phone ? "Select a lead from the queue to call" : undefined}
                    className="w-full flex items-center justify-center gap-2.5 py-4 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-500/40 disabled:cursor-not-allowed text-white font-bold text-base rounded-full shadow-lg shadow-emerald-500/30 hover:shadow-emerald-500/40 transition-all active:scale-[0.98]"
                  >
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z" /></svg>
                    Call Now
                  </button>
                )}
                {(callState === "calling" || callState === "in_call") && (
                  <button
                    onClick={onCallEnd}
                    data-testid="button-end-call"
                    className={`w-full flex items-center justify-center gap-2.5 py-4 bg-red-500 hover:bg-red-600 text-white font-bold text-base rounded-full shadow-lg shadow-red-500/30 hover:shadow-red-500/40 transition-all active:scale-[0.98] ${callState === "calling" ? "animate-pulse" : ""}`}
                  >
                    <svg className="w-5 h-5 rotate-[135deg]" fill="currentColor" viewBox="0 0 24 24"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z" /></svg>
                    {callState === "calling" ? "Calling…" : `End Call · ${fmtElapsed(elapsed)}`}
                  </button>
                )}
              </div>

              {/* Status footer */}
              <div className="mt-3 flex items-center justify-center gap-2">
                <div className={`w-2 h-2 rounded-full ${callState === "in_call" ? "bg-emerald-500 animate-pulse" : callState === "calling" ? "bg-yellow-400 animate-pulse" : "bg-muted-foreground/30"}`} />
                <span className="text-[11px] text-muted-foreground" data-testid="text-call-status">{statusText}</span>
              </div>
            </>
          )}

          {tab === "recent" && (
            <div className="-mx-5 -my-4">
              {recentLeads.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <svg className="w-10 h-10 mx-auto text-muted-foreground/40 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                  <p className="text-sm text-muted-foreground">No recent activity</p>
                  <p className="text-xs text-muted-foreground mt-1">Build a queue to see recent calls</p>
                </div>
              ) : (
                <div className="max-h-[440px] overflow-y-auto divide-y divide-border">
                  {recentLeads.map((l, i) => {
                    const queueIdx = queue.findIndex(q => q.id === l.id);
                    return (
                      <div key={l.id || i} className="px-5 py-3 hover:bg-muted/30 transition-colors" data-testid={`row-recent-${l.id}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-foreground truncate">{l.name || "Unnamed"}</div>
                            <div className="text-[11px] text-primary font-mono">{fmtPhone(l.phone) || "—"}</div>
                            {(l.last_activity_at || l.last_called_at) && (
                              <div className="text-[10px] text-muted-foreground mt-0.5">{timeSince(l.last_activity_at || l.last_called_at)}</div>
                            )}
                          </div>
                          {l.phone && callState === "idle" && (
                            <button
                              onClick={() => {
                                if (queueIdx >= 0) onSelectLead(queueIdx);
                                setDisplay(fmtPhone(l.phone));
                                setTab("dialer");
                              }}
                              data-testid={`button-recent-call-${l.id}`}
                              className="w-8 h-8 rounded-full bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-500 flex items-center justify-center transition-colors"
                              title="Dial"
                            >
                              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z" /></svg>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "contacts" && (
            <div className="-mx-5 -my-4">
              {contactLeads.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <svg className="w-10 h-10 mx-auto text-muted-foreground/40 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>
                  <p className="text-sm text-muted-foreground">No contacts in queue</p>
                  <p className="text-xs text-muted-foreground mt-1">Build a queue to see your contacts here</p>
                </div>
              ) : (
                <div className="max-h-[440px] overflow-y-auto divide-y divide-border">
                  {contactLeads.map((l, i) => {
                    const queueIdx = queue.findIndex(q => q.id === l.id);
                    return (
                      <div key={l.id || i} className="px-5 py-3 hover:bg-muted/30 transition-colors" data-testid={`row-contact-${l.id}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-foreground truncate">{l.name || "Unnamed"}</div>
                            <div className="text-[11px] text-primary font-mono">{fmtPhone(l.phone) || "—"}</div>
                            <span className={`inline-block text-[9px] font-bold px-1.5 py-0.5 rounded-full border uppercase mt-1 ${kbadge(l.kanban_status)}`}>{klabel(l.kanban_status)}</span>
                          </div>
                          {l.phone && callState === "idle" && (
                            <button
                              onClick={() => {
                                if (queueIdx >= 0) onSelectLead(queueIdx);
                                setDisplay(fmtPhone(l.phone));
                                setTab("dialer");
                              }}
                              data-testid={`button-contact-call-${l.id}`}
                              className="w-8 h-8 rounded-full bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-500 flex items-center justify-center transition-colors"
                              title="Dial"
                            >
                              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z" /></svg>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Disposition form (overlay below dialer) ───────────────────── */}
      {callState === "disposing" && (
        <div className="bg-card border border-primary/30 rounded-2xl p-4 space-y-3 shadow-lg">
          <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
            <svg className="w-4 h-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" /></svg>
            What happened on this call?
          </h4>
          <div className="grid grid-cols-2 gap-2">
            {OUTCOMES.map(o => (
              <button key={o.key} onClick={() => setOutcome(o.key)}
                data-testid={`button-outcome-${o.key}`}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-semibold border transition-all ${outcome === o.key ? "bg-primary/15 border-primary text-primary" : "bg-muted/40 border-border text-muted-foreground hover:border-border hover:text-foreground"}`}>
                <span>{o.emoji}</span>{o.label}
              </button>
            ))}
          </div>
          {outcome === "callback" && (
            <div>
              <label className="block text-xs text-muted-foreground mb-1.5">Callback Date & Time</label>
              <input type="datetime-local" value={callbackAt} onChange={e => setCallbackAt(e.target.value)}
                data-testid="input-callback-at"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm text-foreground focus:outline-none focus:border-primary" />
            </div>
          )}
          <textarea value={dispNotes} onChange={e => setDispNotes(e.target.value)} rows={2}
            placeholder="Notes about the call (optional)…"
            data-testid="input-disposition-notes"
            className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary resize-none" />
          <button onClick={handleDispose} disabled={!outcome}
            data-testid="button-save-disposition"
            className="w-full py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground font-bold text-sm rounded-xl transition-colors">
            Save & Continue
          </button>
        </div>
      )}

      {/* Twilio connect hint */}
      <div className="flex items-center justify-center">
        <span className="text-[11px] text-muted-foreground bg-muted/40 border border-border px-3 py-1.5 rounded-full flex items-center gap-1.5">
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" /></svg>
          Connect Twilio / VoIP in Settings
        </span>
      </div>
    </div>
  );
}

// ── Lead row in queue ─────────────────────────────────────────────────────────
function QueueRow({ lead, index, isActive, onSelect }: { lead: Lead; index: number; isActive: boolean; onSelect: () => void }) {
  return (
    <button onClick={onSelect}
      className={`w-full flex items-start gap-3 px-4 py-3.5 text-left transition-all border-b border-border/50 last:border-0
        ${isActive ? "bg-orange-500/10 border-l-2 border-l-orange-500" : "hover:bg-muted/30"}`}>
      <div className="flex-shrink-0 w-7 h-7 rounded-full bg-muted border border-border flex items-center justify-center text-xs font-bold text-muted-foreground">{index + 1}</div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-semibold text-foreground truncate">{lead.name || "Unnamed Lead"}</span>
          {lead.call_count !== undefined && lead.call_count > 0 && (
            <span className="text-[10px] bg-muted text-muted-foreground border border-border px-1.5 py-0.5 rounded font-bold">{lead.call_count}× called</span>
          )}
        </div>
        <div className="text-xs text-orange-400 font-mono mt-0.5">{fmtPhone(lead.phone) || <span className="text-muted-foreground italic">No phone</span>}</div>
        {(lead.pickup_city || lead.dropoff_city) && (
          <div className="text-xs text-muted-foreground mt-1 truncate">{lead.pickup_city}{lead.pickup_state && `, ${lead.pickup_state}`} → {lead.dropoff_city}{lead.dropoff_state && `, ${lead.dropoff_state}`}</div>
        )}
        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${kbadge(lead.kanban_status)}`}>{klabel(lead.kanban_status)}</span>
          {lead.last_activity_at && <span className="text-[10px] text-muted-foreground">{timeSince(lead.last_activity_at)}</span>}
          {lead.ship_date && <span className="text-[10px] text-muted-foreground">{format(parseISO(lead.ship_date), "MMM d")}</span>}
        </div>
      </div>
      {isActive && <div className="w-2 h-2 rounded-full bg-orange-400 mt-2 flex-shrink-0 animate-pulse" />}
    </button>
  );
}

// ── Momentum filter panel ─────────────────────────────────────────────────────
function MomentumFilters({ onBuild }: { onBuild: (statuses: string[], myOnly: boolean) => void }) {
  const [selected, setSelected] = useState<string[]>(["new_leads", "no_answer"]);
  const [myOnly, setMyOnly] = useState(false);

  const toggle = (k: string) => setSelected(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k]);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Select Lead Statuses to Dial</p>
        <div className="flex flex-wrap gap-2">
          {KANBAN.map(k => (
            <button key={k.key} onClick={() => toggle(k.key)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold border transition-all ${selected.includes(k.key) ? k.bg + " ring-1 ring-offset-1 ring-offset-background" : "bg-card border-border text-muted-foreground hover:border-border hover:text-muted-foreground"}`}>
              {selected.includes(k.key) && <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" /></svg>}
              {k.label}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-3 cursor-pointer w-fit">
        <div className={`relative w-10 h-5 rounded-full transition-colors ${myOnly ? "bg-orange-500" : "bg-muted"}`} onClick={() => setMyOnly(m => !m)}>
          <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${myOnly ? "translate-x-5" : "translate-x-0.5"}`} />
        </div>
        <span className="text-sm text-muted-foreground">My assigned leads only</span>
      </label>

      <button onClick={() => onBuild(selected, myOnly)} disabled={selected.length === 0}
        className="flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-foreground font-bold text-sm rounded-xl transition-colors">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" /></svg>
        Build Queue
      </button>
    </div>
  );
}

// ── Strategic filter panel ────────────────────────────────────────────────────
function StrategicFilters({ onBuild }: { onBuild: (params: Record<string,string>) => void }) {
  const [form, setForm] = useState<Record<string,string>>({
    statuses: "", pickup_city: "", pickup_state: "", dropoff_city: "", dropoff_state: "",
    lead_source_id: "", ship_date_from: "", ship_date_to: "", last_activity_days: "",
  });
  const [sources, setSources] = useState<LeadSource[]>([]);
  const [statusSel, setStatusSel] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/hv/lead-sources").then(r => r.ok ? r.json() : []).then(setSources).catch(() => {});
  }, []);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({...f,[k]:e.target.value}));
  const toggleStatus = (k: string) => setStatusSel(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k]);

  const build = () => {
    const params = { ...form, statuses: statusSel.join(",") };
    Object.keys(params).forEach(k => !params[k] && delete params[k]);
    onBuild(params);
  };

  const inp = "w-full px-3 py-2 bg-card border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-orange-500";
  const lbl = "block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5";

  return (
    <div className="space-y-5">
      {/* Statuses */}
      <div>
        <label className={lbl}>Lead Status (leave empty for all)</label>
        <div className="flex flex-wrap gap-2">
          {KANBAN.map(k => (
            <button key={k.key} onClick={() => toggleStatus(k.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${statusSel.includes(k.key) ? k.bg : "bg-card border-border text-muted-foreground hover:border-border"}`}>
              {k.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* Ship date range */}
        <div>
          <label className={lbl}>Ship Date From</label>
          <input type="date" value={form.ship_date_from} onChange={set("ship_date_from")} className={inp} />
        </div>
        <div>
          <label className={lbl}>Ship Date To</label>
          <input type="date" value={form.ship_date_to} onChange={set("ship_date_to")} className={inp} />
        </div>

        {/* Origin */}
        <div>
          <label className={lbl}>Pickup City</label>
          <input value={form.pickup_city} onChange={set("pickup_city")} placeholder="e.g. Toronto" className={inp} />
        </div>
        <div>
          <label className={lbl}>Pickup Province/State</label>
          <select value={form.pickup_state} onChange={set("pickup_state")} className={inp + " cursor-pointer"}>
            <option value="">Any</option>
            {STATES.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>

        {/* Destination */}
        <div>
          <label className={lbl}>Dropoff City</label>
          <input value={form.dropoff_city} onChange={set("dropoff_city")} placeholder="e.g. Vancouver" className={inp} />
        </div>
        <div>
          <label className={lbl}>Dropoff Province/State</label>
          <select value={form.dropoff_state} onChange={set("dropoff_state")} className={inp + " cursor-pointer"}>
            <option value="">Any</option>
            {STATES.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* Lead source */}
        <div>
          <label className={lbl}>Lead Source</label>
          <select value={form.lead_source_id} onChange={set("lead_source_id")} className={inp + " cursor-pointer"}>
            <option value="">Any source</option>
            {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {/* Last activity */}
        <div>
          <label className={lbl}>No Activity In</label>
          <select value={form.last_activity_days} onChange={set("last_activity_days")} className={inp + " cursor-pointer"}>
            <option value="">Any</option>
            <option value="1">1+ day</option>
            <option value="3">3+ days</option>
            <option value="7">7+ days</option>
            <option value="14">14+ days</option>
            <option value="30">30+ days</option>
          </select>
        </div>
      </div>

      <button onClick={build}
        className="flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 text-foreground font-bold text-sm rounded-xl transition-colors">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" /></svg>
        Build Queue
      </button>
    </div>
  );
}

// ── Main Dialer Page ──────────────────────────────────────────────────────────
function DialerContent() {
  const [mode, setMode] = useState<DialerMode>("momentum");
  const [queue, setQueue] = useState<Lead[]>([]);
  const [queueBuilt, setQueueBuilt] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [callState, setCallState] = useState<CallState>("idle");
  const [loading, setLoading] = useState(false);
  const callStartRef = useRef<number>(0);

  const activeLead = activeIdx !== null ? queue[activeIdx] || null : null;

  // Reset active/call state when mode changes
  const switchMode = (m: DialerMode) => {
    if (callState !== "idle" && callState !== "disposing") return;
    setMode(m); setQueue([]); setQueueBuilt(false); setActiveIdx(null); setCallState("idle");
  };

  const buildMomentum = async (statuses: string[], myOnly: boolean) => {
    setLoading(true);
    const p = new URLSearchParams({ statuses: statuses.join(","), my_leads: String(myOnly) });
    const r = await fetch(`/api/hv/dialer/queue/momentum?${p}`);
    if (r.ok) { const d = await r.json(); setQueue(d); setQueueBuilt(true); setActiveIdx(d.length > 0 ? 0 : null); }
    setLoading(false);
  };

  const buildStrategic = async (params: Record<string, string>) => {
    setLoading(true);
    const p = new URLSearchParams(params);
    const r = await fetch(`/api/hv/dialer/queue/strategic?${p}`);
    if (r.ok) { const d = await r.json(); setQueue(d); setQueueBuilt(true); setActiveIdx(d.length > 0 ? 0 : null); }
    setLoading(false);
  };

  const handleCallStart = useCallback(() => {
    setCallState("calling");
    callStartRef.current = Date.now();
    // Simulate connection after 1.5s (real Twilio would do this)
    setTimeout(() => setCallState("in_call"), 1500);
  }, []);

  const handleCallEnd = useCallback(() => {
    setCallState("disposing");
  }, []);

  const handleDispose = useCallback(async (outcome: string, notes: string, callbackAt: string, kanbanUpdate: string | null) => {
    if (!activeLead) return;
    const duration = Math.floor((Date.now() - callStartRef.current) / 1000);
    await fetch("/api/hv/dialer/log", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lead_id: activeLead.id, outcome, notes, duration_seconds: duration,
        callback_at: callbackAt || null, update_kanban: kanbanUpdate,
      }),
    });
    // Update lead in queue optimistically
    setQueue(q => q.map((l, i) => i === activeIdx
      ? { ...l, call_count: (l.call_count || 0) + 1, kanban_status: kanbanUpdate || l.kanban_status, last_activity_at: new Date().toISOString() }
      : l));
    // Advance to next lead
    setCallState("idle");
    setActiveIdx(prev => {
      if (prev === null) return null;
      const next = prev + 1;
      return next < queue.length ? next : null;
    });
  }, [activeLead, activeIdx, queue.length]);

  const handleSkip = useCallback(() => {
    setActiveIdx(prev => {
      if (prev === null) return null;
      const next = prev + 1;
      return next < queue.length ? next : null;
    });
    setCallState("idle");
  }, [queue.length]);

  return (
    <div className="flex flex-col h-full -mx-6 -mt-4">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-background/50 flex-shrink-0">
        <div>
          <h1 className="text-xl font-bold text-foreground">Dialer</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Build a call queue and work your leads</p>
        </div>
        <div className="flex items-center gap-1 bg-card border border-border rounded-xl p-1">
          {([["momentum","⚡ Momentum"],["strategic","🎯 Strategic"]] as const).map(([m, label]) => (
            <button key={m} onClick={() => switchMode(m)}
              className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${mode === m ? "bg-card text-foreground shadow border border-border" : "text-muted-foreground hover:text-foreground"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: dialer */}
        <div className="flex-shrink-0 w-[460px] p-5 border-r border-border overflow-y-auto">
          <DialerPanel
            lead={activeLead} queue={queue}
            callState={callState}
            onCallStart={handleCallStart} onCallEnd={handleCallEnd}
            onDispose={handleDispose} onSkip={handleSkip}
            onSelectLead={(idx) => { if (callState === "idle") setActiveIdx(idx); }} />
        </div>

        {/* Right: filters + queue */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Filters */}
          <div className="p-5 border-b border-border bg-background/20 flex-shrink-0">
            {mode === "momentum"
              ? <MomentumFilters onBuild={buildMomentum} />
              : <StrategicFilters onBuild={buildStrategic} />}
          </div>

          {/* Queue */}
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : !queueBuilt ? (
              <div className="flex flex-col items-center justify-center py-24 text-center px-6">
                <div className="text-5xl mb-4">{mode === "momentum" ? "⚡" : "🎯"}</div>
                <p className="text-base font-semibold text-foreground mb-1">
                  {mode === "momentum" ? "Momentum Dialing" : "Strategic Dialing"}
                </p>
                <p className="text-sm text-muted-foreground max-w-sm">
                  {mode === "momentum"
                    ? "Select the lead statuses you want to dial, then click Build Queue. Your queue will populate with matching leads."
                    : "Use the filters above to narrow your target list by route, date, lead source, and activity. Then build your queue."}
                </p>
              </div>
            ) : queue.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-center px-6">
                <div className="text-4xl mb-3">🔍</div>
                <p className="text-sm text-muted-foreground font-semibold">No leads match your filters</p>
                <p className="text-xs text-muted-foreground mt-1">Try adjusting your criteria and rebuilding the queue</p>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-background/30 sticky top-0 z-10">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    {queue.length} Lead{queue.length !== 1 ? "s" : ""} in Queue
                  </span>
                  {activeIdx !== null && (
                    <span className="text-xs text-orange-400 font-semibold">#{activeIdx + 1} of {queue.length}</span>
                  )}
                </div>
                {queue.map((lead, i) => (
                  <QueueRow key={lead.id} lead={lead} index={i} isActive={i === activeIdx}
                    onSelect={() => { if (callState === "idle") { setActiveIdx(i); } }} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BrokerDialer() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Dialer">
          <DialerContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
