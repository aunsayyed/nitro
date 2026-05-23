import { useState, useEffect, useRef } from "react";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

// ── Types ──────────────────────────────────────────────────────────────────
interface Carrier {
  // Saved carrier (hv_carriers)
  id?: number;
  company_id?: number;
  dot?: string;
  mc?: string;
  name: string;
  dba_name?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  authority_status?: string;
  common_authority?: string;
  contract_authority?: string;
  allowed_to_operate?: string;
  insurance_on_file?: boolean;
  cargo_insurance?: boolean;
  total_power_units?: number;
  total_drivers?: number;
  notes?: string;
  order_count?: number;
  last_order_at?: string;
  created_at?: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function AuthBadge({ status }: { status?: string }) {
  if (!status) return <span className="text-[10px] text-muted-foreground">—</span>;
  const s = status.toLowerCase();
  const cls = s === "authorized" ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/40"
    : s === "inactive" ? "bg-red-950/60 text-red-400 border-red-800/40"
    : "bg-muted text-muted-foreground border-border";
  const label = s === "authorized" ? "Authorized" : s === "inactive" ? "Inactive" : "Unauthorized";
  return <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wide ${cls}`}>{label}</span>;
}

function InsuranceBadge({ on_file, cargo }: { on_file?: boolean; cargo?: boolean }) {
  if (on_file === undefined) return null;
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${on_file ? "bg-blue-950/60 text-blue-400 border-blue-800/40" : "bg-card text-muted-foreground border-border"}`}>
        BIPD {on_file ? "On File" : "Not on File"}
      </span>
      {cargo !== undefined && (
        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${cargo ? "bg-blue-950/60 text-blue-400 border-blue-800/40" : "bg-card text-muted-foreground border-border"}`}>
          Cargo {cargo ? "On File" : "Not on File"}
        </span>
      )}
    </div>
  );
}

function fmtPhone(p?: string) {
  if (!p) return null;
  const d = p.replace(/\D/g, "");
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  return p;
}

// ── Carrier Card ─────────────────────────────────────────────────────────────
function CarrierCard({ carrier, selected, onSelect, saved }: {
  carrier: Carrier; selected: boolean; onSelect: (c: Carrier) => void; saved?: boolean;
}) {
  return (
    <div
      onClick={() => onSelect(carrier)}
      data-testid={`card-carrier-${carrier.id ?? carrier.dot}`}
      className={`relative cursor-pointer rounded-lg border transition-all duration-150 p-4 flex flex-col gap-3
        ${selected
          ? "border-orange-500/60 bg-muted/60 ring-1 ring-orange-500/20"
          : "border-border bg-card hover:border-border hover:bg-muted/40"}`}>
      {/* Name + actions row */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground leading-snug truncate">{carrier.name}</div>
          {carrier.dba_name && carrier.dba_name !== carrier.name && (
            <div className="text-[10px] text-muted-foreground mt-0.5">DBA: {carrier.dba_name}</div>
          )}
        </div>
        {saved && carrier.order_count !== undefined && carrier.order_count > 0 && (
          <span className="flex-shrink-0 text-[9px] font-bold text-orange-400 bg-orange-950/40 border border-orange-800/30 px-2 py-0.5 rounded">
            {carrier.order_count} order{carrier.order_count !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {/* DOT / MC */}
      <div className="flex items-center gap-3 text-[11px]">
        {carrier.dot && (
          <span className="flex items-center gap-1 text-muted-foreground">
            <span className="text-muted-foreground font-medium">DOT</span>
            <span className="font-mono font-semibold text-foreground">{carrier.dot}</span>
          </span>
        )}
        {carrier.mc && (
          <span className="flex items-center gap-1 text-muted-foreground">
            <span className="text-muted-foreground font-medium">MC</span>
            <span className="font-mono font-semibold text-foreground">{carrier.mc}</span>
          </span>
        )}
      </div>

      {/* Authority */}
      <div className="flex items-center gap-2 flex-wrap">
        <AuthBadge status={carrier.authority_status} />
        {carrier.allowed_to_operate === "Y" && (
          <span className="text-[10px] font-semibold text-emerald-500 border border-emerald-800/40 bg-emerald-950/40 px-2 py-0.5 rounded">
            Allowed to Operate
          </span>
        )}
        {carrier.allowed_to_operate === "N" && carrier.authority_status && (
          <span className="text-[10px] font-semibold text-red-400 border border-red-800/30 bg-red-950/40 px-2 py-0.5 rounded">
            Not Allowed
          </span>
        )}
      </div>

      {/* Insurance */}
      {(carrier.insurance_on_file !== undefined || carrier.cargo_insurance !== undefined) && (
        <InsuranceBadge on_file={carrier.insurance_on_file} cargo={carrier.cargo_insurance} />
      )}

      {/* Location */}
      {(carrier.city || carrier.state) && (
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" /></svg>
          {[carrier.city, carrier.state].filter(Boolean).join(", ")}
        </div>
      )}

      {/* Fleet */}
      {(carrier.total_power_units || carrier.total_drivers) ? (
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
          {carrier.total_power_units ? <span>{carrier.total_power_units} unit{carrier.total_power_units !== 1 ? "s" : ""}</span> : null}
          {carrier.total_drivers ? <span>{carrier.total_drivers} driver{carrier.total_drivers !== 1 ? "s" : ""}</span> : null}
        </div>
      ) : null}

      {/* Selected indicator */}
      {selected && <div className="absolute top-3 right-3 w-2 h-2 rounded-full bg-orange-400" />}
    </div>
  );
}

// ── Detail Panel ─────────────────────────────────────────────────────────────
function DetailPanel({ carrier, onClose, onSave, onRemove, isSaved, saving, removing }: {
  carrier: Carrier;
  onClose: () => void;
  onSave: (c: Carrier, notes: string) => void;
  onRemove: (id: number) => void;
  isSaved: boolean;
  saving: boolean;
  removing: boolean;
}) {
  const [notes, setNotes] = useState(carrier.notes || "");

  useEffect(() => { setNotes(carrier.notes || ""); }, [carrier]);

  const Row = ({ label, value }: { label: string; value?: string | number | null }) => (
    value !== undefined && value !== null && value !== "" ? (
      <div className="flex items-start justify-between py-2.5 border-b border-border/60 last:border-0">
        <span className="text-[11px] font-medium text-muted-foreground flex-shrink-0 w-32">{label}</span>
        <span className="text-[11px] text-foreground text-right font-medium">{String(value)}</span>
      </div>
    ) : null
  );

  return (
    <div className="flex flex-col h-full">
      {/* Panel header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground leading-tight truncate">{carrier.name}</h3>
          {carrier.dba_name && carrier.dba_name !== carrier.name && (
            <p className="text-[10px] text-muted-foreground mt-0.5">DBA: {carrier.dba_name}</p>
          )}
        </div>
        <button onClick={onClose}
          className="flex-shrink-0 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Status badges */}
        <div className="px-5 py-4 border-b border-border space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <AuthBadge status={carrier.authority_status} />
            {carrier.allowed_to_operate === "Y" && (
              <span className="text-[10px] font-semibold text-emerald-500 border border-emerald-800/40 bg-emerald-950/40 px-2 py-0.5 rounded">
                Allowed to Operate
              </span>
            )}
          </div>
          <InsuranceBadge on_file={carrier.insurance_on_file} cargo={carrier.cargo_insurance} />
        </div>

        {/* Contact & identity */}
        <div className="px-5 py-1">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mt-4 mb-1">Identity</p>
          <Row label="DOT Number" value={carrier.dot} />
          <Row label="MC Number" value={carrier.mc} />
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mt-4 mb-1">Contact</p>
          <Row label="Phone" value={fmtPhone(carrier.phone)} />
          <Row label="Address" value={carrier.address} />
          <Row label="City / State" value={[carrier.city, carrier.state].filter(Boolean).join(", ") || null} />
          <Row label="ZIP" value={carrier.zip} />
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mt-4 mb-1">Authority</p>
          <Row label="Common Authority" value={carrier.common_authority === "A" ? "Active" : carrier.common_authority === "I" ? "Inactive" : carrier.common_authority || null} />
          <Row label="Contract Authority" value={carrier.contract_authority === "A" ? "Active" : carrier.contract_authority === "I" ? "Inactive" : carrier.contract_authority || null} />
          <Row label="Allowed to Operate" value={carrier.allowed_to_operate === "Y" ? "Yes" : carrier.allowed_to_operate === "N" ? "No" : null} />
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mt-4 mb-1">Fleet</p>
          <Row label="Power Units" value={carrier.total_power_units} />
          <Row label="Drivers" value={carrier.total_drivers} />
          {isSaved && (
            <>
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mt-4 mb-1">Business History</p>
              <Row label="Total Orders" value={carrier.order_count ?? 0} />
            </>
          )}
        </div>

        {/* Notes */}
        {isSaved && (
          <div className="px-5 pb-4 mt-2">
            <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Internal Notes</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 bg-muted/60 border border-border rounded-md text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border resize-none"
              placeholder="Add private notes about this carrier…"
            />
            <button
              onClick={() => onSave(carrier, notes)}
              disabled={saving}
              className="mt-2 w-full py-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground rounded-md transition-colors">
              {saving ? "Saving…" : "Save Notes"}
            </button>
          </div>
        )}
      </div>

      {/* Panel footer actions */}
      <div className="px-5 py-4 border-t border-border flex-shrink-0 space-y-2">
        {!isSaved ? (
          <button
            onClick={() => onSave(carrier, notes)}
            disabled={saving}
            className="w-full py-2 text-sm font-semibold bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground rounded-md transition-colors flex items-center justify-center gap-2">
            {saving ? (
              <><div className="w-3.5 h-3.5 border-2 border-muted-foreground/40 border-t-transparent rounded-full animate-spin" /> Adding…</>
            ) : (
              <><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg> Add to My Carriers</>
            )}
          </button>
        ) : (
          <button
            onClick={() => carrier.id && onRemove(carrier.id)}
            disabled={removing}
            className="w-full py-2 text-sm font-semibold text-red-400 border border-red-800/40 hover:bg-red-950/40 disabled:opacity-50 rounded-md transition-colors">
            {removing ? "Removing…" : "Remove Carrier"}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
function CarriersContent() {
  const [myCarriers, setMyCarriers] = useState<Carrier[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchType, setSearchType] = useState<"name" | "dot" | "mc">("name");
  const [searchQ, setSearchQ] = useState("");
  const [fmcsaResults, setFmcsaResults] = useState<Carrier[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  const [selected, setSelected] = useState<Carrier | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadCarriers = async () => {
    setLoading(true);
    const r = await fetch("/api/hv/carriers");
    if (r.ok) setMyCarriers(await r.json());
    setLoading(false);
  };

  useEffect(() => { loadCarriers(); }, []);

  const savedDots = new Set(myCarriers.map(c => c.dot).filter(Boolean));
  const isSaved = selected ? (!!selected.id || (!!selected.dot && savedDots.has(selected.dot))) : false;
  const selectedCarrierObj = selected?.dot ? myCarriers.find(c => c.dot === selected.dot) || selected : selected;

  const doSearch = async () => {
    if (!searchQ.trim()) return;
    setSearching(true); setSearchError(""); setHasSearched(true);
    const params = new URLSearchParams();
    params.set(searchType, searchQ.trim());
    const r = await fetch(`/api/hv/carriers/fmcsa?${params}`);
    if (r.ok) {
      setFmcsaResults(await r.json());
    } else {
      const d = await r.json();
      setSearchError(d.error || "Search failed");
      setFmcsaResults([]);
    }
    setSearching(false);
  };

  const handleSave = async (carrier: Carrier, notes: string) => {
    setSaving(true);
    if (carrier.id) {
      await fetch(`/api/hv/carriers/${carrier.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
    } else {
      const r = await fetch("/api/hv/carriers", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...carrier, notes }),
      });
      if (r.ok) {
        const saved = await r.json();
        setSelected(saved);
      }
    }
    await loadCarriers();
    setSaving(false);
  };

  const handleRemove = async (id: number) => {
    if (!confirm("Remove this carrier from your network? This won't affect past orders.")) return;
    setRemoving(true);
    await fetch(`/api/hv/carriers/${id}`, { method: "DELETE" });
    await loadCarriers();
    setSelected(null);
    setRemoving(false);
  };

  const handleSelect = (c: Carrier) => {
    if (selected?.dot === c.dot && selected?.name === c.name) {
      setSelected(null);
    } else {
      // Prefer the saved version if it exists
      const savedVer = c.dot ? myCarriers.find(mc => mc.dot === c.dot) : null;
      setSelected(savedVer || c);
    }
  };

  const clearSearch = () => {
    setSearchQ(""); setFmcsaResults([]); setHasSearched(false); setSearchError("");
  };

  return (
    <div className="flex gap-5 min-h-0" style={{ maxWidth: "100%" }}>
      {/* ── Left: carriers list + search ── */}
      <div className={`flex-1 min-w-0 space-y-5 transition-all duration-200 ${selected ? "max-w-[calc(100%-360px)]" : ""}`}>

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold text-foreground tracking-tight">Carriers</h1>
            <p className="text-xs text-muted-foreground mt-0.5">{myCarriers.length} in your network</p>
          </div>
        </div>

        {/* Search bar */}
        <div className="bg-card border border-border rounded-lg p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Search FMCSA Database</p>
          <div className="flex gap-2">
            <select
              value={searchType}
              onChange={e => setSearchType(e.target.value as "name" | "dot" | "mc")}
              className="flex-none w-24 px-2 py-2 bg-muted border border-border rounded-md text-xs text-foreground focus:outline-none focus:border-border cursor-pointer">
              <option value="name">Name</option>
              <option value="dot">DOT #</option>
              <option value="mc">MC #</option>
            </select>
            <div className="relative flex-1">
              <input
                ref={inputRef}
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                onKeyDown={e => e.key === "Enter" && doSearch()}
                placeholder={searchType === "name" ? "Search by company name…" : searchType === "dot" ? "Enter DOT number…" : "Enter MC number…"}
                className="w-full px-3 py-2 bg-muted/60 border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border transition-colors"
              />
              {searchQ && (
                <button onClick={clearSearch}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground transition-colors">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              )}
            </div>
            <button onClick={doSearch} disabled={searching || !searchQ.trim()}
              className="flex-none px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground font-semibold text-sm rounded-md transition-colors flex items-center gap-2">
              {searching
                ? <div className="w-4 h-4 border-2 border-muted-foreground/40 border-t-transparent rounded-full animate-spin" />
                : <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>}
              Search
            </button>
          </div>
          {searchError && <p className="mt-2 text-xs text-red-400">{searchError}</p>}
        </div>

        {/* FMCSA Results */}
        {hasSearched && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold text-foreground">FMCSA Results</h2>
                <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded">{fmcsaResults.length}</span>
              </div>
              <button onClick={clearSearch} className="text-[10px] text-muted-foreground hover:text-muted-foreground transition-colors">
                Clear results
              </button>
            </div>
            {fmcsaResults.length === 0 && !searching ? (
              <div className="bg-card border border-border rounded-lg px-5 py-8 text-center">
                <p className="text-sm text-muted-foreground">No carriers found. Try a different search term.</p>
              </div>
            ) : (
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                {fmcsaResults.map((c, i) => {
                  const alreadySaved = c.dot ? savedDots.has(c.dot) : false;
                  return (
                    <div key={`fmcsa-${c.dot || i}`} className="relative">
                      {alreadySaved && (
                        <div className="absolute -top-1.5 -right-1.5 z-10 text-[9px] font-bold text-foreground bg-emerald-600 px-1.5 py-0.5 rounded">
                          Saved
                        </div>
                      )}
                      <CarrierCard
                        carrier={c}
                        selected={selected?.dot === c.dot && selected?.name === c.name}
                        onSelect={handleSelect}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* My Carriers */}
        <div>
          <h2 className="text-xs font-semibold text-muted-foreground mb-3">My Carriers</h2>
          {loading ? (
            <div className="flex justify-center py-12">
              <div className="w-5 h-5 border-2 border-border border-t-foreground rounded-full animate-spin" />
            </div>
          ) : myCarriers.length === 0 ? (
            <div className="bg-card border border-dashed border-border rounded-lg px-5 py-12 text-center">
              <svg className="w-8 h-8 text-foreground mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" /></svg>
              <p className="text-sm text-muted-foreground">No carriers in your network yet.</p>
              <p className="text-xs text-foreground mt-1">Search the FMCSA database above to find and add carriers.</p>
            </div>
          ) : (
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
              {myCarriers.map(c => (
                <CarrierCard
                  key={c.id}
                  carrier={c}
                  saved
                  selected={selected?.id === c.id || (!!c.dot && selected?.dot === c.dot)}
                  onSelect={handleSelect}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Right: Detail panel (slide in) ── */}
      <div className={`flex-none transition-all duration-200 overflow-hidden
        ${selected ? "w-[340px] opacity-100" : "w-0 opacity-0 pointer-events-none"}`}>
        {selected && (
          <div className="w-[340px] h-full">
            <div className="bg-card border border-border rounded-lg overflow-hidden flex flex-col"
              style={{ maxHeight: "calc(100vh - 120px)", position: "sticky", top: "20px" }}>
              <DetailPanel
                carrier={selectedCarrierObj}
                onClose={() => setSelected(null)}
                onSave={handleSave}
                onRemove={handleRemove}
                isSaved={isSaved}
                saving={saving}
                removing={removing}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function BrokerCarriers() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Carriers">
          <CarriersContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
