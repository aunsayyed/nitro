import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import { SmsMessenger } from "@/components/broker/SmsMessenger";
import { DialerTrigger } from "@/components/floating-dialer";

interface Task {
  id: number;
  lead_id: number | null;
  assigned_to: string | null;
  type: string;
  status: string;
  due_at: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  assignee_name?: string | null;
  lead_name?: string | null;
  lead_phone?: string | null;
  lead_email?: string | null;
  lead_quote_id?: string | null;
  lead_kanban_status?: string | null;
  pickup_city?: string | null;
  pickup_state?: string | null;
  dropoff_city?: string | null;
  dropoff_state?: string | null;
  total_price?: string | null;
}

const TYPE_OPTIONS = [
  { key: "follow_up", label: "Follow Up", color: "#FF6633" },
  { key: "no_answer_retry", label: "No-Answer Retry", color: "#7C3AED" },
  { key: "closing_call", label: "Closing Call", color: "#059669" },
];

function typeMeta(t: string) {
  return TYPE_OPTIONS.find(x => x.key === t) || { key: t, label: t, color: "#64748b" };
}

function classify(t: Task): "due_now" | "upcoming" | "completed" {
  if (t.status === "completed") return "completed";
  if (!t.due_at) return "due_now";
  return new Date(t.due_at) <= new Date() ? "due_now" : "upcoming";
}

function TasksContent() {
  const [scope, setScope] = useState<"own" | "team" | "all">("own");
  const [allowed, setAllowed] = useState<"own" | "team" | "all">("own");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [smsLead, setSmsLead] = useState<Task | null>(null);

  const load = async (s: "own" | "team" | "all" = scope) => {
    setLoading(true); setError(null);
    try {
      const r = await fetch(`/api/hv/tasks?scope=${s}`);
      if (!r.ok) throw new Error("Failed to load");
      const data = await r.json();
      setTasks(data.tasks || []);
      setAllowed(data.allowed || "own");
    } catch (e: any) { setError(e?.message || "Failed to load"); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(scope); }, [scope]);

  const groups = useMemo(() => {
    const out: Record<"due_now" | "upcoming" | "completed", Task[]> = { due_now: [], upcoming: [], completed: [] };
    for (const t of tasks) out[classify(t)].push(t);
    return out;
  }, [tasks]);

  const toggleStatus = async (t: Task) => {
    const next = t.status === "completed" ? "pending" : "completed";
    await fetch(`/api/hv/tasks/${t.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next, completed_at: next === "completed" ? new Date().toISOString() : null }),
    });
    load();
  };

  const SCOPE_TABS: { k: "own" | "team" | "all"; l: string }[] = [
    { k: "own", l: "Mine" },
    { k: "team", l: "Team" },
    { k: "all", l: "Company" },
  ];

  const isScopeAllowed = (k: "own" | "team" | "all") => {
    const order = ["own", "team", "all"];
    return order.indexOf(k) <= order.indexOf(allowed);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground" data-testid="text-tasks-title">Tasks</h1>
          <p className="text-sm text-muted-foreground">Follow-ups, no-answer retries, and closing calls.</p>
        </div>
      </div>

      <div className="flex gap-1 border-b-2 border-border mb-6">
        {SCOPE_TABS.map(t => {
          const enabled = isScopeAllowed(t.k);
          return (
            <button
              key={t.k}
              onClick={() => enabled && setScope(t.k)}
              disabled={!enabled}
              data-testid={`tab-scope-${t.k}`}
              title={enabled ? "" : "You don't have permission to view this scope"}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-0.5 transition-colors ${
                scope === t.k
                  ? "text-foreground border-[#FF6633]"
                  : enabled
                    ? "border-transparent text-muted-foreground hover:text-foreground"
                    : "border-transparent text-muted-foreground/40 cursor-not-allowed"
              }`}
            >
              {t.l}
            </button>
          );
        })}
      </div>

      {error && <div className="text-sm text-red-400 mb-4" data-testid="text-tasks-error">{error}</div>}
      {loading && <div className="text-sm text-muted-foreground mb-4">Loading…</div>}

      {(["due_now", "upcoming", "completed"] as const).map(section => {
        const items = groups[section];
        const meta = section === "due_now"
          ? { title: "Due Now", color: "#DC2626" }
          : section === "upcoming"
            ? { title: "Upcoming", color: "#2563EB" }
            : { title: "Completed", color: "#64748b" };
        return (
          <div key={section} className="mb-8" data-testid={`section-tasks-${section}`}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-foreground">{meta.title}</h2>
                <span
                  className="text-[11px] px-2 py-0.5 rounded font-bold"
                  style={{ backgroundColor: meta.color + "22", color: meta.color }}
                  data-testid={`count-tasks-${section}`}
                >
                  {items.length}
                </span>
              </div>
            </div>
            {items.length === 0 ? (
              <div className="text-xs text-muted-foreground py-3 px-4 bg-muted/20 border border-border rounded-xl" data-testid={`text-tasks-empty-${section}`}>
                No tasks in this section.
              </div>
            ) : (
              <div className="grid gap-3">
                {items.map(t => {
                  const tm = typeMeta(t.type);
                  const done = t.status === "completed";
                  const overdue = !done && t.due_at && new Date(t.due_at) <= new Date();
                  return (
                    <div
                      key={t.id}
                      className={`p-4 rounded-2xl border ${done ? "bg-muted/20 border-border opacity-70" : overdue ? "bg-red-500/5 border-red-500/30" : "bg-card border-border"}`}
                      data-testid={`card-task-${t.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          onClick={() => toggleStatus(t)}
                          data-testid={`button-toggle-task-${t.id}`}
                          className={`mt-1 w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 ${done ? "bg-[#FF6633] border-[#FF6633]" : "border-border hover:border-[#FF6633]"}`}
                          aria-label="Toggle complete"
                        >
                          {done && (
                            <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                            </svg>
                          )}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-2">
                            <span
                              className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded"
                              style={{ backgroundColor: tm.color + "22", color: tm.color }}
                            >
                              {tm.label}
                            </span>
                            {overdue && (
                              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-red-500/15 text-red-400">
                                Overdue
                              </span>
                            )}
                            {t.due_at && (
                              <span className="text-xs text-muted-foreground" data-testid={`text-task-due-${t.id}`}>
                                Due {format(parseISO(t.due_at), "MMM d, h:mm a")}
                              </span>
                            )}
                            {t.assignee_name && scope !== "own" && (
                              <span className="text-xs text-muted-foreground">
                                · {t.assignee_name}
                              </span>
                            )}
                          </div>

                          {t.lead_id && (
                            <div className="flex items-center gap-2 flex-wrap mb-2">
                              <Link
                                href={`/broker/leads/${t.lead_id}`}
                                data-testid={`link-task-lead-${t.id}`}
                                className="text-sm font-bold text-foreground hover:text-[#FF6633]"
                              >
                                {t.lead_name || `Lead #${t.lead_id}`}
                              </Link>
                              {t.lead_quote_id && (
                                <span className="text-[11px] text-muted-foreground">#{t.lead_quote_id}</span>
                              )}
                              {(t.pickup_city || t.dropoff_city) && (
                                <span className="text-xs text-muted-foreground">
                                  {t.pickup_city}{t.pickup_state ? `, ${t.pickup_state}` : ""} → {t.dropoff_city}{t.dropoff_state ? `, ${t.dropoff_state}` : ""}
                                </span>
                              )}
                              {t.total_price && (
                                <span className="text-xs font-semibold text-emerald-400">${parseFloat(t.total_price).toLocaleString()}</span>
                              )}
                            </div>
                          )}

                          {t.notes && (
                            <div className="text-sm text-foreground/80 whitespace-pre-wrap break-words mb-2" data-testid={`text-task-notes-${t.id}`}>
                              {t.notes}
                            </div>
                          )}

                          {t.lead_id && (
                            <div className="flex items-center gap-2 mt-2">
                              {t.lead_phone && (
                                <DialerTrigger
                                  contactName={t.lead_name || "Customer"}
                                  phone={t.lead_phone}
                                  leadId={t.lead_id}
                                  size="sm"
                                />
                              )}
                              {t.lead_phone && (
                                <button
                                  onClick={() => setSmsLead(t)}
                                  data-testid={`button-task-sms-${t.id}`}
                                  className="text-xs px-3 py-1.5 bg-violet-500/12 text-violet-400 rounded-lg hover:bg-violet-500/20 font-semibold flex items-center gap-1"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
                                  </svg>
                                  SMS
                                </button>
                              )}
                              <Link
                                href={`/broker/leads/${t.lead_id}`}
                                data-testid={`button-task-view-lead-${t.id}`}
                                className="text-xs px-3 py-1.5 bg-[#FF6633]/12 text-[#FF6633] rounded-lg hover:bg-[#FF6633]/20 font-semibold flex items-center gap-1"
                              >
                                View Lead
                              </Link>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {smsLead && smsLead.lead_id && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={() => setSmsLead(null)} role="dialog" aria-modal="true" data-testid="modal-task-sms">
          <div className="w-full max-w-2xl" onClick={e => e.stopPropagation()}>
            <SmsMessenger
              leadId={smsLead.lead_id}
              customerName={smsLead.lead_name || "Customer"}
              customerPhone={smsLead.lead_phone || ""}
              compact
            />
            <div className="text-center mt-3">
              <button
                onClick={() => setSmsLead(null)}
                data-testid="button-close-task-sms"
                className="text-xs px-4 py-2 bg-card border border-border rounded-lg text-foreground hover:bg-muted font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BrokerTasks() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell>
          <TasksContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
