import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "wouter";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth, useHvAuth } from "./broker-shell";
import { SmsMessenger } from "@/components/broker/SmsMessenger";
import { CommStats } from "@/components/broker/CommStats";
import { EmailMessenger } from "@/components/broker/EmailMessenger";
import { LeadTasksList } from "@/components/broker/LeadTasksList";
import { TintBadge } from "@/components/tint-badge";
import { DialerTrigger } from "@/components/floating-dialer";
import { formatTtl, ttlColorClass } from "@/lib/format-time";
import { RouteMap } from "@/components/route-map";

const SAMPLE_INSURANCE_QUOTE = 60; // Static sample price until live Tint quote API is wired in

function TintInfoModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" data-testid="modal-tint-info">
      <div className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="text-lg font-bold text-foreground">Why offer cargo insurance?</h3>
            <p className="text-xs text-muted-foreground mt-0.5">A small premium that protects the customer's vehicles in transit.</p>
          </div>
          <button onClick={onClose} aria-label="Close" data-testid="button-close-tint-info"
            className="text-muted-foreground hover:text-foreground transition-colors text-xl leading-none">×</button>
        </div>

        <div className="flex items-center justify-center my-3"><TintBadge size="lg" /></div>

        <ul className="space-y-2.5 text-sm text-foreground my-4">
          {[
            { t: "Bumper-to-bumper coverage", d: "Protects each vehicle's full declared value during pickup, transit, and delivery." },
            { t: "No deductible", d: "Customer is made whole on covered claims with no out-of-pocket expense." },
            { t: "Fast claim handling", d: "Tint manages the claim end-to-end so you don't get stuck in the middle." },
            { t: "Earn extra margin", d: "Mark up the premium and keep the difference on every booking that adds insurance." },
          ].map(b => (
            <li key={b.t} className="flex items-start gap-2.5">
              <span className="mt-0.5 text-emerald-400 flex-shrink-0">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
              </span>
              <div>
                <div className="font-semibold text-sm text-foreground">{b.t}</div>
                <div className="text-xs text-muted-foreground">{b.d}</div>
              </div>
            </li>
          ))}
        </ul>

        <a href="https://www.tint.ai/industries/transportation-logistics/trustedtransport"
          target="_blank" rel="noopener noreferrer"
          data-testid="link-tint-readmore"
          className="block w-full text-center py-2.5 bg-yellow-300 hover:bg-yellow-400 text-black font-bold rounded-lg text-sm transition-colors">
          Read more about Trusted Transport →
        </a>
      </div>
    </div>
  );
}

function InsuranceCard({ leadId, lead, onSaved }: { leadId: number; lead: any; onSaved: () => void }) {
  // Sample fixed quote until the real Tint API is wired in. The broker can still
  // mark up the sell price and add the coverage to the deal.
  const cost = lead.insurance_quote_amount != null ? Number(lead.insurance_quote_amount) : SAMPLE_INSURANCE_QUOTE;
  const initialSold = lead.insurance_sold_amount != null ? Number(lead.insurance_sold_amount) : cost;
  const [added, setAdded] = useState<boolean>(!!lead.insurance_added);
  const [sold, setSold] = useState<string>(String(initialSold));
  const [busy, setBusy] = useState<boolean>(false);
  const [err, setErr] = useState<string>("");
  const [showInfo, setShowInfo] = useState<boolean>(false);

  const save = async (nextAdded: boolean) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/hv/leads/${leadId}/insurance`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ added: nextAdded, sold_amount: nextAdded ? Number(sold || 0) : null }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Could not save");
      setAdded(nextAdded);
      onSaved();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const margin = Number(sold) > 0 ? Number(sold) - cost : 0;
  const sellValid = Number(sold) >= cost;

  return (
    <>
      <Section title="Cargo Insurance" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" /></svg>}>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Optional cargo coverage you can add to this deal.</p>
            <TintBadge />
          </div>

          <div className="bg-muted/40 rounded-lg p-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Cost (your premium)</span>
              <span className="text-foreground font-semibold" data-testid="text-insurance-cost">${cost.toFixed(2)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Sell to customer</span>
              <input type="number" value={sold} min={cost} step="0.01"
                onChange={e => setSold(e.target.value)}
                data-testid="input-insurance-sold"
                className="w-24 px-2 py-1 bg-muted border border-border rounded text-foreground text-xs text-right focus:outline-none focus:border-orange-500" />
            </div>
            <div className="flex justify-between border-t border-border pt-1.5 font-bold">
              <span className="text-foreground">Your margin</span>
              <span className={margin >= 0 ? "text-emerald-400" : "text-red-400"} data-testid="text-insurance-margin">${margin.toFixed(2)}</span>
            </div>
          </div>

          {err && <div className="text-xs text-red-400" data-testid="text-insurance-error">{err}</div>}

          <div className="flex gap-2">
            <button onClick={() => setShowInfo(true)} type="button"
              data-testid="button-insurance-info"
              className="flex-1 py-2 bg-muted hover:bg-muted/80 border border-border text-foreground font-semibold rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" /></svg>
              Information
            </button>
            {added ? (
              <button onClick={() => save(false)} disabled={busy}
                data-testid="button-remove-insurance"
                className="flex-1 py-2 bg-muted hover:bg-muted border border-red-500/30 text-red-400 font-semibold rounded-lg text-xs transition-colors">
                {busy ? "…" : "Remove from Deal"}
              </button>
            ) : (
              <button onClick={() => save(true)} disabled={busy || !sellValid}
                data-testid="button-add-insurance"
                className="flex-1 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold rounded-lg text-xs transition-colors">
                {busy ? "…" : "Add to Deal"}
              </button>
            )}
          </div>

          {added && <div className="text-[11px] text-emerald-400 text-center" data-testid="text-insurance-added">✓ Insurance is part of this deal — appears on the booking & PDF.</div>}
        </div>
      </Section>

      {showInfo && <TintInfoModal onClose={() => setShowInfo(false)} />}
    </>
  );
}

interface Vehicle { id: number; year?: string; make?: string; model?: string; vin?: string; operable?: boolean; size?: string; carrier_cost?: string; broker_fee?: string; total_price?: string; order_created?: boolean; }
interface Activity { id: number; type: string; content?: string; created_by?: string; created_at: string; }
interface PaymentEntry { id: string; method: "credit_card" | "zelle" | "cash" | "check" | "wire"; amount: string; processing_fee: boolean; fee_percent: string; reference: string; card_type?: string; card_last4?: string; zelle_handle?: string; }
interface Lead { id: number; quote_id: string; name?: string; email?: string; phone?: string; pickup_address?: string; pickup_city?: string; pickup_state?: string; pickup_zip?: string; pickup_contact_name?: string; pickup_contact_phone?: string; dropoff_address?: string; dropoff_city?: string; dropoff_state?: string; dropoff_zip?: string; dropoff_contact_name?: string; dropoff_contact_phone?: string; ship_date?: string; status: string; kanban_status: string; assigned_to?: string; assignee_name?: string; notes?: string; payment_type?: string; payment_data?: string; payment_terms?: string; carrier_cost?: string; broker_fee?: string; total_price?: string; source?: string; created_at: string; signed_at?: string; converted_at?: string; booking_pdf_path?: string; insurance_added?: boolean; insurance_quote_amount?: string | number | null; insurance_sold_amount?: string | number | null; first_outreach_at?: string | null; first_outreach_type?: string | null; ttl_seconds?: number | null; lost_reason?: string | null; vehicles: Vehicle[]; activities: Activity[]; }

type DraftLead = Partial<Omit<Lead, "vehicles" | "activities">>;

const STATUSES = ["new", "contacted", "booked", "dispatched"];
const KANBAN_STATUSES = ["new_leads", "no_answer", "quoted", "in_progress", "booked"];
const PAYMENT_TYPES = ["full", "deposit_cod", "deposit_pickup_cod", "full_cod"];
const PAYMENT_LABELS: Record<string, string> = { full: "Full Payment on Order", deposit_cod: "Deposit + COD", deposit_pickup_cod: "Deposit on Pickup + COD", full_cod: "Full COD" };
const STATUS_COLORS: Record<string, string> = { new: "bg-blue-500/15 text-blue-400", contacted: "bg-yellow-500/15 text-yellow-400", booked: "bg-emerald-500/15 text-emerald-400", dispatched: "bg-purple-500/15 text-purple-400" };
const METHOD_LABELS: Record<string, string> = { credit_card: "Credit Card", zelle: "Zelle", cash: "Cash", check: "Check", wire: "Wire Transfer" };
const METHOD_ICONS: Record<string, string> = { credit_card: "💳", zelle: "⚡", cash: "💵", check: "📄", wire: "🏦" };
const ACTIVITY_ICONS: Record<string, React.ReactNode> = {
  call: <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" /></svg>,
  sms: <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" /></svg>,
  email: <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" /></svg>,
  note: <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" /></svg>,
};

function LabeledInput({ label, value, onChange, type = "text", placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500 transition-colors" />
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="flex items-center gap-2.5 px-5 py-3.5 border-b border-border bg-card/80">
        {icon && <div className="text-orange-400">{icon}</div>}
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function UnsavedModal({ onSave, onDiscard, onCancel }: { onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-[200] bg-black/70 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-sm shadow-2xl">
        <div className="p-6">
          <div className="w-10 h-10 bg-orange-500/15 rounded-full flex items-center justify-center mb-4">
            <svg className="w-5 h-5 text-orange-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
          </div>
          <h3 className="text-base font-bold text-foreground mb-1">Unsaved Changes</h3>
          <p className="text-sm text-muted-foreground mb-6">You have unsaved changes. Save before leaving?</p>
          <div className="flex gap-3">
            <button onClick={onCancel} className="flex-1 py-2.5 bg-muted hover:bg-muted border border-border text-foreground font-semibold rounded-lg text-sm transition-colors">Stay</button>
            <button onClick={onDiscard} className="flex-1 py-2.5 bg-muted hover:bg-muted border border-red-500/30 text-red-400 font-semibold rounded-lg text-sm transition-colors">No, Leave</button>
            <button onClick={onSave} className="flex-1 py-2.5 bg-orange-500 hover:bg-orange-600 text-foreground font-bold rounded-lg text-sm transition-colors">Yes, Save</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function VehicleRow({ v, onUpdate, onDelete }: { v: Vehicle; onUpdate: (v: Vehicle) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ year: v.year || "", make: v.make || "", model: v.model || "", vin: v.vin || "", operable: v.operable !== false, size: v.size || "", carrier_cost: v.carrier_cost || "", broker_fee: v.broker_fee || "" });
  const set = (k: string) => (val: string) => setForm(f => ({ ...f, [k]: val }));
  const save = async () => {
    const r = await fetch(`/api/hv/leads/${v.id}/vehicles/${v.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    if (r.ok) { onUpdate(await r.json()); setEditing(false); }
  };
  if (!editing) return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-b border-border/50 last:border-0">
      <div className="flex-1">
        <div className="text-sm font-semibold text-foreground">{[v.year, v.make, v.model].filter(Boolean).join(" ") || "Unknown Vehicle"}</div>
        <div className="flex items-center gap-3 mt-0.5">
          {v.vin && <span className="text-[10px] text-muted-foreground font-mono">{v.vin}</span>}
          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${v.operable !== false ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}`}>{v.operable !== false ? "Operable" : "Inoperable"}</span>
        </div>
      </div>
      {v.total_price && <div className="text-sm font-bold text-emerald-400">${parseFloat(v.total_price).toLocaleString()}</div>}
      <div className="flex gap-1">
        <button onClick={() => setEditing(true)} className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-colors"><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" /></svg></button>
        <button onClick={onDelete} className="p-1.5 text-muted-foreground hover:text-red-400 hover:bg-muted rounded transition-colors"><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" /></svg></button>
      </div>
    </div>
  );
  return (
    <div className="border border-border rounded-xl p-4 space-y-3 my-2">
      <div className="grid grid-cols-3 gap-2">
        <LabeledInput label="Year" value={form.year} onChange={set("year")} />
        <LabeledInput label="Make" value={form.make} onChange={set("make")} />
        <LabeledInput label="Model" value={form.model} onChange={set("model")} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LabeledInput label="VIN" value={form.vin} onChange={set("vin")} />
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Operability</label>
          <select value={form.operable ? "true" : "false"} onChange={e => setForm(f => ({ ...f, operable: e.target.value === "true" }))} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
            <option value="true">Operable</option><option value="false">Inoperable</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LabeledInput label="Carrier Cost ($)" value={form.carrier_cost} onChange={set("carrier_cost")} type="number" />
        <LabeledInput label="Broker Fee ($)" value={form.broker_fee} onChange={set("broker_fee")} type="number" />
      </div>
      <div className="flex justify-end gap-2">
        <button onClick={() => setEditing(false)} className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">Cancel</button>
        <button onClick={save} className="px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-foreground text-xs font-bold rounded-lg transition-colors">Save Vehicle</button>
      </div>
    </div>
  );
}

function VehicleEstimator({ vehicle, index, onUseEstimate }: { vehicle: Vehicle; index: number; onUseEstimate: (cost: string, fee: string) => void }) {
  const [estCost, setEstCost] = useState(vehicle.carrier_cost || "750");
  const [estFee, setEstFee] = useState(vehicle.broker_fee || "150");
  const label = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || `Vehicle ${index + 1}`;
  const total = (parseFloat(estCost) || 0) + (parseFloat(estFee) || 0);
  return (
    <div className="bg-muted/60 border border-border/50 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-bold text-foreground">{label}</div>
          <div className="text-[10px] text-orange-400 mt-0.5">Estimated Carrier Price</div>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold text-emerald-400">${total.toLocaleString()}</div>
          <div className="text-[10px] text-muted-foreground">estimated total</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] text-muted-foreground mb-1">Carrier Cost ($)</label>
          <input type="number" value={estCost} onChange={e => setEstCost(e.target.value)}
            className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
        </div>
        <div>
          <label className="block text-[10px] text-muted-foreground mb-1">Broker Fee ($)</label>
          <input type="number" value={estFee} onChange={e => setEstFee(e.target.value)}
            className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
        </div>
      </div>
      <button onClick={() => onUseEstimate(estCost, estFee)}
        className="w-full py-1.5 bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 text-orange-400 text-xs font-semibold rounded-lg transition-colors">
        Use This Estimate →
      </button>
    </div>
  );
}

function PaymentMethodRow({ entry, onUpdate, onDelete }: { entry: PaymentEntry; onUpdate: (e: PaymentEntry) => void; onDelete: () => void }) {
  const amt = parseFloat(entry.amount) || 0;
  const feeRate = parseFloat(entry.fee_percent) || 2.9;
  const feeAmt = entry.processing_fee ? (amt * feeRate / 100 + 0.30) : 0;
  const charged = amt + feeAmt;

  return (
    <div className="bg-muted/50 border border-border rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-lg">{METHOD_ICONS[entry.method]}</span>
          <select value={entry.method} onChange={e => onUpdate({ ...entry, method: e.target.value as PaymentEntry["method"] })}
            className="px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-xs font-semibold focus:outline-none focus:border-orange-500">
            {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <button onClick={onDelete} className="p-1.5 text-muted-foreground hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] text-muted-foreground mb-1">Amount ($)</label>
          <input type="number" value={entry.amount} onChange={e => onUpdate({ ...entry, amount: e.target.value })}
            placeholder="0.00" className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
        </div>
        <div>
          <label className="block text-[10px] text-muted-foreground mb-1">Reference / Note</label>
          <input type="text" value={entry.reference} onChange={e => onUpdate({ ...entry, reference: e.target.value })}
            placeholder="e.g. txn#123" className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
        </div>
      </div>

      {entry.method === "credit_card" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] text-muted-foreground mb-1">Card Type</label>
            <select value={entry.card_type || ""} onChange={e => onUpdate({ ...entry, card_type: e.target.value })}
              className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500">
              <option value="">Select…</option>
              <option>Visa</option><option>Mastercard</option><option>Amex</option><option>Discover</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-muted-foreground mb-1">Last 4 Digits</label>
            <input type="text" maxLength={4} value={entry.card_last4 || ""} onChange={e => onUpdate({ ...entry, card_last4: e.target.value.replace(/\D/g, "") })}
              placeholder="••••" className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500 tracking-widest" />
          </div>
        </div>
      )}

      {entry.method === "zelle" && (
        <div>
          <label className="block text-[10px] text-muted-foreground mb-1">Zelle Phone / Email</label>
          <input type="text" value={entry.zelle_handle || ""} onChange={e => onUpdate({ ...entry, zelle_handle: e.target.value })}
            placeholder="phone or email" className="w-full px-2.5 py-1.5 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
        </div>
      )}

      {entry.method === "credit_card" && (
        <div className="border-t border-border/50 pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 cursor-pointer">
              <div onClick={() => onUpdate({ ...entry, processing_fee: !entry.processing_fee })}
                className={`w-8 h-4 rounded-full transition-colors relative ${entry.processing_fee ? "bg-orange-500" : "bg-muted"}`}>
                <div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all ${entry.processing_fee ? "left-4.5 translate-x-0.5" : "left-0.5"}`} />
              </div>
              <span className="text-xs text-muted-foreground">Add Processing Fee</span>
            </label>
            {entry.processing_fee && (
              <div className="flex items-center gap-1">
                <input type="number" value={entry.fee_percent} onChange={e => onUpdate({ ...entry, fee_percent: e.target.value })}
                  className="w-14 px-2 py-1 bg-muted border border-border rounded text-foreground text-xs focus:outline-none focus:border-orange-500" />
                <span className="text-xs text-muted-foreground">% + $0.30</span>
              </div>
            )}
          </div>
          {entry.processing_fee && amt > 0 && (
            <div className="bg-muted rounded-lg p-2.5 text-xs space-y-1">
              <div className="flex justify-between text-muted-foreground"><span>Base amount</span><span>${amt.toFixed(2)}</span></div>
              <div className="flex justify-between text-orange-400"><span>Processing fee ({feeRate}% + $0.30)</span><span>+ ${feeAmt.toFixed(2)}</span></div>
              <div className="flex justify-between font-bold text-foreground border-t border-border pt-1"><span>Total charged to card</span><span>${charged.toFixed(2)}</span></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const RS_PAYMENT_TERMS = [
  { key: "on_delivery", label: "On Delivery" },
  { key: "quick_pay", label: "Quick Pay (1-2 days)" },
  { key: "net_15", label: "Net 15" },
  { key: "net_30", label: "Net 30" },
];
const RS_PAYMENT_METHODS = [
  { key: "cod", label: "COD" },
  { key: "ach", label: "ACH" },
  { key: "check", label: "Check" },
  { key: "wire", label: "Wire" },
  { key: "roadsync", label: "RoadSync" },
];

interface RSBid { id: number; proposed_amount?: string; proposed_payment_terms?: string; notes?: string; status: string; bid_type?: string; created_at: string; carrier_name?: string; mc_number?: string; dot_number?: string; carrier_email?: string; carrier_phone?: string; }
interface RSPost { id: number; status: string; total_amount?: string; payment_terms?: string; payment_method?: string; notes?: string; pickup_date?: string; dropoff_date?: string; posted_at: string; target?: "ratescout" | "loadboard"; }

function LeadRateScoutSection({ leadId, defaultAmount, defaultPickup }: { leadId: number; defaultAmount?: string; defaultPickup?: string }) {
  const [post, setPost] = useState<RSPost | null>(null);
  const [bids, setBids] = useState<RSBid[]>([]);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState(defaultAmount || "");
  const [terms, setTerms] = useState("on_delivery");
  const [method, setMethod] = useState("cod");
  const [notes, setNotes] = useState("");
  const [pickupDate, setPickupDate] = useState(defaultPickup ? defaultPickup.slice(0, 10) : "");
  const [dropoffDate, setDropoffDate] = useState("");
  const [busy, setBusy] = useState<null | "ratescout" | "loadboard">(null);
  const [bidBusy, setBidBusy] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch(`/api/hv/leads/${leadId}/post`);
    if (r.ok) {
      const d = await r.json();
      setPost(d.load_post);
      setBids(d.bids || []);
    }
    setLoading(false);
  }, [leadId]);

  useEffect(() => { load(); }, [load]);

  const submit = async (target: "ratescout" | "loadboard") => {
    setBusy(target); setErr("");
    const r = await fetch(`/api/hv/leads/${leadId}/post`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ total_amount: amount, payment_terms: terms, payment_method: method, notes, pickup_date: pickupDate || null, dropoff_date: dropoffDate || null, target }),
    });
    if (!r.ok) { setErr((await r.json()).error || "Failed"); setBusy(null); return; }
    await load();
    setBusy(null);
  };

  const cancel = async () => {
    const label = post?.target === "loadboard" ? "Load Board" : "RateScout";
    if (!confirm(`Cancel this ${label} post? Bids will stop coming in.`)) return;
    setBusy("ratescout");
    await fetch(`/api/hv/leads/${leadId}/post/cancel`, { method: "POST" });
    await load();
    setBusy(null);
  };

  const decideBid = async (bidId: number, status: "accepted" | "rejected") => {
    setBidBusy(bidId); setErr("");
    const r = await fetch(`/api/hv/loadboard/bids/${bidId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!r.ok) { setErr((await r.json()).error || "Failed"); setBidBusy(null); return; }
    await load();
    setBidBusy(null);
  };

  const isPosted = post && post.status === "active";
  const askPrice = parseFloat(post?.total_amount || amount || "0");
  const proposed = bids.filter(b => b.status === "pending").map(b => parseFloat(b.proposed_amount || "0")).filter(n => n > 0).sort((a, b) => a - b);
  const lo = proposed[0];
  const hi = proposed[proposed.length - 1];
  const median = proposed.length ? proposed[Math.floor(proposed.length / 2)] : undefined;

  if (loading) return <div className="text-xs text-muted-foreground py-4">Loading…</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 bg-orange-500/5 border border-orange-500/20 rounded-xl p-4">
        <div className="w-9 h-9 bg-orange-500/15 rounded-lg flex items-center justify-center flex-shrink-0">
          <svg className="w-5 h-5 text-orange-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" /></svg>
        </div>
        <div className="flex-1">
          <div className="text-sm font-bold text-foreground mb-1">Test the market — or post it for real</div>
          <div className="text-xs text-muted-foreground leading-relaxed"><span className="font-semibold text-foreground">RateScout</span> posts this lane anonymously to gauge what carriers will actually run it for before you quote. <span className="font-semibold text-foreground">Load Board</span> posts it openly under your company so carriers can book it now.</div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center" data-testid="ratescout-stats-lead">
        <div className="bg-muted/40 rounded-lg p-3"><div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Low Bid</div><div className="text-sm font-bold text-foreground" data-testid="text-low-bid">{lo ? `$${lo.toLocaleString()}` : "—"}</div></div>
        <div className="bg-muted/40 rounded-lg p-3"><div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Median</div><div className="text-sm font-bold text-foreground" data-testid="text-median-bid">{median ? `$${median.toLocaleString()}` : "—"}</div></div>
        <div className="bg-muted/40 rounded-lg p-3"><div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">High Bid</div><div className="text-sm font-bold text-foreground" data-testid="text-high-bid">{hi ? `$${hi.toLocaleString()}` : "—"}</div></div>
      </div>

      {err && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs px-3 py-2 rounded-lg">{err}</div>}

      {isPosted ? (
        <>
          <div className="flex items-start gap-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-3">
            <div className="flex-1">
              <div className="text-xs font-bold text-emerald-400 mb-1">LIVE on {post!.target === "loadboard" ? "Load Board" : "RateScout"}</div>
              <div className="text-[11px] text-muted-foreground">Asking ${parseFloat(post!.total_amount || "0").toLocaleString()} · {RS_PAYMENT_TERMS.find(t => t.key === post!.payment_terms)?.label} · Posted {format(parseISO(post!.posted_at), "MMM d, h:mm a")}</div>
            </div>
            <button data-testid="button-cancel-ratescout" onClick={cancel} disabled={busy !== null}
              className="px-3 py-1.5 bg-muted hover:bg-muted/70 border border-border text-foreground text-[11px] font-bold rounded-lg transition-colors disabled:opacity-50">Cancel Post</button>
          </div>

          <div>
            <div className="text-sm font-bold text-foreground mb-2">Incoming Bids <span className="ml-2 text-xs font-semibold text-muted-foreground">{bids.length} total</span></div>
            {bids.length === 0 ? (
              <div className="text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-4 py-6 text-center">No bids yet — your post is live. Refresh in a few minutes.</div>
            ) : (
              <div className="space-y-2">
                {bids.map(b => {
                  const amt = parseFloat(b.proposed_amount || "0");
                  const delta = askPrice ? Math.round(((amt - askPrice) / askPrice) * 100) : 0;
                  return (
                    <div key={b.id} className="bg-muted/40 border border-border rounded-lg p-3" data-testid={`row-bid-${b.id}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-foreground truncate">{b.carrier_name || "Unknown carrier"}</span>
                            {b.mc_number && <span className="text-[10px] font-semibold text-muted-foreground">MC {b.mc_number}</span>}
                            {b.bid_type === "counter" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/25">COUNTER</span>}
                            {b.status === "accepted" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">ACCEPTED</span>}
                            {b.status === "rejected" && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/25">REJECTED</span>}
                          </div>
                          {b.notes && <div className="mt-1 text-[11px] text-muted-foreground italic">"{b.notes}"</div>}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <div className="text-base font-bold text-foreground">${amt.toLocaleString()}</div>
                          {askPrice > 0 && <div className={`text-[10px] font-bold ${delta > 0 ? "text-red-400" : delta < 0 ? "text-emerald-400" : "text-muted-foreground"}`}>{delta > 0 ? "+" : ""}{delta}% vs ask</div>}
                        </div>
                      </div>
                      {b.status === "pending" && (
                        <div className="mt-2 flex items-center gap-2">
                          <button data-testid={`button-accept-bid-${b.id}`} onClick={() => decideBid(b.id, "accepted")} disabled={bidBusy === b.id}
                            className="px-3 py-1 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] font-bold rounded-lg transition-colors">Accept</button>
                          <button data-testid={`button-reject-bid-${b.id}`} onClick={() => decideBid(b.id, "rejected")} disabled={bidBusy === b.id}
                            className="px-3 py-1 bg-muted hover:bg-muted/70 border border-border disabled:opacity-50 text-foreground text-[11px] font-bold rounded-lg transition-colors">Reject</button>
                          <span className="text-[10px] text-muted-foreground ml-auto">{format(parseISO(b.created_at), "MMM d, h:mm a")}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1.5">Asking Carrier Pay ($)</label>
              <input data-testid="input-ratescout-amount" type="number" value={amount} onChange={e => setAmount(e.target.value)}
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="0.00" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1.5">Pickup</label>
                <input data-testid="input-ratescout-pickup" type="date" value={pickupDate} onChange={e => setPickupDate(e.target.value)}
                  className="w-full px-2 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1.5">Drop-off</label>
                <input data-testid="input-ratescout-dropoff" type="date" value={dropoffDate} onChange={e => setDropoffDate(e.target.value)}
                  className="w-full px-2 py-2 bg-muted border border-border rounded-lg text-foreground text-xs focus:outline-none focus:border-orange-500" />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-muted-foreground mb-1.5">Payment Terms</label>
            <div className="flex flex-wrap gap-1.5">
              {RS_PAYMENT_TERMS.map(t => (
                <button key={t.key} onClick={() => setTerms(t.key)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${terms === t.key ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-muted-foreground hover:border-border"}`}>{t.label}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-muted-foreground mb-1.5">Payment Method</label>
            <div className="flex flex-wrap gap-1.5">
              {RS_PAYMENT_METHODS.map(m => (
                <button key={m.key} onClick={() => setMethod(m.key)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${method === m.key ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-muted-foreground hover:border-border"}`}>{m.label}</button>
              ))}
            </div>
          </div>
          <div className="space-y-2.5">
            <button data-testid="button-post-ratescout" onClick={() => submit("ratescout")} disabled={busy !== null || !amount}
              className="w-full py-4 bg-orange-500 hover:bg-orange-600 active:bg-orange-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-xl text-[15px] flex items-center justify-center gap-2.5 shadow-[0_4px_14px_-2px_rgba(255,102,51,0.35)] hover:shadow-[0_6px_18px_-2px_rgba(255,102,51,0.45)] transition-all">
              {busy === "ratescout" ? <><div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />Posting…</> : <>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" /></svg>
                Post to RateScout
              </>}
            </button>
            <button data-testid="button-post-loadboard" onClick={() => submit("loadboard")} disabled={busy !== null || !amount}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-xl text-[15px] flex items-center justify-center gap-2.5 shadow-[0_4px_14px_-2px_rgba(5,150,105,0.35)] hover:shadow-[0_6px_18px_-2px_rgba(5,150,105,0.45)] transition-all">
              {busy === "loadboard" ? <><div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />Posting…</> : <>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" /></svg>
                Post to Load Board
              </>}
            </button>
          </div>
          <div className="text-[10px] text-muted-foreground text-center"><span className="font-semibold text-foreground">RateScout</span>: anonymous, for pricing intel · <span className="font-semibold text-foreground">Load Board</span>: open under your company, for booking</div>
        </>
      )}
    </div>
  );
}

function LeadDetailContent() {
  const { id } = useParams<{ id: string }>();
  const { user } = useHvAuth();
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<DraftLead>({});
  const [isDirty, setIsDirty] = useState(false);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  const [pendingNavUrl, setPendingNavUrl] = useState<string | null>(null);
  const [activityContent, setActivityContent] = useState("");
  const [activityType, setActivityType] = useState("note");
  const [users, setUsers] = useState<any[]>([]);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [newVehicle, setNewVehicle] = useState({ year: "", make: "", model: "", vin: "", operable: true, size: "", carrier_cost: "", broker_fee: "" });
  const [paymentEntries, setPaymentEntries] = useState<PaymentEntry[]>([]);
  const [converting, setConverting] = useState(false);
  const [showSendBookingModal, setShowSendBookingModal] = useState(false);
  const [showLostReasonModal, setShowLostReasonModal] = useState(false);
  const [lostReasonDraft, setLostReasonDraft] = useState("");
  const [savingLost, setSavingLost] = useState(false);
  const isDirtyRef = useRef(false);

  const confirmLost = async () => {
    setSavingLost(true);
    try {
      await quickUpdate({ status: "lost", lost_reason: lostReasonDraft.trim() || null } as any);
      setShowLostReasonModal(false);
      setLostReasonDraft("");
    } finally { setSavingLost(false); }
  };

  const load = useCallback(async () => {
    const r = await fetch(`/api/hv/leads/${id}`);
    if (r.ok) {
      const data = await r.json();
      setLead(data);
      setDraft({ ...data });
      if (data.payment_data) {
        try { setPaymentEntries(JSON.parse(data.payment_data)); } catch { }
      }
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
    fetch("/api/hv/users").then(r => r.json()).then(setUsers).catch(() => {});
  }, [load]);

  useEffect(() => {
    isDirtyRef.current = isDirty;
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirtyRef.current) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const setField = (key: keyof DraftLead) => (value: string) => {
    setDraft(d => ({ ...d, [key]: value }));
    setIsDirty(true);
  };

  const navigate = (url: string) => {
    if (isDirty) { setPendingNavUrl(url); setShowUnsavedModal(true); }
    else { window.location.href = url; }
  };

  const quickUpdate = async (changes: Partial<Lead>) => {
    if (!lead) return;
    const r = await fetch(`/api/hv/leads/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) });
    if (r.ok) setLead(l => l ? { ...l, ...(changes as any) } : l);
  };

  const saveAll = async () => {
    if (!lead) return;
    setSaving(true);
    const payload = { ...draft, payment_data: JSON.stringify(paymentEntries) };
    const r = await fetch(`/api/hv/leads/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (r.ok) {
      const updated = await r.json();
      setLead(l => l ? { ...l, ...updated } : l);
      setIsDirty(false);
    }
    setSaving(false);
  };

  const handleModalSave = async () => {
    await saveAll();
    setShowUnsavedModal(false);
    if (pendingNavUrl) window.location.href = pendingNavUrl;
  };

  const handleModalDiscard = () => {
    setIsDirty(false);
    setShowUnsavedModal(false);
    if (pendingNavUrl) window.location.href = pendingNavUrl;
  };

  const addActivity = async () => {
    if (!activityContent.trim()) return;
    const r = await fetch(`/api/hv/leads/${id}/activities`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: activityType, content: activityContent }) });
    if (r.ok) { const a = await r.json(); setLead(l => l ? { ...l, activities: [a, ...l.activities] } : l); setActivityContent(""); }
  };

  const addVehicle = async () => {
    const r = await fetch(`/api/hv/leads/${id}/vehicles`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newVehicle) });
    if (r.ok) { const v = await r.json(); setLead(l => l ? { ...l, vehicles: [...l.vehicles, v] } : l); setShowAddVehicle(false); setNewVehicle({ year: "", make: "", model: "", vin: "", operable: true, size: "", carrier_cost: "", broker_fee: "" }); }
  };

  const deleteVehicle = async (vid: number) => {
    await fetch(`/api/hv/leads/${id}/vehicles/${vid}`, { method: "DELETE" });
    setLead(l => l ? { ...l, vehicles: l.vehicles.filter(v => v.id !== vid) } : l);
  };

  const convertToOrder = async () => {
    if (!lead) return;
    if (isDirty) {
      const ok = confirm("You have unsaved changes. Save them before converting?");
      if (ok) await saveAll();
    }
    setConverting(true);
    const r = await fetch(`/api/hv/leads/${id}/convert`, { method: "POST" });
    const d = await r.json();
    setConverting(false);
    if (r.status === 409 && d.orderId) {
      window.location.href = `/broker/orders/${d.orderId}`;
      return;
    }
    if (!r.ok) { alert(d.error || "Failed to convert"); return; }
    window.location.href = `/broker/orders/${d.id}`;
  };

  const addPaymentEntry = () => {
    const entry: PaymentEntry = { id: crypto.randomUUID(), method: "credit_card", amount: "", processing_fee: false, fee_percent: "2.9", reference: "" };
    setPaymentEntries(p => [...p, entry]);
    setIsDirty(true);
  };

  const updatePaymentEntry = (updated: PaymentEntry) => {
    setPaymentEntries(p => p.map(e => e.id === updated.id ? updated : e));
    setIsDirty(true);
  };

  const deletePaymentEntry = (entryId: string) => {
    setPaymentEntries(p => p.filter(e => e.id !== entryId));
    setIsDirty(true);
  };

  if (loading) return <div className="flex justify-center py-20"><div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" /></div>;
  if (!lead) return <div className="text-center py-20 text-muted-foreground">Lead not found</div>;

  const totalCarrierCost = lead.vehicles.reduce((sum, v) => sum + parseFloat(v.carrier_cost || "0"), 0);
  const totalBrokerFee = lead.vehicles.reduce((sum, v) => sum + parseFloat(v.broker_fee || "0"), 0);
  const totalVehiclePrice = totalCarrierCost + totalBrokerFee;
  const overrideTotal = parseFloat((draft.total_price as string) || "0") || 0;
  const quoteTotal = overrideTotal || totalVehiclePrice;
  const totalCollected = paymentEntries.reduce((sum, e) => {
    const amt = parseFloat(e.amount) || 0;
    const feeAmt = e.processing_fee && e.method === "credit_card" ? (amt * (parseFloat(e.fee_percent) || 2.9) / 100 + 0.30) : 0;
    return sum + amt + feeAmt;
  }, 0);
  const balanceDue = quoteTotal - totalCollected;

  const d = draft;

  return (
    <div className="max-w-6xl space-y-5">
      {showUnsavedModal && (
        <UnsavedModal
          onSave={handleModalSave}
          onDiscard={handleModalDiscard}
          onCancel={() => { setShowUnsavedModal(false); setPendingNavUrl(null); }}
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate("/broker/leads")} className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
          </button>
          <div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-orange-400 font-bold text-lg">{lead.quote_id}</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${STATUS_COLORS[lead.status] || "bg-muted text-muted-foreground"}`}>{lead.status}</span>
              {isDirty && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">Unsaved</span>}
            </div>
            <div className="text-muted-foreground text-sm mt-0.5 flex items-center gap-2 flex-wrap">
              <span>{lead.name || "Unnamed Lead"} · Created {format(parseISO(lead.created_at), "MMM d, yyyy")}</span>
              <span
                data-testid="badge-ttl"
                title={lead.first_outreach_at
                  ? `First ${lead.first_outreach_type || "contact"} at ${format(parseISO(lead.first_outreach_at), "MMM d, yyyy h:mm a")}`
                  : "No outreach yet — TTL stops when the first call, SMS, or email is logged"}
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border border-border bg-card uppercase tracking-wider ${ttlColorClass(lead.ttl_seconds)}`}
              >
                TTL · {lead.first_outreach_at ? formatTtl(lead.ttl_seconds) : "Pending"}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={lead.status} onChange={e => {
            const v = e.target.value;
            if (v === "lost") { setLostReasonDraft(lead.lost_reason || ""); setShowLostReasonModal(true); }
            else { quickUpdate({ status: v }); }
          }} data-testid="select-status" className="px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
            {STATUSES.map(s => <option key={s} value={s} className="capitalize">{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
          </select>
          <select value={lead.kanban_status} onChange={e => quickUpdate({ kanban_status: e.target.value })} className="px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
            {KANBAN_STATUSES.map(s => <option key={s} value={s}>{s.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())}</option>)}
          </select>
          <select value={lead.assigned_to || ""} onChange={e => quickUpdate({ assigned_to: e.target.value })} className="px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
            <option value="">Unassigned</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <button
            onClick={() => setShowSendBookingModal(true)}
            data-testid="button-send-booking-form"
            className="flex items-center gap-2 px-4 py-2 bg-card border border-orange-500/40 text-orange-400 hover:bg-orange-500/10 font-bold rounded-lg text-sm transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" /></svg>
            Send Booking Form
          </button>
          {isDirty && (
            <button onClick={saveAll} disabled={saving}
              className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-foreground font-bold rounded-lg text-sm transition-colors">
              {saving ? <><div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />Saving…</> : <>
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                Save Changes
              </>}
            </button>
          )}
        </div>
      </div>

      {showSendBookingModal && (
        <SendBookingFormModal
          leadId={lead.id}
          defaultEmail={lead.email || ""}
          defaultPhone={lead.phone || ""}
          customerName={lead.name || "Customer"}
          onClose={() => setShowSendBookingModal(false)}
          onSent={() => { setShowSendBookingModal(false); load(); }}
        />
      )}

      {showLostReasonModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => !savingLost && setShowLostReasonModal(false)}>
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <div>
              <h3 className="text-base font-semibold text-foreground">Mark Lead as Lost</h3>
              <p className="text-xs text-muted-foreground mt-1">Capture why this lead was lost so it shows up in reports.</p>
            </div>
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Common Reasons</label>
              <div className="flex flex-wrap gap-1.5">
                {["Price too high", "Timing", "Went with competitor", "No response", "Not qualified", "Booked elsewhere", "Other"].map(r => (
                  <button key={r} onClick={() => setLostReasonDraft(r)} data-testid={`lost-reason-${r.toLowerCase().replace(/\s+/g, "-")}`}
                    className={`px-2.5 py-1 text-[11px] rounded border ${lostReasonDraft === r ? "bg-orange-500 text-white border-orange-500" : "bg-muted text-foreground border-border hover:border-foreground/40"}`}>{r}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Reason / Notes</label>
              <textarea
                value={lostReasonDraft} onChange={e => setLostReasonDraft(e.target.value)} rows={3}
                placeholder="Why was this lead lost?" data-testid="textarea-lost-reason"
                className="w-full px-3 py-2 bg-muted border border-border rounded-md text-sm text-foreground focus:outline-none focus:border-foreground/40"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setShowLostReasonModal(false)} disabled={savingLost} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
              <button onClick={confirmLost} disabled={savingLost} data-testid="button-confirm-lost"
                className="px-4 py-1.5 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md disabled:opacity-50">
                {savingLost ? "Saving…" : "Mark as Lost"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-5">
        {/* ── Left column (main: lead/vehicle, deal structure, RateScout, activity) ── */}
        <div className="lg:col-span-2 space-y-5">

          {/* Communication Stats — calls / emails / texts */}
          <CommStats leadId={lead.id} refreshKey={lead.activities.length} />

          {/* Section 1: Lead & Vehicle Information */}
          <Section title="Lead & Vehicle Information" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>}>
            <div className="grid grid-cols-2 gap-4">
              <LabeledInput label="Customer Name" value={d.name || ""} onChange={setField("name")} />
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Phone</label>
                <div className="flex items-center gap-2">
                  <input type="text" value={d.phone || ""} onChange={e => setField("phone")(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500 transition-colors" />
                  {(d.phone || lead.phone) && (
                    <DialerTrigger
                      contactName={d.name || lead.name || "Customer"}
                      phone={d.phone || lead.phone}
                      leadId={lead.id}
                      size="md"
                    />
                  )}
                </div>
              </div>
              <LabeledInput label="Email" value={d.email || ""} onChange={setField("email")} type="email" />
              <LabeledInput label="Ship Date" value={d.ship_date ? format(parseISO(d.ship_date), "yyyy-MM-dd") : ""} onChange={setField("ship_date")} type="date" />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Pickup</div>
                <LabeledInput label="Address" value={d.pickup_address || ""} onChange={setField("pickup_address")} />
                <div className="grid grid-cols-2 gap-2">
                  <LabeledInput label="City" value={d.pickup_city || ""} onChange={setField("pickup_city")} />
                  <LabeledInput label="State" value={d.pickup_state || ""} onChange={setField("pickup_state")} />
                </div>
                <LabeledInput label="ZIP" value={d.pickup_zip || ""} onChange={setField("pickup_zip")} />
                <div className="grid grid-cols-2 gap-2">
                  <LabeledInput label="Contact Name" value={d.pickup_contact_name || ""} onChange={setField("pickup_contact_name")} />
                  <LabeledInput label="Contact Phone" value={d.pickup_contact_phone || ""} onChange={setField("pickup_contact_phone")} />
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Dropoff</div>
                <LabeledInput label="Address" value={d.dropoff_address || ""} onChange={setField("dropoff_address")} />
                <div className="grid grid-cols-2 gap-2">
                  <LabeledInput label="City" value={d.dropoff_city || ""} onChange={setField("dropoff_city")} />
                  <LabeledInput label="State" value={d.dropoff_state || ""} onChange={setField("dropoff_state")} />
                </div>
                <LabeledInput label="ZIP" value={d.dropoff_zip || ""} onChange={setField("dropoff_zip")} />
                <div className="grid grid-cols-2 gap-2">
                  <LabeledInput label="Contact Name" value={d.dropoff_contact_name || ""} onChange={setField("dropoff_contact_name")} />
                  <LabeledInput label="Contact Phone" value={d.dropoff_contact_phone || ""} onChange={setField("dropoff_contact_phone")} />
                </div>
              </div>
            </div>

            {/* Vehicles */}
            <div className="mt-5">
              <div className="flex items-center justify-between mb-3">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Vehicles ({lead.vehicles.length}/4)</div>
                {lead.vehicles.length < 4 && (
                  <button onClick={() => setShowAddVehicle(!showAddVehicle)} className="text-xs text-orange-400 hover:text-orange-300 font-semibold flex items-center gap-1">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                    Add Vehicle
                  </button>
                )}
              </div>
              {lead.vehicles.length === 0 && !showAddVehicle && <div className="text-muted-foreground text-sm text-center py-4">No vehicles yet</div>}
              {lead.vehicles.map(v => (
                <VehicleRow key={v.id} v={v}
                  onUpdate={updated => setLead(l => l ? { ...l, vehicles: l.vehicles.map(x => x.id === updated.id ? updated : x) } : l)}
                  onDelete={() => deleteVehicle(v.id)}
                />
              ))}
              {showAddVehicle && (
                <div className="border border-border rounded-xl p-4 mt-2 space-y-3">
                  <div className="text-xs font-bold text-muted-foreground uppercase">New Vehicle</div>
                  <div className="grid grid-cols-3 gap-2">
                    <LabeledInput label="Year" value={newVehicle.year} onChange={v => setNewVehicle(f => ({ ...f, year: v }))} />
                    <LabeledInput label="Make" value={newVehicle.make} onChange={v => setNewVehicle(f => ({ ...f, make: v }))} />
                    <LabeledInput label="Model" value={newVehicle.model} onChange={v => setNewVehicle(f => ({ ...f, model: v }))} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <LabeledInput label="VIN" value={newVehicle.vin} onChange={v => setNewVehicle(f => ({ ...f, vin: v }))} />
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Operability</label>
                      <select value={newVehicle.operable ? "true" : "false"} onChange={e => setNewVehicle(f => ({ ...f, operable: e.target.value === "true" }))} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500">
                        <option value="true">Operable</option><option value="false">Inoperable</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <LabeledInput label="Carrier Cost ($)" value={newVehicle.carrier_cost} onChange={v => setNewVehicle(f => ({ ...f, carrier_cost: v }))} type="number" />
                    <LabeledInput label="Broker Fee ($)" value={newVehicle.broker_fee} onChange={v => setNewVehicle(f => ({ ...f, broker_fee: v }))} type="number" />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setShowAddVehicle(false)} className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">Cancel</button>
                    <button onClick={addVehicle} className="px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-foreground text-xs font-bold rounded-lg transition-colors">Add Vehicle</button>
                  </div>
                </div>
              )}
            </div>
          </Section>

          {/* Section 2: Deal Structure (was "Payment & Order") */}
          <Section title="Deal Structure" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" /></svg>}>
            <div className="space-y-5">

              {/* Payment Structure */}
              <div>
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Payment Structure</div>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_TYPES.map(pt => (
                    <button key={pt} onClick={() => { setDraft(d2 => ({ ...d2, payment_type: pt })); setIsDirty(true); }}
                      data-testid={`button-payment-type-${pt}`}
                      className={`text-left px-3 py-2.5 rounded-lg text-xs font-medium border transition-colors leading-tight ${(d.payment_type || lead.payment_type) === pt ? "bg-orange-500/15 border-orange-500/40 text-orange-300" : "bg-muted border-border text-foreground hover:border-border"}`}>
                      {PAYMENT_LABELS[pt]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Payment Methods (Invoice entries) */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Payment Methods</div>
                  <button onClick={addPaymentEntry} data-testid="button-add-payment" className="flex items-center gap-1 text-xs text-orange-400 hover:text-orange-300 font-semibold">
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                    Add Payment
                  </button>
                </div>

                {paymentEntries.length === 0 && (
                  <div className="border border-dashed border-border rounded-xl p-4 text-center">
                    <div className="text-muted-foreground text-xs mb-2">No payments recorded yet</div>
                    <button onClick={addPaymentEntry} className="text-xs text-orange-400 hover:text-orange-300 font-semibold">+ Add first payment</button>
                  </div>
                )}

                <div className="space-y-3">
                  {paymentEntries.map(entry => (
                    <PaymentMethodRow key={entry.id} entry={entry} onUpdate={updatePaymentEntry} onDelete={() => deletePaymentEntry(entry.id)} />
                  ))}
                </div>
              </div>

              {/* Contract & Agreement */}
              <div className="border border-border/60 rounded-xl p-4 bg-muted/30">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Contract & Agreement</div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border uppercase">Pending</span>
                </div>
                <div className="text-xs text-muted-foreground">Contract is generated and signed once the lead is converted to an order. Send the booking link below to start the e-signature flow.</div>
              </div>

              {/* Invoice Summary */}
              <div className="bg-muted/50 border border-border/50 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Invoice Summary</div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Quote Total</span>
                  <span className="font-bold text-foreground" data-testid="text-quote-total">${quoteTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Total Collected</span>
                  <span className="font-bold text-emerald-400" data-testid="text-total-collected">${totalCollected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className={`flex justify-between text-sm font-bold border-t border-border pt-2.5 ${balanceDue > 0 ? "text-red-400" : balanceDue < 0 ? "text-amber-400" : "text-emerald-400"}`}>
                  <span>{balanceDue > 0 ? "Balance Due" : balanceDue < 0 ? "Overpaid" : "Paid in Full"}</span>
                  <span data-testid="text-balance-due">${Math.abs(balanceDue).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>

              {/* Actions */}
              <div className="space-y-2 border-t border-border pt-4">
                <button onClick={convertToOrder} disabled={converting} data-testid="button-convert-order"
                  className={`w-full py-3 font-bold rounded-xl text-sm transition-colors flex items-center justify-center gap-2 ${lead.status === "booked" ? "bg-muted hover:bg-muted text-foreground" : "bg-emerald-600 hover:bg-emerald-700 text-foreground"} disabled:opacity-60`}>
                  {converting
                    ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Converting…</>
                    : lead.status === "booked"
                      ? <><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" /></svg>View Order</>
                      : <><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>Convert to Order</>
                  }
                </button>
                <button onClick={() => setShowSendBookingModal(true)} data-testid="button-send-booking" className="w-full py-2.5 bg-muted hover:bg-accent border border-border text-foreground font-semibold rounded-xl text-sm transition-colors flex items-center justify-center gap-2">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" /></svg>
                  Send Booking Link
                </button>
              </div>
            </div>
          </Section>

          {/* Section 3: RateScout — open marketplace appraisal */}
          <Section title="RateScout" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" /></svg>}>
            <LeadRateScoutSection leadId={lead.id} defaultAmount={lead.total_price} defaultPickup={lead.ship_date} />
          </Section>

          {/* Section 4: Activity & Outreach */}
          <Section title="Activity & Outreach" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" /></svg>}>
            <div className="flex gap-2 mb-4">
              <select value={activityType} onChange={e => setActivityType(e.target.value)} className="px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" data-testid="select-activity-type">
                <option value="note">Note</option><option value="call">Call (manual)</option><option value="sms">SMS (manual)</option><option value="email">Email</option>
              </select>
              <input value={activityContent} onChange={e => setActivityContent(e.target.value)} onKeyDown={e => e.key === "Enter" && addActivity()} placeholder="Log an off-platform call, SMS, email, or note…" className="flex-1 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" data-testid="input-activity-content" />
              <button onClick={addActivity} disabled={!activityContent.trim()} className="px-4 py-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-foreground font-bold rounded-lg text-sm transition-colors" data-testid="button-log-activity">Log</button>
            </div>
            <div className="text-[10px] text-muted-foreground mb-3 -mt-1">Calls placed via the built-in dialer and SMS sent via the messenger are logged here automatically.</div>
            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {lead.activities.length === 0 && <div className="text-muted-foreground text-sm text-center py-4">No activity yet</div>}
              {lead.activities.map(a => (
                <div key={a.id} className="flex gap-3 items-start">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${a.type === "call" ? "bg-emerald-500/15 text-emerald-400" : a.type === "sms" ? "bg-violet-500/15 text-violet-400" : a.type === "email" ? "bg-blue-500/15 text-blue-400" : "bg-muted text-muted-foreground"}`}>
                    {ACTIVITY_ICONS[a.type] || ACTIVITY_ICONS.note}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-semibold text-foreground capitalize">{a.type}</span>
                      <span className="text-[10px] text-muted-foreground">{a.created_by} · {format(parseISO(a.created_at), "MMM d, h:mm a")}</span>
                    </div>
                    <div className="text-sm text-foreground mt-0.5">{a.content}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Internal Notes</label>
              <textarea value={d.notes || ""} onChange={e => setField("notes")(e.target.value)} rows={3}
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500 resize-none" placeholder="Add internal notes here…" />
            </div>

            {/* Email Messenger — composes + sends via configured templates */}
            <div className="mt-4">
              <EmailMessenger
                leadId={lead.id}
                defaultTo={d.email || lead.email || ""}
                customerName={d.name || lead.name || ""}
                onSent={load}
              />
            </div>
          </Section>
        </div>

        {/* ── Right column ── */}
        <div className="space-y-5">

          {/* Pricing (right sidebar) */}
          <Section title="Pricing" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}>

            {/* Per-vehicle price estimators */}
            {lead.vehicles.length > 0 && (
              <div className="space-y-3 mb-5">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  {lead.vehicles.length === 1 ? "Price Estimator" : `Estimator — ${lead.vehicles.length} Vehicles`}
                </div>
                {lead.vehicles.map((v, i) => (
                  <VehicleEstimator key={v.id} vehicle={v} index={i}
                    onUseEstimate={(cost, fee) => {
                      setDraft(d2 => ({
                        ...d2,
                        carrier_cost: (parseFloat(d2.carrier_cost as string || "0") + parseFloat(cost)).toString(),
                        broker_fee: (parseFloat(d2.broker_fee as string || "0") + parseFloat(fee)).toString(),
                        total_price: (parseFloat(d2.carrier_cost as string || "0") + parseFloat(cost) + parseFloat(d2.broker_fee as string || "0") + parseFloat(fee)).toString(),
                      }));
                      setIsDirty(true);
                    }}
                  />
                ))}
                {lead.vehicles.length > 0 && (
                  <div className="bg-muted/40 rounded-lg p-3 space-y-1.5 text-xs">
                    <div className="flex justify-between"><span className="text-muted-foreground">Subtotal Carrier</span><span className="text-foreground font-semibold">${totalCarrierCost.toLocaleString()}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Subtotal Fees</span><span className="text-foreground font-semibold">${totalBrokerFee.toLocaleString()}</span></div>
                    <div className="flex justify-between font-bold border-t border-border pt-1.5"><span className="text-foreground">Vehicles Total</span><span className="text-emerald-400">${totalVehiclePrice.toLocaleString()}</span></div>
                  </div>
                )}
              </div>
            )}

            {lead.vehicles.length === 0 && (
              <div className="mb-5">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Price Estimator</div>
                <div className="bg-muted/60 border border-dashed border-border rounded-xl p-4 text-center">
                  <div className="text-muted-foreground text-xs">Add vehicles above to see per-vehicle price estimators</div>
                </div>
              </div>
            )}

            {/* Override / Unified quote */}
            <div className="border-t border-border pt-4 space-y-3">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Override / Unified Quote</div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Carrier Cost ($)</label>
                <input type="number" value={d.carrier_cost || ""} onChange={e => setField("carrier_cost")(e.target.value)}
                  className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="0.00" />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Broker Fee ($)</label>
                <input type="number" value={d.broker_fee || ""} onChange={e => setField("broker_fee")(e.target.value)}
                  className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="0.00" />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Total Charge ($)</label>
                <input type="number" value={d.total_price || ""} onChange={e => setField("total_price")(e.target.value)}
                  className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" placeholder="0.00" />
              </div>
            </div>
          </Section>

          {/* Cargo Insurance (Tint) */}
          <InsuranceCard leadId={lead.id} lead={lead} onSaved={load} />

          {/* SMS Messenger (right sidebar — below Pricing) */}
          <Section title="SMS Messenger" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" /></svg>}>
            <SmsMessenger
              leadId={lead.id}
              customerName={d.name || lead.name}
              customerPhone={d.phone || lead.phone}
              onSent={load}
              compact
            />
          </Section>

          {/* Route Map (right sidebar — below SMS Messenger) */}
          <Section title="Route Map" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498l4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 00-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0z" /></svg>}>
            <RouteMap
              origin={{ city: d.pickup_city || lead.pickup_city, state: d.pickup_state || lead.pickup_state, zip: d.pickup_zip || lead.pickup_zip }}
              destination={{ city: d.dropoff_city || lead.dropoff_city, state: d.dropoff_state || lead.dropoff_state, zip: d.dropoff_zip || lead.dropoff_zip }}
              height={220}
            />
          </Section>

          {/* Tasks (right sidebar — below Route Map) */}
          <Section title="Tasks" icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.063 2.522-.19 3.755A2.25 2.25 0 0118.572 17.71c-1.39.123-2.795.184-4.215.184a48.21 48.21 0 01-4.215-.184 2.25 2.25 0 01-2.238-1.955A48.225 48.225 0 017.5 12c0-1.268.063-2.522.19-3.755A2.25 2.25 0 019.928 6.29c1.39-.123 2.795-.184 4.215-.184 1.42 0 2.825.061 4.215.184a2.25 2.25 0 012.238 1.955c.127 1.233.19 2.487.19 3.755z" /></svg>}>
            <LeadTasksList leadId={lead.id} />
          </Section>

        </div>
      </div>
    </div>
  );
}

function SendBookingFormModal({
  leadId, defaultEmail, defaultPhone, customerName, onClose, onSent,
}: { leadId: number; defaultEmail: string; defaultPhone: string; customerName: string; onClose: () => void; onSent: () => void }) {
  const [mode, setMode] = useState<"choose" | "email" | "sms" | "copy">("choose");
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState(defaultPhone);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const generate = async (sent_via: "email" | "sms" | null, recipient_email?: string, recipient_phone?: string) => {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/hv/leads/${leadId}/booking-link`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sent_via, recipient_email, recipient_phone }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || "Failed to generate link"); }
      const j = await r.json();
      setLink(j.url);
      if (sent_via === "email") setStatus(j.emailStatus === "sent" ? `Email sent to ${recipient_email}` : `Email could not be sent (${j.emailStatus || "no status"}). Use the link below.`);
      else if (sent_via === "sms") setStatus(`SMS queued to ${recipient_phone} (or copy link below).`);
      return j.url;
    } catch (e: any) { setError(e.message); return null; }
    finally { setBusy(false); }
  };

  const copyLink = async () => {
    let u = link;
    if (!u) { u = (await generate(null)) || ""; }
    if (!u) return;
    try { await navigator.clipboard.writeText(u); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl max-w-md w-full" onClick={e => e.stopPropagation()} data-testid="modal-send-booking">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <div>
            <div className="text-base font-bold text-foreground">Send Booking Form</div>
            <div className="text-xs text-muted-foreground mt-0.5">to {customerName}</div>
          </div>
          <button onClick={onClose} className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted" data-testid="button-close-modal">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="p-5 space-y-3">
          {error && <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{error}</div>}
          {status && <div className="text-xs text-emerald-600 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2.5">{status}</div>}

          {mode === "choose" && (
            <>
              <p className="text-xs text-muted-foreground">Send the customer a secure link to complete payment, accept terms, and electronically sign.</p>
              <button onClick={() => setMode("email")} disabled={busy} data-testid="button-mode-email"
                className="w-full flex items-center gap-3 px-4 py-3 bg-muted hover:bg-muted/70 border border-border rounded-xl text-left">
                <div className="w-9 h-9 rounded-lg bg-orange-500/15 flex items-center justify-center text-orange-500">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" /></svg>
                </div>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-foreground">Send via Email</div>
                  <div className="text-[11px] text-muted-foreground">{defaultEmail || "Add an email address"}</div>
                </div>
              </button>
              <button onClick={() => setMode("sms")} disabled={busy} data-testid="button-mode-sms"
                className="w-full flex items-center gap-3 px-4 py-3 bg-muted hover:bg-muted/70 border border-border rounded-xl text-left">
                <div className="w-9 h-9 rounded-lg bg-orange-500/15 flex items-center justify-center text-orange-500">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.625 9.75a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375m-13.5 3.01c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.184-4.183a1.14 1.14 0 01.778-.332 48.294 48.294 0 005.83-.498c1.585-.233 2.708-1.626 2.708-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" /></svg>
                </div>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-foreground">Send via SMS</div>
                  <div className="text-[11px] text-muted-foreground">{defaultPhone || "Add a phone number"}</div>
                </div>
              </button>
              <button onClick={() => { setMode("copy"); copyLink(); }} disabled={busy} data-testid="button-mode-copy"
                className="w-full flex items-center gap-3 px-4 py-3 bg-muted hover:bg-muted/70 border border-border rounded-xl text-left">
                <div className="w-9 h-9 rounded-lg bg-orange-500/15 flex items-center justify-center text-orange-500">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" /></svg>
                </div>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-foreground">Copy Link</div>
                  <div className="text-[11px] text-muted-foreground">Share manually</div>
                </div>
              </button>
            </>
          )}

          {mode === "email" && (
            <>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Send to email address</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} data-testid="input-modal-email"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
              {link && (
                <div className="mt-2">
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Booking link (copy if needed)</label>
                  <div className="flex gap-2">
                    <input type="text" readOnly value={link} data-testid="input-booking-link"
                      className="flex-1 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs font-mono" />
                    <button onClick={copyLink} className="px-3 py-2 bg-muted hover:bg-muted/70 border border-border rounded-lg text-xs font-bold">
                      {copied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setMode("choose")} className="flex-1 px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground rounded-lg border border-border">Back</button>
                <button onClick={async () => { await generate("email", email); onSent(); }} disabled={busy || !email}
                  data-testid="button-confirm-send-email"
                  className="flex-1 px-4 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold rounded-lg">
                  {busy ? "Sending…" : link ? "Done" : "Send Email"}
                </button>
              </div>
            </>
          )}

          {mode === "sms" && (
            <>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Send to phone number</label>
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} data-testid="input-modal-phone"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" />
              {link && (
                <div className="mt-2">
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Booking link (copy if needed)</label>
                  <div className="flex gap-2">
                    <input type="text" readOnly value={link} data-testid="input-booking-link"
                      className="flex-1 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs font-mono" />
                    <button onClick={copyLink} className="px-3 py-2 bg-muted hover:bg-muted/70 border border-border rounded-lg text-xs font-bold">
                      {copied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setMode("choose")} className="flex-1 px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground rounded-lg border border-border">Back</button>
                <button onClick={async () => { await generate("sms", undefined, phone); onSent(); }} disabled={busy || !phone}
                  data-testid="button-confirm-send-sms"
                  className="flex-1 px-4 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold rounded-lg">
                  {busy ? "Queuing…" : link ? "Done" : "Send SMS"}
                </button>
              </div>
            </>
          )}

          {mode === "copy" && (
            <>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Booking link</label>
              <div className="flex gap-2">
                <input type="text" readOnly value={link || (busy ? "Generating…" : "")} data-testid="input-booking-link"
                  className="flex-1 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-xs font-mono" />
                <button onClick={copyLink} disabled={busy || !link} data-testid="button-copy-link"
                  className="px-4 py-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold rounded-lg">
                  {copied ? "Copied!" : "Copy"}
                </button>
              </div>
              <button onClick={() => setMode("choose")} className="w-full mt-2 px-4 py-2 text-sm text-muted-foreground hover:text-foreground rounded-lg border border-border">Back</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function BrokerLeadDetail() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell>
          <LeadDetailContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
