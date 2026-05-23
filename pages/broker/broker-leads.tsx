import { useState, useEffect, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth, useHvAuth } from "./broker-shell";
import { formatTtl, ttlColorClass } from "@/lib/format-time";
import { OsmLocationInput } from "@/components/osm-location-input";

interface Lead {
  id: number; quote_id: string; name?: string; email?: string; phone?: string;
  pickup_city?: string; pickup_state?: string; dropoff_city?: string; dropoff_state?: string;
  ship_date?: string; status: string; kanban_status: string; assigned_to?: string;
  assignee_name?: string; total_price?: string; source?: string; created_at: string;
  first_outreach_at?: string | null; first_outreach_type?: string | null; ttl_seconds?: number | null;
}

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-500/15 text-blue-400 border-blue-500/20",
  contacted: "bg-yellow-500/15 text-yellow-400 border-yellow-500/20",
  booked: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
  dispatched: "bg-purple-500/15 text-purple-400 border-purple-500/20",
};

const KANBAN_COLS = [
  { key: "new_leads", label: "New Leads", color: "border-blue-500" },
  { key: "no_answer", label: "No Answer", color: "border-border" },
  { key: "quoted", label: "Quoted", color: "border-yellow-500" },
  { key: "in_progress", label: "In Progress", color: "border-orange-500" },
  { key: "booked", label: "Booked", color: "border-emerald-500" },
];

function AddLeadModal({ onClose, onCreated }: { onClose: () => void; onCreated: (l: Lead) => void }) {
  const [form, setForm] = useState({ name: "", email: "", phone: "", pickup_city: "", pickup_state: "", pickup_zip: "", dropoff_city: "", dropoff_state: "", dropoff_zip: "", ship_date: "", source: "manual" });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setLoading(true); setErr("");
    const r = await fetch("/api/hv/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const d = await r.json();
    if (!r.ok) { setErr(d.error || "Failed"); setLoading(false); return; }
    onCreated(d); onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h3 className="text-base font-bold text-foreground">New Lead</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg></button>
        </div>
        <form onSubmit={submit} className="p-6 space-y-4">
          {err && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-3 py-2 rounded-lg">{err}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs font-medium text-muted-foreground mb-1">Name</label><input value={form.name} onChange={set("name")} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="John Smith" /></div>
            <div><label className="block text-xs font-medium text-muted-foreground mb-1">Phone</label><input value={form.phone} onChange={set("phone")} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="555-1234" /></div>
          </div>
          <div><label className="block text-xs font-medium text-muted-foreground mb-1">Email</label><input type="email" value={form.email} onChange={set("email")} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="john@email.com" /></div>
          <OsmLocationInput
            label="Pickup Location"
            placeholder="Search city or ZIP (e.g. Dallas or 75201)…"
            testId="pickup"
            value={{ city: form.pickup_city, state: form.pickup_state, zip: form.pickup_zip }}
            onChange={loc => setForm(f => ({ ...f, pickup_city: loc.city, pickup_state: loc.state, pickup_zip: loc.zip }))}
          />
          <OsmLocationInput
            label="Dropoff Location"
            placeholder="Search city or ZIP (e.g. Miami or 33101)…"
            testId="dropoff"
            value={{ city: form.dropoff_city, state: form.dropoff_state, zip: form.dropoff_zip }}
            onChange={loc => setForm(f => ({ ...f, dropoff_city: loc.city, dropoff_state: loc.state, dropoff_zip: loc.zip }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs font-medium text-muted-foreground mb-1">Ship Date</label><input type="date" value={form.ship_date} onChange={set("ship_date")} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" /></div>
            <div><label className="block text-xs font-medium text-muted-foreground mb-1">Source</label>
              <select value={form.source} onChange={set("source")} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
                <option value="manual">Manual</option><option value="web">Web Form</option><option value="phone">Phone</option><option value="email">Email</option><option value="referral">Referral</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
            <button type="submit" disabled={loading} className="px-5 py-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-foreground font-bold rounded-lg text-sm transition-colors">
              {loading ? "Creating…" : "Create Lead"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function LeadCard({ lead, onClick }: { lead: Lead; onClick: () => void }) {
  return (
    <div onClick={onClick} className="bg-card border border-border rounded-xl p-4 cursor-pointer hover:border-orange-500/40 transition-colors space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-mono text-orange-400">{lead.quote_id}</div>
          <div className="text-sm font-semibold text-foreground mt-0.5">{lead.name || <span className="text-muted-foreground italic">No name</span>}</div>
        </div>
        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border uppercase flex-shrink-0 ${STATUS_COLORS[lead.status] || "bg-muted text-muted-foreground border-border"}`}>{lead.status}</span>
      </div>
      {(lead.pickup_city || lead.dropoff_city) && (
        <div className="text-xs text-muted-foreground">
          {lead.pickup_city && `${lead.pickup_city}, ${lead.pickup_state || ""}`}
          {lead.pickup_city && lead.dropoff_city && " → "}
          {lead.dropoff_city && `${lead.dropoff_city}, ${lead.dropoff_state || ""}`}
        </div>
      )}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{lead.assignee_name || "Unassigned"}</span>
        {lead.total_price && <span className="text-emerald-400 font-semibold">${parseFloat(lead.total_price).toLocaleString()}</span>}
      </div>
    </div>
  );
}

const KANBAN_LABELS: Record<string, string> = {
  new_leads: "New Leads", no_answer: "No Answer", quoted: "Quoted", in_progress: "In Progress", booked: "Booked",
};
const KANBAN_BADGE: Record<string, string> = {
  new_leads: "bg-blue-500/15 text-blue-400", no_answer: "bg-muted/30 text-muted-foreground",
  quoted: "bg-yellow-500/15 text-yellow-400", in_progress: "bg-orange-500/15 text-orange-400",
  booked: "bg-emerald-500/15 text-emerald-400",
};

function LeadsContent() {
  const { user } = useHvAuth();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"grid" | "kanban">("grid");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams();
    if (search) q.set("search", search);
    if (statusFilter && statusFilter !== "__no_answer") q.set("status", statusFilter);
    const r = await fetch(`/api/hv/leads?${q}`);
    if (r.ok) setLeads(await r.json());
    setLoading(false);
  }, [search, statusFilter]);

  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);

  const displayedLeads = statusFilter === "__no_answer"
    ? leads.filter(l => l.kanban_status === "no_answer")
    : leads;

  const quickUpdateKanban = async (leadId: number, kanban_status: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const prev = leads;
    setLeads(p => p.map(l => l.id === leadId ? { ...l, kanban_status } : l));
    const r = await fetch(`/api/hv/leads/${leadId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kanban_status }) });
    if (!r.ok) setLeads(prev);
  };

  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const openLead = (id: number) => window.location.href = `/broker/leads/${id}`;

  return (
    <div className="space-y-4 max-w-7xl">
      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <svg className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search leads…" className="w-full pl-9 pr-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:border-orange-500 focus:outline-none" />
        </div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:border-orange-500 focus:outline-none">
          <option value="">All Statuses</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="booked">Booked</option>
          <option value="dispatched">Dispatched</option>
          <option value="__no_answer">No Answer (Pipeline)</option>
        </select>
        {/* View toggle */}
        <div className="flex bg-card border border-border rounded-lg overflow-hidden">
          {(["grid", "kanban"] as const).map(v => (
            <button key={v} onClick={() => setView(v)} className={`px-3 py-2 text-xs font-semibold transition-colors capitalize ${view === v ? "bg-orange-500 text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{v}</button>
          ))}
        </div>
        <button onClick={() => setShowAdd(true)} className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 text-foreground font-bold rounded-lg text-sm transition-colors ml-auto">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
          New Lead
        </button>
      </div>

      <div className="text-xs text-muted-foreground">{displayedLeads.length} lead{displayedLeads.length !== 1 ? "s" : ""}</div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" /></div>
      ) : view === "grid" ? (
        /* ── Grid View ── */
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  {["Quote ID", "Received", "TTL", "Name", "Phone", "Route", "Ship Date", "Status", "Pipeline", "Assigned", "Price"].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-[10px] font-bold text-muted-foreground uppercase tracking-wider whitespace-nowrap" title={h === "TTL" ? "Time-to-Lead: how long from when the lead was received to the first outreach (call, SMS, or email)" : undefined}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {displayedLeads.length === 0 && <tr><td colSpan={11} className="px-4 py-12 text-center text-muted-foreground">No leads found</td></tr>}
                {displayedLeads.map(l => (
                  <tr key={l.id} onClick={() => openLead(l.id)} className="border-b border-border/50 hover:bg-muted/30 cursor-pointer transition-colors" data-testid={`row-lead-${l.id}`}>
                    <td className="px-4 py-3 font-mono text-orange-400 text-xs">{l.quote_id}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs" data-testid={`text-received-${l.id}`}>
                      {l.created_at ? (
                        <div className="leading-tight">
                          <div className="text-foreground font-medium">{format(parseISO(l.created_at), "MMM d, yyyy")}</div>
                          <div className="text-[10px] text-muted-foreground">{format(parseISO(l.created_at), "h:mm a")}</div>
                        </div>
                      ) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" data-testid={`text-ttl-${l.id}`}>
                      <span
                        title={l.first_outreach_at
                          ? `First ${l.first_outreach_type || "contact"} at ${format(parseISO(l.first_outreach_at), "MMM d, yyyy h:mm a")}`
                          : "Awaiting first outreach"}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border border-border bg-card uppercase tracking-wider ${ttlColorClass(l.ttl_seconds)}`}
                      >
                        {l.first_outreach_at ? formatTtl(l.ttl_seconds) : "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-foreground font-medium whitespace-nowrap">{l.name || <span className="text-muted-foreground italic">—</span>}</td>
                    <td className="px-4 py-3 text-foreground whitespace-nowrap" data-testid={`text-phone-${l.id}`}>
                      {l.phone || <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-3 text-foreground whitespace-nowrap text-xs">
                      {l.pickup_city && l.dropoff_city ? `${l.pickup_city}, ${l.pickup_state || ""} → ${l.dropoff_city}, ${l.dropoff_state || ""}` : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs">
                      {l.ship_date ? format(parseISO(l.ship_date), "MMM d, yyyy") : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border uppercase ${STATUS_COLORS[l.status] || "bg-muted text-muted-foreground border-border"}`}>{l.status}</span>
                    </td>
                    <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                      <select value={l.kanban_status} onChange={e => quickUpdateKanban(l.id, e.target.value, e as any)}
                        className={`text-[10px] font-semibold px-2 py-1 rounded-lg border-0 focus:outline-none focus:ring-1 focus:ring-orange-500 cursor-pointer ${KANBAN_BADGE[l.kanban_status] || "bg-muted text-muted-foreground"}`}>
                        {Object.entries(KANBAN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{l.assignee_name || <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-4 py-3 text-emerald-400 font-semibold whitespace-nowrap">
                      {l.total_price ? `$${parseFloat(l.total_price).toLocaleString()}` : <span className="text-muted-foreground">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ── Kanban View ── */
        <div className="flex gap-4 overflow-x-auto pb-4">
          {KANBAN_COLS.map(col => {
            const colLeads = leads.filter(l => l.kanban_status === col.key);
            const isOver = dragOverCol === col.key;
            return (
              <div
                key={col.key}
                className={`flex-shrink-0 w-72 rounded-lg transition-colors ${isOver ? "bg-orange-50 dark:bg-orange-950/20 ring-2 ring-orange-400" : ""}`}
                onDragOver={e => { if (draggedId !== null) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (dragOverCol !== col.key) setDragOverCol(col.key); } }}
                onDragLeave={e => { if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) return; if (dragOverCol === col.key) setDragOverCol(null); }}
                onDrop={e => {
                  e.preventDefault();
                  setDragOverCol(null);
                  const idStr = e.dataTransfer.getData("text/plain");
                  const id = Number(idStr);
                  if (!id) return;
                  const lead = leads.find(l => l.id === id);
                  if (lead && lead.kanban_status !== col.key) quickUpdateKanban(id, col.key);
                  setDraggedId(null);
                }}
                data-testid={`kanban-col-${col.key}`}
              >
                <div className={`flex items-center gap-2 mb-3 px-1 pb-2 border-b-2 ${col.color}`}>
                  <span className="text-sm font-bold text-foreground">{col.label}</span>
                  <span className="text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full">{colLeads.length}</span>
                </div>
                <div className="space-y-2.5 min-h-[60px] px-1">
                  {colLeads.length === 0 && (
                    <div className={`text-center py-6 text-xs rounded-md border-2 border-dashed ${isOver ? "border-orange-400 text-orange-600" : "border-transparent text-foreground"}`}>
                      {isOver ? "Drop here" : "Empty"}
                    </div>
                  )}
                  {colLeads.map(l => (
                    <div
                      key={l.id}
                      draggable
                      onDragStart={e => { setDraggedId(l.id); e.dataTransfer.setData("text/plain", String(l.id)); e.dataTransfer.effectAllowed = "move"; }}
                      onDragEnd={() => { setDraggedId(null); setDragOverCol(null); }}
                      className={`cursor-grab active:cursor-grabbing transition-opacity ${draggedId === l.id ? "opacity-40" : "opacity-100"}`}
                      data-testid={`kanban-card-${l.id}`}
                    >
                      <LeadCard lead={l} onClick={() => openLead(l.id)} />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAdd && <AddLeadModal onClose={() => setShowAdd(false)} onCreated={l => { setLeads(prev => [l, ...prev]); }} />}
    </div>
  );
}

export default function BrokerLeads() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Leads">
          <LeadsContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
