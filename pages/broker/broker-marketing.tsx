import { useState, useEffect, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth, useHvAuth } from "./broker-shell";

interface LeadSource {
  id: number; company_id: number; name: string; auth_key: string;
  description?: string; active: boolean; leads_count: number;
  last_received_at?: string; created_at: string;
  cost_monthly?: number | string | null;
}

function CostEditor({ source, onSaved }: { source: LeadSource; onSaved: (v: number) => void }) {
  const { user } = useHvAuth();
  const role = (user as any)?.role;
  const canEdit = role === "super_admin" || role === "super";
  const initial = Number(source.cost_monthly || 0);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(initial));
  const [saving, setSaving] = useState(false);
  const fmt = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const save = async () => {
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) { setVal(String(initial)); setEditing(false); return; }
    setSaving(true);
    try {
      const r = await fetch(`/api/hv/lead-sources/${source.id}/cost`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cost_monthly: num }),
      });
      if (r.ok) { onSaved(num); setEditing(false); }
      else { setVal(String(initial)); }
    } finally { setSaving(false); }
  };
  if (!canEdit) {
    return (
      <span className="text-sm font-mono tabular-nums text-muted-foreground" data-testid={`cost-readonly-${source.id}`}>
        {fmt(initial)}<span className="text-[10px] ml-1">/mo</span>
      </span>
    );
  }
  if (!editing) {
    return (
      <button onClick={() => { setVal(String(initial)); setEditing(true); }} data-testid={`cost-display-${source.id}`}
        className="text-sm font-mono tabular-nums text-foreground hover:text-orange-500 transition-colors">
        {fmt(initial)}<span className="text-[10px] text-muted-foreground ml-1">/mo</span>
      </button>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-muted-foreground">$</span>
      <input
        type="number" min={0} step={1} value={val} onChange={e => setVal(e.target.value)} autoFocus
        onKeyDown={e => { if (e.key === "Enter") save(); if (e.key === "Escape") { setVal(String(initial)); setEditing(false); } }}
        onBlur={save} disabled={saving} data-testid={`cost-input-${source.id}`}
        className="w-20 px-2 py-0.5 text-sm bg-muted border border-orange-500/40 rounded text-foreground font-mono focus:outline-none"
      />
    </div>
  );
}

function fmtDate(d?: string | null) {
  if (!d) return "—";
  try { return format(parseISO(d), "MMM d, yyyy h:mm a"); } catch { return d; }
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button onClick={copy}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
        copied ? "border-emerald-700 text-emerald-400 bg-emerald-950/40" : "border-border text-muted-foreground hover:text-foreground hover:border-border"
      }`}>
      {copied
        ? <><svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>Copied</>
        : <><svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" /></svg>{label || "Copy"}</>
      }
    </button>
  );
}

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  return (
    <div className="relative group">
      <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <CopyButton text={code} />
      </div>
      <pre className="bg-background border border-border rounded-md px-4 py-4 text-[11px] font-mono text-foreground overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const EXAMPLE_PAYLOAD = (authKey: string) => JSON.stringify({
  AuthKey: authKey,
  first_name: "John",
  last_name: "Smith",
  email: "john.smith@example.com",
  phone: "(555) 123-4567",
  comment_from_shipper: "Please handle with care",
  origin_city: "Los Angeles",
  origin_state: "CA",
  origin_postal_code: "90001",
  origin_country: "USA",
  destination_city: "New York",
  destination_state: "NY",
  destination_postal_code: "10001",
  destination_country: "USA",
  ship_date: "12/15/2026",
  transport_type: 1,
  Vehicles: [
    {
      vehicle_inop: 0,
      vehicle_make: "Toyota",
      vehicle_model: "Camry",
      vehicle_model_year: 2022,
      vehicle_type: "Car"
    }
  ]
}, null, 2);

const JSON_SCHEMA = `{
  "AuthKey": "string (required) — your unique lead source key",
  "first_name": "string (required)",
  "last_name": "string",
  "email": "string (required)",
  "phone": "string (required)",
  "ship_date": "string (required) — format: mm/dd/yyyy",
  "transport_type": "integer (required) — 1=Open, 2=Enclosed, 3=Driveaway",
  "origin_city": "string",
  "origin_state": "string",
  "origin_postal_code": "string (required)",
  "origin_country": "string",
  "destination_city": "string",
  "destination_state": "string",
  "destination_postal_code": "string (required)",
  "destination_country": "string",
  "comment_from_shipper": "string",
  "Vehicles": [
    {
      "vehicle_make": "string (required)",
      "vehicle_model": "string (required)",
      "vehicle_model_year": "integer (required)",
      "vehicle_inop": "integer (required) — 0=Operable, 1=Inoperable",
      "vehicle_type": "string — Car, SUV, Pickup, Van, Motorcycle, Boat, Other"
    }
  ]
}`;

function MarketingContent() {
  const [sources, setSources] = useState<LeadSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);
  const [docSource, setDocSource] = useState<LeadSource | null>(null);
  const [docTab, setDocTab] = useState<"overview" | "schema" | "example" | "curl">("overview");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/hv/lead-sources");
    if (r.ok) {
      const data = await r.json();
      setSources(data);
      if (!docSource && data.length > 0) setDocSource(data[0]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const createSource = async () => {
    if (!newName.trim()) return;
    setCreating(true); setCreateErr("");
    const r = await fetch("/api/hv/lead-sources", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), description: newDesc.trim() || undefined }),
    });
    const d = await r.json();
    if (!r.ok) { setCreateErr(d.error || "Failed"); setCreating(false); return; }
    setNewName(""); setNewDesc(""); setShowCreate(false); setCreating(false);
    await load();
    setDocSource(d);
  };

  const toggleSource = async (id: number) => {
    await fetch(`/api/hv/lead-sources/${id}/toggle`, { method: "PUT" });
    await load();
  };

  const deleteSource = async (id: number) => {
    await fetch(`/api/hv/lead-sources/${id}`, { method: "DELETE" });
    setDeleteConfirm(null);
    if (docSource?.id === id) setDocSource(null);
    await load();
  };

  const inboundUrl = `${window.location.origin}/api/hv/inbound`;

  const curlExample = (authKey: string) =>
    `curl -X POST "${inboundUrl}" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify({
    AuthKey: authKey, first_name: "John", last_name: "Smith",
    email: "john@example.com", phone: "(555) 123-4567",
    ship_date: "12/15/2026", transport_type: 1,
    origin_postal_code: "90001", destination_postal_code: "10001",
    Vehicles: [{ vehicle_inop: 0, vehicle_make: "Toyota", vehicle_model: "Camry", vehicle_model_year: 2022 }]
  })}'`;

  const instructionsText = (src: LeadSource) =>
    `Lead Posting Instructions — ${src.name}

Endpoint: POST ${inboundUrl}
Content-Type: application/json
Authorization: Use the AuthKey field in the JSON payload

AuthKey: ${src.auth_key}

All leads must be sent as an HTTP POST to the endpoint above with the JSON payload below.

Required fields:
- AuthKey (your unique key above)
- first_name, email, phone
- ship_date (format: mm/dd/yyyy)
- transport_type (1=Open, 2=Enclosed, 3=Driveaway)
- origin_postal_code, destination_postal_code
- Vehicles array with at least one vehicle (vehicle_make, vehicle_model, vehicle_model_year, vehicle_inop)

Example payload:
${EXAMPLE_PAYLOAD(src.auth_key)}

On success the API returns: { "ok": true, "quote_id": "...", "message": "Lead received successfully" }
On error the API returns: { "errors": ["field error messages"] }`;

  return (
    <div className="space-y-5 max-w-6xl">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-foreground tracking-tight">Leads & Marketing</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Configure lead sources and manage inbound lead delivery</p>
        </div>
      </div>

      {/* ── Lead Sources ── */}
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-foreground">Lead Sources</h2>
            <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded">{sources.length}</span>
          </div>
          <button onClick={() => { setShowCreate(s => !s); setCreateErr(""); }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-muted hover:bg-muted rounded-md transition-colors">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
            New Source
          </button>
        </div>

        {/* Create form */}
        {showCreate && (
          <div className="px-5 py-4 border-b border-border bg-background/40">
            {createErr && <div className="mb-3 text-xs text-red-400 bg-red-950/40 border border-red-800/40 px-3 py-2 rounded">{createErr}</div>}
            <div className="flex items-end gap-4">
              <div className="flex-1">
                <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Source Name *</label>
                <input value={newName} onChange={e => setNewName(e.target.value)}
                  placeholder="e.g. uShip, Central Dispatch, Website Form…"
                  className="w-full px-3 py-2 bg-muted border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border" />
              </div>
              <div className="flex-1">
                <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Description (optional)</label>
                <input value={newDesc} onChange={e => setNewDesc(e.target.value)}
                  placeholder="Brief note about this source…"
                  className="w-full px-3 py-2 bg-muted border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border" />
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button onClick={createSource} disabled={creating || !newName.trim()}
                  className="px-4 py-2 text-sm font-medium text-foreground bg-white/10 hover:bg-white/20 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap">
                  {creating ? "Creating…" : "Create Source"}
                </button>
                <button onClick={() => setShowCreate(false)} className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12"><div className="w-5 h-5 border-2 border-border border-t-foreground rounded-full animate-spin" /></div>
        ) : sources.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="text-sm text-muted-foreground">No lead sources configured</p>
            <p className="text-xs text-foreground">Create a source to get your unique AuthKey and start receiving leads automatically</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  {["Source Name", "Auth Key", "Leads Received", "Cost / Month", "Last Activity", "Status", "Actions"].map(h => (
                    <th key={h} className="px-5 py-2.5 text-left text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sources.map(src => (
                  <tr key={src.id} className={`hover:bg-muted/20 transition-colors ${docSource?.id === src.id ? "bg-muted/10" : ""}`}>
                    <td className="px-5 py-3.5">
                      <div className="text-sm font-medium text-foreground">{src.name}</div>
                      {src.description && <div className="text-[11px] text-muted-foreground mt-0.5">{src.description}</div>}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <code className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-1 rounded">
                          {src.auth_key.slice(0, 8)}…{src.auth_key.slice(-4)}
                        </code>
                        <CopyButton text={src.auth_key} />
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-sm font-semibold text-foreground">{src.leads_count || 0}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <CostEditor source={src} onSaved={(v) => setSources(prev => prev.map(s => s.id === src.id ? { ...s, cost_monthly: v } : s))} />
                    </td>
                    <td className="px-5 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                      {fmtDate(src.last_received_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <button onClick={() => toggleSource(src.id)}
                        className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer focus:outline-none ${src.active ? "bg-emerald-600" : "bg-muted"}`}>
                        <span className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${src.active ? "translate-x-4" : "translate-x-0"}`} />
                      </button>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <button onClick={() => { setDocSource(src); setDocTab("overview"); document.getElementById("api-docs")?.scrollIntoView({ behavior: "smooth" }); }}
                          className="text-[11px] text-muted-foreground hover:text-foreground font-medium transition-colors whitespace-nowrap">
                          View Docs
                        </button>
                        <span className="text-foreground">·</span>
                        {deleteConfirm === src.id ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-muted-foreground">Sure?</span>
                            <button onClick={() => deleteSource(src.id)} className="text-[11px] text-red-400 hover:text-red-300 font-medium">Delete</button>
                            <button onClick={() => setDeleteConfirm(null)} className="text-[11px] text-muted-foreground hover:text-foreground">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => setDeleteConfirm(src.id)} className="text-[11px] text-muted-foreground hover:text-red-400 transition-colors">Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── API Documentation ── */}
      <div id="api-docs" className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-foreground">API Integration Docs</h2>
            {sources.length > 0 && (
              <select value={docSource?.id ?? ""} onChange={e => setDocSource(sources.find(s => s.id === Number(e.target.value)) || null)}
                className="text-xs bg-muted border border-border text-foreground rounded px-2 py-1 focus:outline-none">
                <option value="">Select a source…</option>
                {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
          </div>
          {docSource && <CopyButton text={instructionsText(docSource)} label="Copy Instructions" />}
        </div>

        {/* Endpoint bar */}
        <div className="px-5 py-3.5 border-b border-border bg-background/40 flex items-center gap-3 flex-wrap">
          <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-2 py-1 rounded font-mono">POST</span>
          <code className="text-xs font-mono text-foreground flex-1">{inboundUrl}</code>
          <CopyButton text={inboundUrl} label="Copy URL" />
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border px-5">
          {(["overview", "schema", "example", "curl"] as const).map(tab => (
            <button key={tab} onClick={() => setDocTab(tab)}
              className={`px-4 py-2.5 text-xs font-medium capitalize transition-colors border-b-2 -mb-px ${
                docTab === tab ? "border-white text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}>
              {tab === "curl" ? "cURL" : tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        <div className="p-5 space-y-5">
          {docTab === "overview" && (
            <div className="space-y-5">
              <div className="grid md:grid-cols-2 gap-5">
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-foreground">How It Works</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Lead providers POST a JSON payload to your inbound endpoint. Each lead source has a unique
                    <strong className="text-foreground"> AuthKey</strong> that identifies which broker account and
                    source the lead belongs to. Successfully received leads appear instantly in your Leads list.
                  </p>
                  <div className="space-y-2">
                    {[
                      ["Content-Type", "application/json"],
                      ["Method", "HTTP POST"],
                      ["Auth", "AuthKey field in JSON payload"],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-start gap-3 text-xs">
                        <span className="text-muted-foreground w-24 flex-shrink-0">{k}</span>
                        <code className="text-foreground font-mono">{v}</code>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-foreground">Response Codes</h3>
                  <div className="space-y-2">
                    {[
                      ["200", "emerald", "Lead received — returns quote_id"],
                      ["400", "amber", "Missing required fields"],
                      ["401", "red", "Invalid or inactive AuthKey"],
                      ["422", "amber", "Validation errors in payload"],
                      ["500", "red", "Server error"],
                    ].map(([code, color, desc]) => (
                      <div key={code} className="flex items-start gap-3 text-xs">
                        <code className={`font-mono font-bold text-${color}-400 w-10 flex-shrink-0`}>{code}</code>
                        <span className="text-muted-foreground">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">transport_type Values</h3>
                <div className="flex gap-4 text-xs">
                  {[["1", "Open"], ["2", "Enclosed"], ["3", "Driveaway"]].map(([v, l]) => (
                    <div key={v} className="flex items-center gap-2">
                      <code className="font-mono text-orange-400">{v}</code>
                      <span className="text-muted-foreground">= {l}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">vehicle_type Accepted Values</h3>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {["Car", "SUV", "Pickup", "Van", "Motorcycle", "Boat", "Other"].map(v => (
                    <code key={v} className="font-mono text-foreground bg-muted px-2 py-0.5 rounded">{v}</code>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">Values are case-sensitive.</p>
              </div>

              {docSource && (
                <div className="border border-border rounded-md p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Your AuthKey — {docSource.name}</span>
                    <CopyButton text={docSource.auth_key} />
                  </div>
                  <code className="text-sm font-mono text-orange-400 break-all">{docSource.auth_key}</code>
                </div>
              )}
            </div>
          )}

          {docTab === "schema" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Full JSON payload structure. Fields marked as required must be included.</p>
              <CodeBlock code={JSON_SCHEMA} lang="json" />
            </div>
          )}

          {docTab === "example" && (
            <div className="space-y-4">
              {docSource ? (
                <>
                  <p className="text-xs text-muted-foreground">Single-vehicle payload using your <strong className="text-foreground">{docSource.name}</strong> AuthKey.</p>
                  <CodeBlock code={EXAMPLE_PAYLOAD(docSource.auth_key)} lang="json" />
                </>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">Select a lead source above to see an example with your AuthKey.</p>
                  <CodeBlock code={EXAMPLE_PAYLOAD("YOUR-AUTH-KEY-HERE")} lang="json" />
                </>
              )}
            </div>
          )}

          {docTab === "curl" && (
            <div className="space-y-4">
              {docSource ? (
                <>
                  <p className="text-xs text-muted-foreground">Ready-to-run cURL command using your <strong className="text-foreground">{docSource.name}</strong> AuthKey.</p>
                  <CodeBlock code={curlExample(docSource.auth_key)} />
                </>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">Select a lead source to generate a cURL command with your AuthKey.</p>
                  <CodeBlock code={curlExample("YOUR-AUTH-KEY-HERE")} />
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function BrokerMarketing() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Marketing">
          <MarketingContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
