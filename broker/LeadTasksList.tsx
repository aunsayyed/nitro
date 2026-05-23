import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";

interface Task {
  id: number;
  lead_id: number | null;
  assigned_to: string | null;
  type: "follow_up" | "no_answer_retry" | "closing_call" | string;
  status: "pending" | "completed" | "cancelled" | string;
  due_at: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  assignee_name?: string | null;
}

interface LeadTasksListProps {
  leadId: number;
}

const TYPE_OPTIONS = [
  { key: "follow_up", label: "Follow Up", color: "#FF6633" },
  { key: "no_answer_retry", label: "No-Answer Retry", color: "#7C3AED" },
  { key: "closing_call", label: "Closing Call", color: "#059669" },
];

function typeMeta(t: string) {
  return TYPE_OPTIONS.find(x => x.key === t) || { key: t, label: t, color: "#64748b" };
}

function localDateTimeToIso(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

function isoToLocalDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LeadTasksList({ leadId }: LeadTasksListProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newType, setNewType] = useState("follow_up");
  const [newDue, setNewDue] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await fetch(`/api/hv/tasks/lead/${leadId}`);
      if (!r.ok) throw new Error("Failed to load");
      setTasks(await r.json());
      setLoadErr(null);
    } catch (err: any) { setLoadErr(err?.message || "Failed to load"); }
  };

  useEffect(() => { load(); }, [leadId]);

  const create = async () => {
    if (saving) return;
    setSaving(true); setSaveErr(null);
    try {
      const r = await fetch(`/api/hv/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_id: leadId,
          type: newType,
          due_at: localDateTimeToIso(newDue),
          notes: newNotes || null,
        }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d?.error || "Failed to create");
      }
      setNewType("follow_up"); setNewDue(""); setNewNotes(""); setShowAdd(false);
      await load();
    } catch (err: any) { setSaveErr(err?.message || "Failed to create"); }
    finally { setSaving(false); }
  };

  const toggleStatus = async (t: Task) => {
    const next = t.status === "completed" ? "pending" : "completed";
    await fetch(`/api/hv/tasks/${t.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next, completed_at: next === "completed" ? new Date().toISOString() : null }),
    });
    load();
  };

  const remove = async (t: Task) => {
    if (!confirm("Delete this task?")) return;
    await fetch(`/api/hv/tasks/${t.id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="space-y-3" data-testid="section-lead-tasks">
      <div className="flex items-center justify-between">
        <div className="text-xs text-muted-foreground">{tasks.length} {tasks.length === 1 ? "task" : "tasks"}</div>
        <button
          onClick={() => setShowAdd(s => !s)}
          data-testid="button-toggle-add-task"
          className="text-xs px-3 py-1.5 bg-[#FF6633]/12 text-[#FF6633] rounded-lg hover:bg-[#FF6633]/20 font-semibold flex items-center gap-1"
        >
          {showAdd ? "Cancel" : "+ Add Task"}
        </button>
      </div>

      {showAdd && (
        <div className="bg-muted/40 border border-border rounded-xl p-3 space-y-2" data-testid="form-add-task">
          <div>
            <label className="block text-[11px] text-muted-foreground mb-1 uppercase tracking-wide font-semibold">Type</label>
            <select
              value={newType}
              onChange={e => setNewType(e.target.value)}
              data-testid="select-new-task-type"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
            >
              {TYPE_OPTIONS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-muted-foreground mb-1 uppercase tracking-wide font-semibold">Due Date / Time</label>
            <input
              type="datetime-local"
              value={newDue}
              onChange={e => setNewDue(e.target.value)}
              data-testid="input-new-task-due"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted-foreground mb-1 uppercase tracking-wide font-semibold">Notes</label>
            <textarea
              value={newNotes}
              onChange={e => setNewNotes(e.target.value)}
              rows={2}
              placeholder="Optional notes…"
              data-testid="input-new-task-notes"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633] resize-none"
            />
          </div>
          {saveErr && <div className="text-xs text-red-400" data-testid="text-task-save-error">{saveErr}</div>}
          <div className="flex justify-end">
            <button
              onClick={create}
              disabled={saving}
              data-testid="button-save-new-task"
              className="px-4 py-2 bg-[#FF6633] text-white rounded-lg text-sm font-semibold hover:bg-[#FF6633]/90 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save Task"}
            </button>
          </div>
        </div>
      )}

      {loadErr && <div className="text-xs text-red-400" data-testid="text-tasks-load-error">{loadErr}</div>}

      {tasks.length === 0 && !loadErr && (
        <div className="text-xs text-muted-foreground text-center py-6" data-testid="text-tasks-empty">
          No tasks yet for this lead.
        </div>
      )}

      <div className="space-y-2">
        {tasks.map(t => {
          const meta = typeMeta(t.type);
          const overdue = t.status === "pending" && t.due_at && new Date(t.due_at) <= new Date();
          return (
            <div
              key={t.id}
              className={`p-3 rounded-xl border ${t.status === "completed" ? "bg-muted/20 border-border opacity-70" : overdue ? "bg-red-500/5 border-red-500/30" : "bg-muted/40 border-border"}`}
              data-testid={`row-lead-task-${t.id}`}
            >
              <div className="flex items-start gap-2">
                <button
                  onClick={() => toggleStatus(t)}
                  data-testid={`button-toggle-task-${t.id}`}
                  className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${t.status === "completed" ? "bg-[#FF6633] border-[#FF6633]" : "border-border hover:border-[#FF6633]"}`}
                  aria-label="Toggle complete"
                >
                  {t.status === "completed" && (
                    <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                  )}
                </button>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded"
                      style={{ backgroundColor: meta.color + "22", color: meta.color }}
                      data-testid={`badge-task-type-${t.id}`}
                    >
                      {meta.label}
                    </span>
                    {overdue && (
                      <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-red-500/15 text-red-400">
                        Overdue
                      </span>
                    )}
                  </div>
                  {t.due_at && (
                    <div className="text-xs text-foreground mt-1" data-testid={`text-task-due-${t.id}`}>
                      Due {format(parseISO(t.due_at), "MMM d, h:mm a")}
                    </div>
                  )}
                  {t.notes && (
                    <div className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap break-words" data-testid={`text-task-notes-${t.id}`}>
                      {t.notes}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => remove(t)}
                  data-testid={`button-delete-task-${t.id}`}
                  className="text-xs text-muted-foreground hover:text-red-400 shrink-0"
                  aria-label="Delete task"
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
