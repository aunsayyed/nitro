import { useState } from "react";
import { useLocation } from "wouter";

export default function BrokerSignup() {
  const [, nav] = useLocation();
  const [form, setForm] = useState({ companyName: "", dot: "", mc: "", ownerName: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const r = await fetch("/api/hv/auth/register", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await r.json();
      if (!r.ok) { setError(d.error || "Registration failed"); setLoading(false); return; }
      nav("/broker/dashboard");
    } catch { setError("Network error"); setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-lg">
        <div className="text-center mb-8">
          <img src="/haulvin-ai-logo.png" alt="Haul.VIN" className="h-10 mx-auto mb-6" />
          <h1 className="text-2xl font-bold text-white">Create your workspace</h1>
          <p className="text-slate-400 mt-1 text-sm">Free to start · No credit card required</p>
        </div>

        <form onSubmit={submit} className="bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-5">
          {error && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-4 py-3 rounded-lg">{error}</div>}

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-300">Company Name <span className="text-red-400">*</span></label>
            <input value={form.companyName} onChange={set("companyName")} required placeholder="Acme Auto Transport" className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 text-sm transition-colors" data-testid="input-company" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-300">DOT #</label>
              <input value={form.dot} onChange={set("dot")} placeholder="Optional" className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 text-sm transition-colors" data-testid="input-dot" />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-300">MC #</label>
              <input value={form.mc} onChange={set("mc")} placeholder="Optional" className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 text-sm transition-colors" data-testid="input-mc" />
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">Owner / Admin Account</p>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-300">Full Name <span className="text-red-400">*</span></label>
                <input value={form.ownerName} onChange={set("ownerName")} required placeholder="Jane Smith" className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 text-sm transition-colors" data-testid="input-name" />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-300">Email <span className="text-red-400">*</span></label>
                <input type="email" value={form.email} onChange={set("email")} required placeholder="jane@acmetransport.com" className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 text-sm transition-colors" data-testid="input-email" />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-300">Password <span className="text-red-400">*</span></label>
                <input type="password" value={form.password} onChange={set("password")} required placeholder="Min 8 characters" className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 text-sm transition-colors" data-testid="input-password" />
              </div>
            </div>
          </div>

          <button type="submit" disabled={loading} className="w-full py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold rounded-xl transition-colors text-sm" data-testid="button-signup">
            {loading ? "Creating workspace…" : "Create Workspace"}
          </button>

          <p className="text-xs text-slate-500 text-center">By signing up you agree to Haul.VIN's Terms of Service and Privacy Policy.</p>
        </form>

        <p className="text-center text-sm text-slate-500 mt-6">
          Already have an account?{" "}
          <a href="/broker/login" className="text-orange-400 hover:text-orange-300 font-medium">Sign in</a>
        </p>
      </div>
    </div>
  );
}
