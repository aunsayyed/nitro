import { useEffect, useState, Fragment } from "react";
import {
  Save, Palette, Building2, FileText, CreditCard, Loader2, Check, Image as ImageIcon, Trash2,
  Users as UsersIcon, Plug, Network, Plus, Lock, Unlock, KeyRound, Shield, AlertTriangle, X,
  Radio, Phone, DollarSign, ChevronDown, ChevronRight, Edit2, Mail,
} from "lucide-react";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import { COMMON_TIMEZONES } from "@/lib/format-time";

type CompanyProfile = {
  id: number;
  name: string;
  mc: string | null;
  dot: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  primary_first_name: string | null;
  primary_last_name: string | null;
  sales_email: string | null;
  dispatch_email: string | null;
  timezone: string | null;
};
type Subscription = {
  plan_type: string;
  billing_period: string;
  core_fee: number;
  additional_licenses: number;
  per_license_fee: number;
  payment_type: string;
  next_payment_date: string | null;
  next_payment_amount: number;
  licenses_total: number;
  licenses_used: number;
  licenses_available: number;
};
type Permissions = {
  dashboard: boolean;
  tasks: "own" | "team" | "all";
  leads: "own" | "team" | "all";
  orders: "own" | "team" | "all";
  rateScout: boolean;
  loadboard: boolean;
  dispatch: "own" | "team" | "all";
  dialer: "own" | "team" | "all";
  sms: "own" | "team" | "all";
  marketing: boolean;
  commissions: "own" | "team" | "all";
  reports: "own" | "team" | "all";
  accounting: boolean;
  payments: boolean;
  vault: boolean;
  settings: boolean;
};
type User = {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  blocked: boolean;
  status: string;
  team_id: number | null;
  permissions: Permissions | null;
  multiplier: number | string;
  max_active_leads: number | null;
  commission_override: string | null;
  last_login_at: string | null;
  created_at: string;
};
type Team = {
  id: number;
  name: string;
  team_lead_id: string | null;
  team_lead_name: string | null;
  multiplier: number | string;
  monthly_quota: number | null;
  leads_assigned: number;
  priority: boolean;
  accept_overflow: boolean;
  commission_type: string | null;
  commission_value: number | string | null;
  member_count: number;
};
type Integration = {
  id: number;
  provider: string;
  config: Record<string, any>;
  active: boolean;
  connected: boolean;
  updated_at: string;
};
type Routing = {
  mode: "smart" | "weighted" | "fixed" | "manual";
  overflow_behavior: "stop" | "redistribute" | "next_eligible";
  source_rules: { source: string; target: string }[];
  geo_rules: { geo: string; target: string }[];
  team_dist_method: "round_robin" | "lowest_active" | "highest_availability";
};
type LegacySettings = {
  brand_color: string;
  logo_url: string | null;
  legal_name: string | null;
  mc_number: string | null;
  dot_number: string | null;
  phone: string | null;
  email: string | null;
  address_line: string | null;
  address_city: string | null;
  address_state: string | null;
  address_zip: string | null;
  terms_and_conditions: string;
  cc_surcharge_pct: number | string;
  payment_methods: string[];
  deposit_options: { when: string }[];
  full_payment_options: { when: string }[];
};

const ALL_METHODS = [
  { key: "zelle", label: "Zelle" }, { key: "wire", label: "Wire Transfer" },
  { key: "cashapp", label: "Cash App" }, { key: "credit_card", label: "Credit Card" },
  { key: "ach", label: "ACH" }, { key: "check", label: "Check" }, { key: "cash", label: "Cash on Delivery" },
];
const ALL_WHENS = ["order", "dispatch", "pickup", "delivery"];
const PRESET_COLORS = ["#FF6633", "#2563EB", "#059669", "#7C3AED", "#DC2626", "#EA580C", "#0EA5E9", "#0F172A"];
const DEFAULT_PERMS: Permissions = {
  dashboard: true, tasks: "own", leads: "own", orders: "own", rateScout: false, loadboard: false,
  dispatch: "own", dialer: "own", sms: "own", marketing: false, commissions: "own", reports: "own", accounting: false,
  payments: false, vault: false, settings: true,
};
const PERMISSION_ROWS: { key: keyof Permissions; label: string; type: "bool" | "scope" }[] = [
  { key: "dashboard", label: "Dashboard", type: "bool" },
  { key: "tasks", label: "Tasks", type: "scope" },
  { key: "leads", label: "Leads", type: "scope" },
  { key: "orders", label: "Orders", type: "scope" },
  { key: "rateScout", label: "RateScout", type: "bool" },
  { key: "loadboard", label: "Load Board", type: "bool" },
  { key: "dispatch", label: "Dispatch", type: "scope" },
  { key: "dialer", label: "Dialer", type: "scope" },
  { key: "sms", label: "SMS", type: "scope" },
  { key: "marketing", label: "Marketing & Email", type: "bool" },
  { key: "commissions", label: "Commissions", type: "scope" },
  { key: "reports", label: "Reports", type: "scope" },
  { key: "accounting", label: "Accounting", type: "bool" },
  { key: "payments", label: "Payments", type: "bool" },
  { key: "vault", label: "Vault", type: "bool" },
  { key: "settings", label: "Settings", type: "bool" },
];
const PROVIDERS = [
  { key: "twilio", label: "Twilio", icon: Phone, fields: [
    { k: "account_sid", l: "Account SID", placeholder: "ACxxxxxxxxx…" },
    { k: "auth_token", l: "Auth Token", placeholder: "Your auth token", sensitive: true },
    { k: "phone_number", l: "Default From Number", placeholder: "+15551234567" },
  ] },
  { key: "ringcentral", label: "RingCentral", icon: Radio, fields: [
    { k: "client_id", l: "Client ID", placeholder: "RingCentral app client ID" },
    { k: "client_secret", l: "Client Secret", placeholder: "Client secret", sensitive: true },
    { k: "account_id", l: "Account ID", placeholder: "Your RingCentral account" },
  ] },
  { key: "dialpad", label: "Dialpad", icon: Phone, fields: [
    { k: "api_key", l: "API Key", placeholder: "Dialpad API key", sensitive: true },
    { k: "company_id", l: "Company ID", placeholder: "Dialpad company ID" },
  ] },
  { key: "stripe", label: "Stripe", icon: DollarSign, fields: [
    { k: "publishable_key", l: "Publishable Key", placeholder: "pk_live_…" },
    { k: "secret_key", l: "Secret Key", placeholder: "sk_live_…", sensitive: true },
    { k: "webhook_secret", l: "Webhook Secret", placeholder: "whsec_…", sensitive: true },
  ] },
  { key: "authorize_net", label: "Authorize.Net", icon: CreditCard, fields: [
    { k: "name", l: "Integration Name", placeholder: "Free-form descriptive name" },
    { k: "login_id", l: "API Login ID", placeholder: "Obtained from Authorize.Net" },
    { k: "transaction_key", l: "Transaction Key", placeholder: "Obtained from Authorize.Net", sensitive: true },
  ] },
];

function SettingsContent() {
  // Read initial tab from ?tab=… query param (e.g. EmailMessenger links here)
  const initialTab = (() => {
    if (typeof window === "undefined") return "company";
    const t = new URLSearchParams(window.location.search).get("tab");
    const valid = ["company", "users", "integrations", "routing", "emails", "branding", "payments", "terms"];
    return (t && valid.includes(t) ? t : "company") as any;
  })();
  const [tab, setTab] = useState<"company" | "users" | "integrations" | "routing" | "emails" | "branding" | "payments" | "terms">(initialTab);
  const [legacy, setLegacy] = useState<LegacySettings | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/hv/settings", { credentials: "include" }).then(r => r.json()).then(d => {
      const parse = (v: any, def: any) => { try { return typeof v === "string" ? JSON.parse(v) : (v || def); } catch { return def; } };
      setLegacy({
        ...d,
        payment_methods: parse(d.payment_methods, ["zelle", "wire", "cashapp", "credit_card"]),
        deposit_options: parse(d.deposit_options, [{ when: "order" }]),
        full_payment_options: parse(d.full_payment_options, [{ when: "order" }]),
        cc_surcharge_pct: parseFloat(d.cc_surcharge_pct || "3.5"),
      });
    });
  }, []);

  const saveLegacy = async () => {
    if (!legacy) return;
    setSaving(true);
    try {
      const r = await fetch("/api/hv/settings", {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(legacy),
      });
      if (!r.ok) throw new Error("Save failed");
      setSavedAt(new Date().toLocaleTimeString());
    } catch (e: any) { alert(e.message || "Save failed"); } finally { setSaving(false); }
  };

  const tabs = [
    { k: "company", l: "Company", icon: Building2 },
    { k: "users", l: "Users", icon: UsersIcon },
    { k: "integrations", l: "Integrations", icon: Plug },
    { k: "routing", l: "Lead Routing", icon: Network },
    { k: "emails", l: "Email Templates", icon: Mail },
    { k: "branding", l: "Branding", icon: Palette },
    { k: "payments", l: "Payments", icon: CreditCard },
    { k: "terms", l: "Terms & Conditions", icon: FileText },
  ] as const;

  const showSaveBar = tab === "branding" || tab === "payments" || tab === "terms";
  const brand = legacy?.brand_color || "#FF6633";

  return (
    <BrokerShell>
      <div className="p-6 max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Settings</h1>
            <p className="text-sm text-muted-foreground">Manage your company, users, integrations, and lead routing.</p>
          </div>
          {showSaveBar && (
            <button onClick={saveLegacy} disabled={saving} data-testid="button-save-settings"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-white font-bold shadow-md disabled:opacity-50"
              style={{ backgroundColor: brand }}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Saving…" : "Save Changes"}
            </button>
          )}
        </div>
        {showSaveBar && savedAt && <div className="mb-4 text-xs text-emerald-600 flex items-center gap-1"><Check className="h-3 w-3" /> Saved at {savedAt}</div>}

        <div className="flex gap-1 border-b-2 border-border mb-6 overflow-x-auto">
          {tabs.map(t => (
            <button key={t.k} onClick={() => setTab(t.k as any)} data-testid={`tab-${t.k}`}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-0.5 transition-colors whitespace-nowrap ${
                tab === t.k ? "text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              style={tab === t.k ? { borderBottomColor: brand } : undefined}>
              <t.icon className="h-4 w-4" /> {t.l}
            </button>
          ))}
        </div>

        {tab === "company" && <CompanyTab brand={brand} />}
        {tab === "users" && <UsersTab brand={brand} />}
        {tab === "integrations" && <IntegrationsTab brand={brand} />}
        {tab === "routing" && <RoutingTab brand={brand} />}
        {tab === "emails" && <EmailTemplatesTab brand={brand} />}
        {tab === "branding" && legacy && <BrandingTab s={legacy} setS={setLegacy} />}
        {tab === "payments" && legacy && <PaymentsTab s={legacy} setS={setLegacy} />}
        {tab === "terms" && legacy && <TermsTab s={legacy} setS={setLegacy} />}
      </div>
    </BrokerShell>
  );
}

// ───────────────────── COMPANY TAB ─────────────────────
function CompanyTab({ brand }: { brand: string }) {
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [legacy, setLegacy] = useState<any>(null);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [saving, setSaving] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  const reloadAll = async () => {
    const [p, l, s] = await Promise.all([
      fetch("/api/hv/company/profile", { credentials: "include" }).then(r => r.json()),
      fetch("/api/hv/settings", { credentials: "include" }).then(r => r.json()),
      fetch("/api/hv/subscription", { credentials: "include" }).then(r => r.json()),
    ]);
    setProfile(p); setLegacy(l); setSub(s);
  };
  useEffect(() => { reloadAll(); }, []);

  const upd = (k: keyof CompanyProfile, v: any) => setProfile(prev => prev ? { ...prev, [k]: v } : prev);

  const save = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      const r = await fetch("/api/hv/company/profile", {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: profile.phone, email: profile.email,
          primary_first_name: profile.primary_first_name, primary_last_name: profile.primary_last_name,
          sales_email: profile.sales_email, dispatch_email: profile.dispatch_email,
          timezone: profile.timezone,
        }),
      });
      if (!r.ok) throw new Error("Save failed");
      setOk(new Date().toLocaleTimeString());
    } catch (e: any) { alert(e.message); } finally { setSaving(false); }
  };

  const adjustLicenses = async (delta: number) => {
    if (delta > 0) {
      const fee = sub?.per_license_fee ?? 99;
      if (!confirm(`You will be billed $${fee} for this user for the entire calendar month. Continue?`)) return;
    } else {
      if (!confirm("Remove a license? You can re-add it later.")) return;
    }
    setAdjusting(true);
    try {
      const r = await fetch("/api/hv/subscription/licenses", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Failed");
      await reloadAll();
    } catch (e: any) { alert(e.message); } finally { setAdjusting(false); }
  };

  if (!profile || !legacy || !sub) return <div className="p-12 text-center"><Loader2 className="h-6 w-6 animate-spin text-orange-500 mx-auto" /></div>;

  return (
    <div className="space-y-6">
      <div className="bg-card border-2 border-border rounded-2xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2"><Building2 className="h-5 w-5" /> Company Overview</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Legal name, MC, DOT, and address are locked from onboarding.</p>
          </div>
          <button onClick={save} disabled={saving} data-testid="button-save-company"
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-white font-bold text-sm shadow disabled:opacity-50"
            style={{ backgroundColor: brand }}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        {ok && <div className="mb-4 text-xs text-emerald-600 flex items-center gap-1"><Check className="h-3 w-3" /> Saved at {ok}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ReadOnlyField label="Legal Company Name" value={profile.name} />
          <ReadOnlyField label="MC Number" value={profile.mc} />
          <ReadOnlyField label="DOT Number" value={profile.dot} />
          <ReadOnlyField label="Address" value={[legacy.address_line, legacy.address_city, legacy.address_state, legacy.address_zip].filter(Boolean).join(", ") || profile.address} />
          <EditField label="Company Phone" value={profile.phone} on={v => upd("phone", v)} testId="input-phone" />
          <EditField label="Company Email" value={profile.email} on={v => upd("email", v)} testId="input-email" />
          <EditField label="Primary Contact First Name" value={profile.primary_first_name} on={v => upd("primary_first_name", v)} testId="input-primary-first" />
          <EditField label="Primary Contact Last Name" value={profile.primary_last_name} on={v => upd("primary_last_name", v)} testId="input-primary-last" />
          <EditField label="Sales Email" value={profile.sales_email} on={v => upd("sales_email", v)} testId="input-sales-email" />
          <EditField label="Dispatch Email" value={profile.dispatch_email} on={v => upd("dispatch_email", v)} testId="input-dispatch-email" />
          <div>
            <label className="block text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Timezone</label>
            <select
              data-testid="select-timezone"
              value={profile.timezone || "America/New_York"}
              onChange={e => upd("timezone", e.target.value)}
              className="w-full px-3 py-2 bg-muted border-2 border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500"
            >
              {COMMON_TIMEZONES.map(tz => (
                <option key={tz.value} value={tz.value}>{tz.label}</option>
              ))}
            </select>
            <p className="text-[10px] text-muted-foreground mt-1">Used to display all dates/times across this company's broker dashboard.</p>
          </div>
        </div>
      </div>

      <div className="bg-card border-2 border-border rounded-2xl p-6">
        <h2 className="text-lg font-bold text-foreground flex items-center gap-2 mb-5"><CreditCard className="h-5 w-5" /> Subscription Details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
          <Stat label="Plan Type" value={cap(sub.plan_type)} testId="stat-plan-type" />
          <Stat label="Subscription Type" value={cap(sub.billing_period)} testId="stat-billing" />
          <Stat label="Core Platform Fee" value={`$${fmt(sub.core_fee)}`} testId="stat-core-fee" />
          <Stat label="Payment Type" value="Credit Card" testId="stat-payment-type" />
          <Stat label="Next Payment Date" value={sub.next_payment_date ? new Date(sub.next_payment_date).toLocaleDateString() : "—"} testId="stat-next-date" />
          <Stat label="Next Payment Amount" value={`$${fmt(sub.next_payment_amount)}`} accent={brand} testId="stat-next-amount" />
        </div>

        <div className="border-t-2 border-border pt-5">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground">Additional User Licenses</h3>
              <p className="text-xs text-muted-foreground">${fmt(sub.per_license_fee)} per additional user per month. {sub.licenses_used} of {sub.licenses_total} licenses in use.</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => adjustLicenses(-1)} disabled={adjusting || sub.additional_licenses === 0} data-testid="button-remove-license"
                className="w-9 h-9 rounded-lg border-2 border-border bg-muted text-foreground font-bold disabled:opacity-30 hover:bg-muted/70">−</button>
              <div className="px-4 py-1.5 rounded-lg bg-muted border-2 border-border text-foreground font-bold text-lg min-w-[3rem] text-center" data-testid="text-license-count">
                {sub.additional_licenses}
              </div>
              <button onClick={() => adjustLicenses(+1)} disabled={adjusting} data-testid="button-add-license"
                className="w-9 h-9 rounded-lg text-white font-bold disabled:opacity-30" style={{ backgroundColor: brand }}>+</button>
            </div>
          </div>
          {adjusting && <div className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" /> Updating…</div>}
        </div>
      </div>
    </div>
  );
}

// ───────────────────── USERS TAB ─────────────────────
function UsersTab({ brand }: { brand: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [licenses, setLicenses] = useState<{ totalLicenses: number; used: number; available: number } | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  const reload = async () => {
    setLoading(true);
    const [u, t, lic] = await Promise.all([
      fetch("/api/hv/users", { credentials: "include" }).then(r => r.ok ? r.json() : []),
      fetch("/api/hv/teams", { credentials: "include" }).then(r => r.ok ? r.json() : []),
      fetch("/api/hv/licenses", { credentials: "include" }).then(r => r.ok ? r.json() : null),
    ]);
    setUsers(Array.isArray(u) ? u : []);
    setLicenses(lic);
    setTeams(Array.isArray(t) ? t : []);
    setLoading(false);
  };
  useEffect(() => { reload(); }, []);

  if (loading) return <div className="p-12 text-center"><Loader2 className="h-6 w-6 animate-spin text-orange-500 mx-auto" /></div>;

  return (
    <div className="space-y-5">
      <div className="bg-card border-2 border-border rounded-2xl p-5 flex items-center justify-between">
        <div>
          <div className="text-sm font-bold text-foreground">Licenses</div>
          <div className="text-xs text-muted-foreground" data-testid="text-license-summary">
            {licenses?.used} of {licenses?.totalLicenses} in use • <span className={licenses && licenses.available > 0 ? "text-emerald-600 font-semibold" : "text-red-500 font-semibold"}>{licenses?.available} available</span>
          </div>
        </div>
        <button onClick={() => {
            if (!licenses || licenses.available <= 0) {
              alert("No licenses available. Add another license under Company → Subscription before adding more users.");
              return;
            }
            setShowAdd(true);
          }} data-testid="button-add-user"
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-white font-bold text-sm shadow"
          style={{ backgroundColor: brand }}>
          <Plus className="h-4 w-4" /> Add User
        </button>
      </div>

      <div className="bg-card border-2 border-border rounded-2xl overflow-hidden">
        <table className="w-full">
          <thead className="bg-muted/50 border-b-2 border-border">
            <tr className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Login</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map(u => (
              <tr key={u.id} data-testid={`row-user-${u.id}`} className={!u.active ? "opacity-50" : ""}>
                <td className="px-4 py-3">
                  <div className="text-sm font-semibold text-foreground">{u.name}</div>
                  <div className="text-xs text-muted-foreground">{u.email}</div>
                </td>
                <td className="px-4 py-3">
                  <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-muted text-foreground">{u.role.replace("_", " ")}</span>
                </td>
                <td className="px-4 py-3">
                  {u.blocked ? <span className="text-red-500 text-xs font-semibold flex items-center gap-1"><Lock className="h-3 w-3" /> Blocked</span>
                    : !u.active ? <span className="text-muted-foreground text-xs">Inactive</span>
                    : <span className="text-emerald-600 text-xs font-semibold flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Active</span>}
                </td>
                <td className="px-4 py-3 text-xs text-muted-foreground">
                  {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : "Never"}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <ActionBtn onClick={() => setEditingUser(u)} testId={`button-edit-${u.id}`} title="Edit permissions"><Edit2 className="h-3.5 w-3.5" /></ActionBtn>
                    <ActionBtn onClick={async () => {
                      const newBlocked = !u.blocked;
                      if (newBlocked && !confirm(`Temporarily block ${u.name} from logging in?`)) return;
                      const r = await fetch(`/api/hv/users/${u.id}`, { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ blocked: newBlocked }) });
                      if (r.ok) reload(); else alert((await r.json()).error || "Failed");
                    }} testId={`button-block-${u.id}`} title={u.blocked ? "Unblock" : "Block"}>
                      {u.blocked ? <Unlock className="h-3.5 w-3.5 text-emerald-600" /> : <Lock className="h-3.5 w-3.5" />}
                    </ActionBtn>
                    <ActionBtn onClick={async () => {
                      if (!confirm(`Reset ${u.name}'s password? A temporary password will be generated.`)) return;
                      const r = await fetch(`/api/hv/users/${u.id}/reset-password`, { method: "POST", credentials: "include" });
                      const d = await r.json();
                      if (r.ok) alert(`Temporary password for ${u.name}:\n\n${d.tempPassword}\n\nShare this securely. They should change it on next login.`);
                      else alert(d.error || "Failed");
                    }} testId={`button-reset-${u.id}`} title="Reset password"><KeyRound className="h-3.5 w-3.5" /></ActionBtn>
                    {u.role !== "super_admin" && (
                      <ActionBtn onClick={async () => {
                        if (!confirm(`Remove ${u.name}? They will be deactivated and lose access. This frees a license.`)) return;
                        const r = await fetch(`/api/hv/users/${u.id}`, { method: "DELETE", credentials: "include" });
                        if (r.ok) reload(); else alert((await r.json()).error || "Failed");
                      }} testId={`button-delete-${u.id}`} title="Remove"><Trash2 className="h-3.5 w-3.5 text-red-500" /></ActionBtn>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAdd && <AddUserModal brand={brand} teams={teams} onClose={() => setShowAdd(false)} onCreated={() => { setShowAdd(false); reload(); }} />}
      {editingUser && <EditUserModal brand={brand} user={editingUser} teams={teams} onClose={() => setEditingUser(null)} onSaved={() => { setEditingUser(null); reload(); }} />}
    </div>
  );
}

function AddUserModal({ brand, teams, onClose, onCreated }: { brand: string; teams: Team[]; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState(""); const [email, setEmail] = useState("");
  const [password, setPassword] = useState(""); const [teamId, setTeamId] = useState<number | null>(null);
  const [perms, setPerms] = useState<Permissions>(DEFAULT_PERMS);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name || !email || !password) { alert("Name, email, and password required"); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/hv/users", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, role: "user", permissions: perms, team_id: teamId }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || d.error || "Failed");
      onCreated();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Add New User" onClose={onClose}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <FormField label="Full Name"><input value={name} onChange={e => setName(e.target.value)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-new-name" /></FormField>
        <FormField label="Email"><input type="email" value={email} onChange={e => setEmail(e.target.value)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-new-email" /></FormField>
        <FormField label="Initial Password"><input type="text" value={password} onChange={e => setPassword(e.target.value)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-new-password" /></FormField>
        <FormField label="Team (optional)">
          <select value={teamId ?? ""} onChange={e => setTeamId(e.target.value ? Number(e.target.value) : null)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="select-new-team">
            <option value="">— No team —</option>
            {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </FormField>
      </div>
      <PermissionsMatrix value={perms} onChange={setPerms} brand={brand} />
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-border">
        <button onClick={onClose} className="px-4 py-2 rounded-lg border border-border text-foreground text-sm font-semibold">Cancel</button>
        <button onClick={submit} disabled={busy} data-testid="button-create-user" className="px-4 py-2 rounded-lg text-white font-bold text-sm disabled:opacity-50" style={{ backgroundColor: brand }}>
          {busy ? "Creating…" : "Create User"}
        </button>
      </div>
    </Modal>
  );
}

function EditUserModal({ brand, user, teams, onClose, onSaved }: { brand: string; user: User; teams: Team[]; onClose: () => void; onSaved: () => void }) {
  const [perms, setPerms] = useState<Permissions>({ ...DEFAULT_PERMS, ...(user.permissions || {}) });
  const [teamId, setTeamId] = useState<number | null>(user.team_id);
  const [status, setStatus] = useState(user.status || "available");
  const [maxLeads, setMaxLeads] = useState<string>(user.max_active_leads?.toString() || "");
  const [multiplier, setMultiplier] = useState<string>(String(user.multiplier ?? "1.0"));
  const [commissionRate, setCommissionRate] = useState<string>(user.commission_override ?? "");
  const [busy, setBusy] = useState(false);
  const isSuper = user.role === "super_admin";
  const submit = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/hv/users/${user.id}`, {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissions: isSuper ? user.permissions : perms,
          team_id: teamId, status,
          max_active_leads: maxLeads ? Number(maxLeads) : null,
          multiplier: Number(multiplier) || 1,
          commission_override: commissionRate.trim() === "" ? null : commissionRate.trim(),
        }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "Failed");
      onSaved();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Edit: ${user.name}`} onClose={onClose}>
      {isSuper && <div className="mb-4 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-center gap-2">
        <Shield className="h-4 w-4" /> Super admin permissions cannot be modified.
      </div>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <FormField label="Team">
          <select value={teamId ?? ""} onChange={e => setTeamId(e.target.value ? Number(e.target.value) : null)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="select-edit-team">
            <option value="">— No team —</option>
            {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </FormField>
        <FormField label="Status">
          <select value={status} onChange={e => setStatus(e.target.value)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="select-edit-status">
            <option value="available">Available</option><option value="busy">Busy</option><option value="paused">Paused</option>
          </select>
        </FormField>
        <FormField label="Max Active Leads">
          <input type="number" value={maxLeads} onChange={e => setMaxLeads(e.target.value)} placeholder="No limit" className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-max-leads" />
        </FormField>
        <FormField label="Multiplier">
          <input type="number" step="0.1" value={multiplier} onChange={e => setMultiplier(e.target.value)} className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-multiplier" />
        </FormField>
        <FormField label="Commission Rate (%)">
          <input
            type="number"
            step="0.01"
            min="0"
            value={commissionRate}
            onChange={e => setCommissionRate(e.target.value)}
            placeholder="Use team default"
            className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm"
            data-testid="input-commission-rate"
          />
        </FormField>
      </div>
      <p className="text-xs text-muted-foreground -mt-3 mb-4">
        Per-user override applied as a percentage of margin (revenue − carrier cost) on won deals. Leave blank to use the user's team commission setting.
      </p>
      {!isSuper && <PermissionsMatrix value={perms} onChange={setPerms} brand={brand} />}
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-border">
        <button onClick={onClose} className="px-4 py-2 rounded-lg border border-border text-foreground text-sm font-semibold">Cancel</button>
        <button onClick={submit} disabled={busy} data-testid="button-save-user" className="px-4 py-2 rounded-lg text-white font-bold text-sm disabled:opacity-50" style={{ backgroundColor: brand }}>
          {busy ? "Saving…" : "Save Changes"}
        </button>
      </div>
    </Modal>
  );
}

function PermissionsMatrix({ value, onChange, brand }: { value: Permissions; onChange: (v: Permissions) => void; brand: string }) {
  const set = (k: keyof Permissions, v: any) => onChange({ ...value, [k]: v });
  return (
    <div>
      <div className="text-sm font-bold text-foreground mb-2">Permissions</div>
      <div className="border-2 border-border rounded-xl divide-y divide-border overflow-hidden">
        {PERMISSION_ROWS.map(row => (
          <div key={row.key} className="flex items-center justify-between px-4 py-2.5 hover:bg-muted/30">
            <div className="text-sm font-medium text-foreground">{row.label}</div>
            {row.type === "bool" ? (
              <button onClick={() => set(row.key, !value[row.key])} data-testid={`toggle-perm-${row.key}`}
                className="relative w-10 h-5.5 rounded-full transition-colors" style={{ backgroundColor: value[row.key] ? brand : "var(--muted)" }}>
                <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform" style={{ transform: value[row.key] ? "translateX(20px)" : "translateX(2px)" }} />
              </button>
            ) : (
              <div className="flex gap-1">
                {(["own", "team", "all"] as const).map(s => (
                  <button key={s} onClick={() => set(row.key, s)} data-testid={`scope-perm-${row.key}-${s}`}
                    className="px-2.5 py-1 text-xs font-semibold rounded-md border-2 capitalize"
                    style={value[row.key] === s
                      ? { borderColor: brand, backgroundColor: brand + "15", color: brand }
                      : { borderColor: "var(--border)", color: "var(--muted-foreground)" }}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground mt-2">For Dialer & SMS, only super admins can see "everyone's leads"; regular users are limited to own / team / all leads they're permitted to view.</p>
    </div>
  );
}

// ───────────────────── INTEGRATIONS TAB ─────────────────────
function IntegrationsTab({ brand }: { brand: string }) {
  const [items, setItems] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const reload = async () => {
    setLoading(true);
    const r = await fetch("/api/hv/integrations", { credentials: "include" }).then(r => r.json());
    setItems(r || []); setLoading(false);
  };
  useEffect(() => { reload(); }, []);
  if (loading) return <div className="p-12 text-center"><Loader2 className="h-6 w-6 animate-spin text-orange-500 mx-auto" /></div>;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {PROVIDERS.map(p => {
        const existing = items.find(i => i.provider === p.key);
        return <IntegrationCard key={p.key} brand={brand} provider={p} existing={existing} onChanged={reload} />;
      })}
    </div>
  );
}

function IntegrationCard({ brand, provider, existing, onChanged }: { brand: string; provider: typeof PROVIDERS[number]; existing?: Integration; onChanged: () => void }) {
  const [config, setConfig] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    provider.fields.forEach(f => { init[f.k] = (existing?.config?.[f.k] as string) ?? ""; });
    return init;
  });
  // Re-sync local form whenever the parent re-fetches integrations
  useEffect(() => {
    const init: Record<string, string> = {};
    provider.fields.forEach(f => { init[f.k] = (existing?.config?.[f.k] as string) ?? ""; });
    setConfig(init);
  }, [existing?.id, existing?.updated_at, provider.key]);
  const [busy, setBusy] = useState(false);
  const connected = !!existing?.connected;
  const save = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/hv/integrations/${provider.key}`, {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, active: true }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "Failed");
      onChanged();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!confirm(`Disconnect ${provider.label}? Stored credentials will be removed.`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/hv/integrations/${provider.key}`, { method: "DELETE", credentials: "include" });
      if (!r.ok) throw new Error("Failed");
      onChanged();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  const Icon = provider.icon;
  return (
    <div className="bg-card border-2 border-border rounded-2xl p-5" data-testid={`integration-${provider.key}`}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center"><Icon className="h-5 w-5 text-foreground" /></div>
          <div>
            <div className="text-sm font-bold text-foreground">{provider.label}</div>
            <div className="text-xs flex items-center gap-1">
              {connected
                ? <span className="text-emerald-600 font-semibold flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Connected</span>
                : <span className="text-muted-foreground">Not connected</span>}
            </div>
          </div>
        </div>
        {connected && (
          <button onClick={disconnect} disabled={busy} data-testid={`button-disconnect-${provider.key}`} className="text-xs font-semibold text-red-500 hover:text-red-600">Disconnect</button>
        )}
      </div>
      {provider.key === "authorize_net" && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-muted/50 border border-border text-[11px] text-muted-foreground">
          Obtain your API Login ID and Transaction Key from your Authorize.Net account. Pick a descriptive name for this integration.
        </div>
      )}
      <div className="space-y-2.5">
        {provider.fields.map(f => (
          <div key={f.k}>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">{f.l}</label>
            <input type={(f as any).sensitive ? "text" : "text"} value={config[f.k]} placeholder={(f as any).placeholder}
              onChange={e => setConfig({ ...config, [f.k]: e.target.value })}
              className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm font-mono"
              data-testid={`input-${provider.key}-${f.k}`} />
          </div>
        ))}
      </div>
      <button onClick={save} disabled={busy} data-testid={`button-save-${provider.key}`}
        className="mt-4 w-full px-4 py-2 rounded-lg text-white font-bold text-sm shadow disabled:opacity-50" style={{ backgroundColor: brand }}>
        {busy ? "Saving…" : connected ? "Update" : "Connect"}
      </button>
    </div>
  );
}

// ───────────────────── LEAD ROUTING TAB ─────────────────────
function RoutingTab({ brand }: { brand: string }) {
  const [routing, setRouting] = useState<Routing | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedTeam, setExpandedTeam] = useState<number | null>(null);
  const [showAddTeam, setShowAddTeam] = useState(false);

  const reload = async () => {
    setLoading(true);
    const [r, t, u] = await Promise.all([
      fetch("/api/hv/routing", { credentials: "include" }).then(r => r.ok ? r.json() : {}),
      fetch("/api/hv/teams", { credentials: "include" }).then(r => r.ok ? r.json() : []),
      fetch("/api/hv/users", { credentials: "include" }).then(r => r.ok ? r.json() : []),
    ]);
    setRouting({
      ...r,
      source_rules: Array.isArray(r.source_rules) ? r.source_rules : [],
      geo_rules: Array.isArray(r.geo_rules) ? r.geo_rules : [],
    });
    setTeams(Array.isArray(t) ? t : []);
    setUsers(Array.isArray(u) ? u : []);
    setLoading(false);
  };
  useEffect(() => { reload(); }, []);

  const updRouting = async (patch: Partial<Routing>) => {
    if (!routing) return;
    const next = { ...routing, ...patch };
    setRouting(next);
    await fetch("/api/hv/routing", {
      method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  };

  const updTeam = async (id: number, patch: Partial<Team>) => {
    setTeams(prev => prev.map(t => t.id === id ? { ...t, ...patch } as Team : t));
    await fetch(`/api/hv/teams/${id}`, {
      method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  };

  const deleteTeam = async (id: number) => {
    if (!confirm("Delete this team? Members will be unassigned.")) return;
    await fetch(`/api/hv/teams/${id}`, { method: "DELETE", credentials: "include" });
    reload();
  };

  if (loading || !routing) return <div className="p-12 text-center"><Loader2 className="h-6 w-6 animate-spin text-orange-500 mx-auto" /></div>;

  const MODES = [
    { k: "smart", l: "Smart Distribution", d: "Weighted score: multiplier × availability × quota × priority" },
    { k: "weighted", l: "Weighted Round Robin", d: "Distribute proportionally based on multipliers" },
    { k: "fixed", l: "Fixed Allocation (Quota-Based)", d: "Prioritize teams with remaining quota" },
    { k: "manual", l: "Manual Assignment", d: "Assign all leads to one team or user" },
  ] as const;

  return (
    <div className="space-y-5">
      {/* Routing Mode */}
      <div className="bg-card border-2 border-border rounded-2xl p-5">
        <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">Routing Mode</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {MODES.map(m => (
            <button key={m.k} onClick={() => updRouting({ mode: m.k as any })} data-testid={`mode-${m.k}`}
              className="text-left p-3 rounded-xl border-2 transition-colors"
              style={routing.mode === m.k ? { borderColor: brand, backgroundColor: brand + "10" } : { borderColor: "var(--border)" }}>
              <div className="text-sm font-bold text-foreground">{m.l}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{m.d}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Teams */}
      <div className="bg-card border-2 border-border rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b-2 border-border flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-foreground">Teams</div>
            <div className="text-xs text-muted-foreground">Inline-edit multipliers, quotas, and priority. Click a row to expand.</div>
          </div>
          <button onClick={() => setShowAddTeam(true)} data-testid="button-add-team"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white font-bold text-xs shadow" style={{ backgroundColor: brand }}>
            <Plus className="h-3 w-3" /> Add Team
          </button>
        </div>
        {teams.length === 0
          ? <div className="px-5 py-8 text-center text-sm text-muted-foreground">No teams yet. Create one to start grouping users.</div>
          : (
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-2.5 text-left w-8"></th>
                  <th className="px-4 py-2.5 text-left">Team Name</th>
                  <th className="px-4 py-2.5 text-left">Lead</th>
                  <th className="px-4 py-2.5 text-center">Multiplier</th>
                  <th className="px-4 py-2.5 text-center">Quota</th>
                  <th className="px-4 py-2.5 text-center">Assigned</th>
                  <th className="px-4 py-2.5 text-center">Priority</th>
                  <th className="px-4 py-2.5 text-center">Overflow</th>
                  <th className="px-4 py-2.5 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {teams.map(t => (
                  <Fragment key={t.id}>
                    <tr data-testid={`row-team-${t.id}`}>
                      <td className="px-2 py-2">
                        <button onClick={() => setExpandedTeam(expandedTeam === t.id ? null : t.id)} className="p-1" data-testid={`button-expand-team-${t.id}`}>
                          {expandedTeam === t.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-4 py-2">
                        <input value={t.name} onChange={e => updTeam(t.id, { name: e.target.value })}
                          className="w-full bg-transparent text-sm font-semibold text-foreground border-0 focus:outline-none focus:bg-muted rounded px-1"
                          data-testid={`input-team-name-${t.id}`} />
                        <div className="text-[11px] text-muted-foreground px-1">{t.member_count} member{t.member_count !== 1 ? "s" : ""}</div>
                      </td>
                      <td className="px-4 py-2">
                        <select value={t.team_lead_id ?? ""} onChange={e => updTeam(t.id, { team_lead_id: e.target.value || null })}
                          className="w-full bg-transparent text-xs text-foreground border-0 focus:outline-none focus:bg-muted rounded px-1 py-1"
                          data-testid={`select-team-lead-${t.id}`}>
                          <option value="">—</option>
                          {users.filter(u => u.team_id === t.id || !u.team_id).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <input type="number" step="0.1" value={String(t.multiplier ?? 1)}
                          onChange={e => updTeam(t.id, { multiplier: e.target.value })}
                          className="w-16 text-center bg-transparent text-sm font-mono text-foreground border-0 focus:outline-none focus:bg-muted rounded"
                          data-testid={`input-team-mult-${t.id}`} />
                      </td>
                      <td className="px-4 py-2 text-center">
                        <input type="number" value={t.monthly_quota ?? ""} placeholder="—"
                          onChange={e => updTeam(t.id, { monthly_quota: e.target.value ? Number(e.target.value) : null })}
                          className="w-16 text-center bg-transparent text-sm text-foreground border-0 focus:outline-none focus:bg-muted rounded"
                          data-testid={`input-team-quota-${t.id}`} />
                      </td>
                      <td className="px-4 py-2 text-center text-xs text-muted-foreground" data-testid={`text-team-assigned-${t.id}`}>{t.leads_assigned ?? 0}</td>
                      <td className="px-4 py-2 text-center">
                        <Toggle on={!!t.priority} onChange={v => updTeam(t.id, { priority: v })} brand={brand} testId={`toggle-team-priority-${t.id}`} />
                      </td>
                      <td className="px-4 py-2 text-center">
                        <Toggle on={t.accept_overflow !== false} onChange={v => updTeam(t.id, { accept_overflow: v })} brand={brand} testId={`toggle-team-overflow-${t.id}`} />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <ActionBtn onClick={() => deleteTeam(t.id)} testId={`button-delete-team-${t.id}`}><Trash2 className="h-3.5 w-3.5 text-red-500" /></ActionBtn>
                      </td>
                    </tr>
                    {expandedTeam === t.id && (
                      <tr className="bg-muted/20">
                        <td colSpan={9} className="px-6 py-4">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <FormField label="Commission Type">
                              <select value={t.commission_type ?? ""} onChange={e => updTeam(t.id, { commission_type: e.target.value || null })}
                                className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm" data-testid={`select-team-comm-type-${t.id}`}>
                                <option value="">— None —</option><option value="percentage">Percentage of margin</option><option value="flat">Flat per lead</option>
                              </select>
                            </FormField>
                            <FormField label="Commission Value">
                              <input type="number" step="0.01" value={t.commission_value ?? ""} onChange={e => updTeam(t.id, { commission_value: e.target.value ? Number(e.target.value) : null })}
                                className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm" data-testid={`input-team-comm-val-${t.id}`} />
                            </FormField>
                            <FormField label="Members">
                              <div className="text-sm text-foreground">{users.filter(u => u.team_id === t.id).map(u => u.name).join(", ") || "—"}</div>
                            </FormField>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )
        }
      </div>

      {/* Users routing-related fields */}
      <div className="bg-card border-2 border-border rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b-2 border-border">
          <div className="text-sm font-bold text-foreground">Users</div>
          <div className="text-xs text-muted-foreground">Assign teams, set per-user limits and overrides. Use the Users tab for permissions.</div>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            <tr>
              <th className="px-4 py-2.5 text-left">Name</th>
              <th className="px-4 py-2.5 text-left">Team</th>
              <th className="px-4 py-2.5 text-center">Status</th>
              <th className="px-4 py-2.5 text-center">Active Leads</th>
              <th className="px-4 py-2.5 text-center">Max</th>
              <th className="px-4 py-2.5 text-center">Multiplier</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.filter(u => u.active).map(u => <UserRoutingRow key={u.id} u={u} teams={teams} brand={brand} onSaved={reload} />)}
          </tbody>
        </table>
      </div>

      {/* Global Rules */}
      <div className="bg-card border-2 border-border rounded-2xl p-5">
        <div className="text-sm font-bold text-foreground mb-3">Global Rules</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
          <FormField label="Overflow Behavior (when quota reached or no eligible target)">
            <select value={routing.overflow_behavior} onChange={e => updRouting({ overflow_behavior: e.target.value as any })}
              className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="select-overflow">
              <option value="stop">Stop assigning leads</option>
              <option value="redistribute">Redistribute to other teams/users</option>
              <option value="next_eligible">Assign to next eligible team</option>
            </select>
          </FormField>
          <FormField label="Within-Team Distribution Method">
            <select value={routing.team_dist_method} onChange={e => updRouting({ team_dist_method: e.target.value as any })}
              className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="select-team-dist">
              <option value="round_robin">Round Robin</option>
              <option value="lowest_active">Lowest Active Leads</option>
              <option value="highest_availability">Highest Availability</option>
            </select>
          </FormField>
        </div>
        <RuleEditor label="Source-Based Routing"
          rules={routing.source_rules}
          fromLabel="If source is" toLabel="route to team/user"
          onChange={rules => updRouting({ source_rules: rules })}
          teams={teams} users={users} kind="source" brand={brand} />
        <div className="mt-4">
          <RuleEditor label="Geo-Based Routing"
            rules={routing.geo_rules.map((r: any) => ({ source: r.geo, target: r.target }))}
            fromLabel="If state/region is" toLabel="route to team/user"
            onChange={rules => updRouting({ geo_rules: rules.map(r => ({ geo: r.source, target: r.target })) as any })}
            teams={teams} users={users} kind="geo" brand={brand} />
        </div>
        <div className="mt-4 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-start gap-2">
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
          <div>System rules: quotas take priority over multipliers • paused users excluded • over-assignment beyond max-leads is prevented • assignment is consistent and predictable.</div>
        </div>
      </div>

      {showAddTeam && <AddTeamModal brand={brand} onClose={() => setShowAddTeam(false)} onCreated={() => { setShowAddTeam(false); reload(); }} />}
    </div>
  );
}

function AddTeamModal({ brand, onClose, onCreated }: { brand: string; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name) return alert("Name required");
    setBusy(true);
    try {
      const r = await fetch("/api/hv/teams", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      if (!r.ok) throw new Error("Failed");
      onCreated();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Add Team" onClose={onClose}>
      <FormField label="Team Name">
        <input value={name} onChange={e => setName(e.target.value)} autoFocus
          className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-new-team-name" />
      </FormField>
      <div className="flex justify-end gap-2 mt-5">
        <button onClick={onClose} className="px-4 py-2 rounded-lg border border-border text-foreground text-sm font-semibold">Cancel</button>
        <button onClick={submit} disabled={busy} data-testid="button-create-team" className="px-4 py-2 rounded-lg text-white font-bold text-sm disabled:opacity-50" style={{ backgroundColor: brand }}>
          {busy ? "Creating…" : "Create"}
        </button>
      </div>
    </Modal>
  );
}

function UserRoutingRow({ u, teams, brand, onSaved }: { u: User; teams: Team[]; brand: string; onSaved: () => void }) {
  const upd = async (patch: any) => {
    await fetch(`/api/hv/users/${u.id}`, {
      method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
    });
    onSaved();
  };
  const STATUS_COLOR: Record<string, string> = { available: "text-emerald-600", busy: "text-amber-600", paused: "text-muted-foreground" };
  return (
    <tr data-testid={`row-routing-user-${u.id}`}>
      <td className="px-4 py-2 text-sm font-semibold text-foreground">{u.name}</td>
      <td className="px-4 py-2">
        <select defaultValue={u.team_id ?? ""} onChange={e => upd({ team_id: e.target.value ? Number(e.target.value) : null })}
          className="bg-transparent text-xs text-foreground border-0 focus:outline-none focus:bg-muted rounded px-1 py-1"
          data-testid={`select-user-team-${u.id}`}>
          <option value="">—</option>
          {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </td>
      <td className="px-4 py-2 text-center">
        <select defaultValue={u.status} onChange={e => upd({ status: e.target.value })}
          className={`bg-transparent text-xs font-semibold border-0 focus:outline-none focus:bg-muted rounded px-1 py-1 capitalize ${STATUS_COLOR[u.status] || ""}`}
          data-testid={`select-user-status-${u.id}`}>
          <option value="available">Available</option><option value="busy">Busy</option><option value="paused">Paused</option>
        </select>
      </td>
      <td className="px-4 py-2 text-center text-xs text-muted-foreground">—</td>
      <td className="px-4 py-2 text-center">
        <input type="number" defaultValue={u.max_active_leads ?? ""} placeholder="—"
          onBlur={e => upd({ max_active_leads: e.target.value ? Number(e.target.value) : null })}
          className="w-14 text-center bg-transparent text-xs text-foreground border-0 focus:outline-none focus:bg-muted rounded"
          data-testid={`input-user-max-${u.id}`} />
      </td>
      <td className="px-4 py-2 text-center">
        <input type="number" step="0.1" defaultValue={String(u.multiplier ?? 1)}
          onBlur={e => upd({ multiplier: Number(e.target.value) || 1 })}
          className="w-14 text-center bg-transparent text-xs font-mono text-foreground border-0 focus:outline-none focus:bg-muted rounded"
          data-testid={`input-user-mult-${u.id}`} />
      </td>
    </tr>
  );
}

function RuleEditor({ label, rules, fromLabel, toLabel, onChange, teams, users, kind, brand }: {
  label: string; rules: { source: string; target: string }[];
  fromLabel: string; toLabel: string; onChange: (r: { source: string; target: string }[]) => void;
  teams: Team[]; users: User[]; kind: "source" | "geo"; brand: string;
}) {
  const setRule = (i: number, patch: Partial<{ source: string; target: string }>) => onChange(rules.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  const remove = (i: number) => onChange(rules.filter((_, idx) => idx !== i));
  return (
    <div>
      <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">{label}</div>
      <div className="space-y-1.5">
        {rules.map((r, i) => (
          <div key={i} className="flex items-center gap-2" data-testid={`rule-${kind}-${i}`}>
            <span className="text-xs text-muted-foreground whitespace-nowrap">{fromLabel}</span>
            <input value={r.source} onChange={e => setRule(i, { source: e.target.value })}
              placeholder={kind === "source" ? "e.g. facebook" : "e.g. CA"}
              className="flex-1 px-2 py-1.5 bg-muted border border-border rounded text-foreground text-xs" />
            <span className="text-xs text-muted-foreground whitespace-nowrap">{toLabel}</span>
            <select value={r.target} onChange={e => setRule(i, { target: e.target.value })}
              className="flex-1 px-2 py-1.5 bg-muted border border-border rounded text-foreground text-xs">
              <option value="">— choose —</option>
              <optgroup label="Teams">{teams.map(t => <option key={`t-${t.id}`} value={`team:${t.id}`}>{t.name}</option>)}</optgroup>
              <optgroup label="Users">{users.filter(u => u.active).map(u => <option key={`u-${u.id}`} value={`user:${u.id}`}>{u.name}</option>)}</optgroup>
            </select>
            <button onClick={() => remove(i)} className="p-1 text-muted-foreground hover:text-red-500"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
      <button onClick={() => onChange([...rules, { source: "", target: "" }])} data-testid={`button-add-${kind}-rule`}
        className="mt-2 text-xs font-semibold flex items-center gap-1 hover:underline" style={{ color: brand }}>
        <Plus className="h-3 w-3" /> Add Rule
      </button>
    </div>
  );
}

// ───────────────────── EMAIL TEMPLATES ─────────────────────
type EmailTemplate = { id: number; name: string; subject: string; body: string; updated_at?: string };

function EmailTemplatesTab({ brand }: { brand: string }) {
  const [items, setItems] = useState<EmailTemplate[]>([]);
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await fetch("/api/hv/email-templates", { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load");
      setItems(await r.json());
    } catch (e: any) { setError(e?.message || "Failed to load"); }
  };

  useEffect(() => { load(); }, []);

  const startNew = () => {
    setEditing({ id: 0, name: "", subject: "", body: "" });
    setName(""); setSubject(""); setBody(""); setError(null);
  };
  const startEdit = (t: EmailTemplate) => {
    setEditing(t);
    setName(t.name || ""); setSubject(t.subject || ""); setBody(t.body || ""); setError(null);
  };
  const cancel = () => { setEditing(null); setName(""); setSubject(""); setBody(""); setError(null); };

  const save = async () => {
    if (!name.trim()) { setError("Name required"); return; }
    setSaving(true); setError(null);
    try {
      const isNew = !editing || editing.id === 0;
      const url = isNew ? "/api/hv/email-templates" : `/api/hv/email-templates/${editing!.id}`;
      const method = isNew ? "POST" : "PUT";
      const r = await fetch(url, {
        method, credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), subject, body }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d?.error || "Save failed"); }
      cancel();
      await load();
    } catch (e: any) { setError(e?.message || "Save failed"); } finally { setSaving(false); }
  };

  const remove = async (t: EmailTemplate) => {
    if (!confirm(`Delete template "${t.name}"?`)) return;
    await fetch(`/api/hv/email-templates/${t.id}`, { method: "DELETE", credentials: "include" });
    if (editing?.id === t.id) cancel();
    load();
  };

  return (
    <div className="space-y-6 bg-card border-2 border-border rounded-2xl p-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-bold text-foreground">Email Templates</h3>
          <p className="text-sm text-muted-foreground">Reusable email templates for your sales team. Tokens like {"{{customer_name}}"} are replaced when sending.</p>
        </div>
        <button
          onClick={startNew}
          data-testid="button-new-email-template"
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white font-bold shadow-md text-sm"
          style={{ backgroundColor: brand }}
        >
          <Plus className="h-4 w-4" /> New Template
        </button>
      </div>

      {error && <div className="text-sm text-red-400" data-testid="text-templates-error">{error}</div>}

      {editing && (
        <div className="border border-border rounded-xl p-4 bg-muted/20 space-y-3" data-testid="form-edit-template">
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">Name</label>
            <input
              value={name} onChange={e => setName(e.target.value)}
              data-testid="input-template-name"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">Subject</label>
            <input
              value={subject} onChange={e => setSubject(e.target.value)}
              data-testid="input-template-subject"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">Body</label>
            <textarea
              value={body} onChange={e => setBody(e.target.value)}
              rows={8}
              data-testid="input-template-body"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633] resize-y font-mono"
            />
            <div className="text-[11px] text-muted-foreground mt-1">Available tokens: {"{{customer_name}}"}, {"{{lead_id}}"}</div>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={cancel} data-testid="button-cancel-template" className="px-4 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground">Cancel</button>
            <button
              onClick={save} disabled={saving}
              data-testid="button-save-template"
              className="px-4 py-2 rounded-xl text-white font-bold shadow-md text-sm disabled:opacity-50"
              style={{ backgroundColor: brand }}
            >
              {saving ? "Saving…" : "Save Template"}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {items.length === 0 && <div className="text-sm text-muted-foreground text-center py-8" data-testid="text-templates-empty">No templates yet. Create your first one.</div>}
        {items.map(t => (
          <div key={t.id} className="flex items-center gap-3 p-3 bg-muted/40 border border-border rounded-xl" data-testid={`row-template-${t.id}`}>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-foreground truncate" data-testid={`text-template-name-${t.id}`}>{t.name}</div>
              <div className="text-xs text-muted-foreground truncate">{t.subject || <span className="italic">(no subject)</span>}</div>
            </div>
            <button onClick={() => startEdit(t)} data-testid={`button-edit-template-${t.id}`} className="text-xs text-muted-foreground hover:text-foreground"><Edit2 className="h-4 w-4" /></button>
            <button onClick={() => remove(t)} data-testid={`button-delete-template-${t.id}`} className="text-xs text-muted-foreground hover:text-red-400"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ───────────────────── BRANDING / PAYMENTS / TERMS (unchanged behavior) ─────────────────────
function BrandingTab({ s, setS }: { s: any; setS: (v: any) => void }) {
  const upd = (k: string, v: any) => setS((prev: any) => ({ ...prev, [k]: v }));
  return (
    <div className="space-y-6 bg-card border-2 border-border rounded-2xl p-6">
      <div>
        <label className="text-sm font-semibold text-foreground block mb-2">Brand Color</label>
        <div className="flex items-center gap-3">
          <input type="color" value={s.brand_color || "#FF6633"} onChange={e => upd("brand_color", e.target.value)}
            className="w-14 h-14 rounded-xl cursor-pointer border-2 border-border" data-testid="input-brand-color" />
          <input type="text" value={s.brand_color || ""} onChange={e => upd("brand_color", e.target.value)}
            className="px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm font-mono w-32" data-testid="input-brand-color-hex" />
          <div className="flex gap-1.5">
            {PRESET_COLORS.map(c => (
              <button key={c} onClick={() => upd("brand_color", c)} className="w-8 h-8 rounded-lg border-2 border-white shadow-sm" style={{ backgroundColor: c }} data-testid={`preset-${c}`} />
            ))}
          </div>
        </div>
      </div>
      <div>
        <label className="text-sm font-semibold text-foreground block mb-2">Logo URL</label>
        <div className="flex items-center gap-3">
          {s.logo_url
            ? <img src={s.logo_url} alt="Logo" className="h-14 w-auto bg-white rounded-lg p-1 border border-border" />
            : <div className="h-14 w-14 bg-muted rounded-lg border border-border flex items-center justify-center"><ImageIcon className="h-5 w-5 text-muted-foreground" /></div>}
          <input type="url" value={s.logo_url || ""} onChange={e => upd("logo_url", e.target.value)} placeholder="https://your-logo.png"
            className="flex-1 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-logo-url" />
          {s.logo_url && <button onClick={() => upd("logo_url", "")} className="p-2 text-muted-foreground hover:text-red-500"><Trash2 className="h-4 w-4" /></button>}
        </div>
      </div>
      <div className="bg-muted/40 border border-border rounded-xl p-4">
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Preview</p>
        <button className="px-5 py-3 rounded-xl text-white font-bold shadow-md" style={{ backgroundColor: s.brand_color || "#FF6633" }}>Book Now →</button>
      </div>
    </div>
  );
}

function PaymentsTab({ s, setS }: { s: any; setS: (v: any) => void }) {
  const upd = (k: string, v: any) => setS((prev: any) => ({ ...prev, [k]: v }));
  const methods = (s.payment_methods as string[]) || [];
  const dep = (s.deposit_options as { when: string }[]) || [];
  const full = (s.full_payment_options as { when: string }[]) || [];
  const toggleMethod = (key: string) => upd("payment_methods", methods.includes(key) ? methods.filter(m => m !== key) : [...methods, key]);
  const toggleWhen = (kind: "deposit_options" | "full_payment_options", when: string) => {
    const arr = kind === "deposit_options" ? dep : full;
    upd(kind, arr.find(o => o.when === when) ? arr.filter(o => o.when !== when) : [...arr, { when }]);
  };
  return (
    <div className="space-y-6 bg-card border-2 border-border rounded-2xl p-6">
      <div>
        <label className="text-sm font-semibold text-foreground block mb-2">Accepted Payment Methods</label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ALL_METHODS.map(m => (
            <button key={m.key} onClick={() => toggleMethod(m.key)} data-testid={`toggle-method-${m.key}`}
              className="px-3 py-2.5 rounded-lg border-2 text-sm font-semibold transition-all"
              style={methods.includes(m.key) ? { borderColor: s.brand_color, backgroundColor: s.brand_color + "15", color: s.brand_color } : { borderColor: "var(--border)", color: "var(--muted-foreground)" }}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-sm font-semibold text-foreground block mb-2">Credit Card Surcharge (%)</label>
        <input type="number" step="0.1" value={s.cc_surcharge_pct as any} onChange={e => upd("cc_surcharge_pct", e.target.value)}
          className="w-32 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm" data-testid="input-cc-surcharge" />
      </div>
      <div>
        <label className="text-sm font-semibold text-foreground block mb-2">Allow Deposit On</label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ALL_WHENS.slice(0, 3).map(w => (
            <button key={w} onClick={() => toggleWhen("deposit_options", w)} data-testid={`toggle-deposit-${w}`}
              className="px-3 py-2 rounded-lg border-2 text-sm font-semibold capitalize"
              style={dep.find(o => o.when === w) ? { borderColor: s.brand_color, backgroundColor: s.brand_color + "15", color: s.brand_color } : { borderColor: "var(--border)", color: "var(--muted-foreground)" }}>
              On {w}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-sm font-semibold text-foreground block mb-2">Allow Full Payment On</label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ALL_WHENS.map(w => (
            <button key={w} onClick={() => toggleWhen("full_payment_options", w)} data-testid={`toggle-full-${w}`}
              className="px-3 py-2 rounded-lg border-2 text-sm font-semibold capitalize"
              style={full.find(o => o.when === w) ? { borderColor: s.brand_color, backgroundColor: s.brand_color + "15", color: s.brand_color } : { borderColor: "var(--border)", color: "var(--muted-foreground)" }}>
              On {w}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function TermsTab({ s, setS }: { s: any; setS: (v: any) => void }) {
  return (
    <div className="space-y-3 bg-card border-2 border-border rounded-2xl p-6">
      <label className="text-sm font-semibold text-foreground block">Customer Terms & Conditions</label>
      <p className="text-xs text-muted-foreground">Customer reads and signs this on the booking form. Plain text; line breaks preserved.</p>
      <textarea value={s.terms_and_conditions || ""} onChange={e => setS({ ...s, terms_and_conditions: e.target.value })} rows={20}
        className="w-full px-4 py-3 bg-muted border border-border rounded-lg text-foreground text-xs leading-relaxed font-mono" data-testid="textarea-terms" />
    </div>
  );
}

// ───────────────────── PRIMITIVES ─────────────────────
function ReadOnlyField({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <label className="text-xs font-medium text-muted-foreground block mb-1">{label} <span className="text-[10px] text-muted-foreground/60">(locked)</span></label>
      <div className="px-3 py-2 bg-muted/40 border border-border rounded-lg text-foreground text-sm font-medium">{value || "—"}</div>
    </div>
  );
}
function EditField({ label, value, on, testId }: { label: string; value: string | null | undefined; on: (v: string) => void; testId?: string }) {
  return (
    <div>
      <label className="text-xs font-medium text-muted-foreground block mb-1">{label}</label>
      <input type="text" value={value || ""} onChange={e => on(e.target.value)}
        className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500" data-testid={testId} />
    </div>
  );
}
function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="text-xs font-medium text-muted-foreground block mb-1">{label}</label>{children}</div>;
}
function Stat({ label, value, accent, testId }: { label: string; value: string; accent?: string; testId?: string }) {
  return (
    <div className="bg-muted/40 border border-border rounded-xl p-3">
      <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-base font-bold mt-0.5" style={{ color: accent || "var(--foreground)" }} data-testid={testId}>{value}</div>
    </div>
  );
}
function Toggle({ on, onChange, brand, testId }: { on: boolean; onChange: (v: boolean) => void; brand: string; testId?: string }) {
  return (
    <button onClick={() => onChange(!on)} data-testid={testId}
      className="relative w-9 h-5 rounded-full transition-colors mx-auto block" style={{ backgroundColor: on ? brand : "var(--muted)" }}>
      <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform" style={{ transform: on ? "translateX(18px)" : "translateX(2px)" }} />
    </button>
  );
}
function ActionBtn({ children, onClick, testId, title }: { children: React.ReactNode; onClick: () => void; testId?: string; title?: string }) {
  return (
    <button onClick={onClick} data-testid={testId} title={title}
      className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">{children}</button>
  );
}
function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onEsc); return () => window.removeEventListener("keydown", onEsc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={onClose}>
      <div className="bg-card border-2 border-border rounded-2xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold text-foreground">{title}</h3>
          <button onClick={onClose} className="p-1 hover:bg-muted rounded text-muted-foreground" data-testid="button-modal-close"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
function cap(s: string | null | undefined) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : "—"; }
function fmt(n: number | string) { const x = Number(n); return isFinite(x) ? x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00"; }

export default function BrokerSettings() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <SettingsContent />
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
