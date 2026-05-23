import { useState, useCallback } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell,
} from "recharts";
import { format, subDays, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import { OsmLocationInput } from "@/components/osm-location-input";

// ── Types ────────────────────────────────────────────────────────────────────
interface LaneResult {
  origin_city: string; origin_state: string;
  destination_city: string; destination_state: string;
  avg_carrier_pay: number; avg_shipper_rate: number;
  min_price: number; max_price: number;
  price_per_mile: number; distance_miles: number;
  shipment_count: number; trend_pct: number;
  vehicle_type: string;
  price_history: { date: string; avg_price: number; volume: number }[];
  similar_lanes: { origin: string; destination: string; avg_carrier_pay: number; change_pct: number }[];
  vehicle_breakdown: { type: string; count: number; avg_price: number }[];
}

// ── Sample demo data ─────────────────────────────────────────────────────────
function generateDemoData(
  oc: string, os: string, dc: string, ds: string, vt: string
): LaneResult {
  const base = 850 + Math.floor(Math.random() * 600);
  const spread = 80 + Math.floor(Math.random() * 120);
  const rpm = +(1.2 + Math.random() * 0.8).toFixed(2);
  const dist = Math.floor(base / rpm);
  const trend = +(Math.random() * 20 - 8).toFixed(1);
  const today = new Date();
  const history = Array.from({ length: 30 }, (_, i) => {
    const d = subDays(today, 29 - i);
    const noise = (Math.random() - 0.5) * 120;
    return {
      date: format(d, "MMM d"),
      avg_price: Math.max(400, Math.round(base + noise + i * 2)),
      volume: 3 + Math.floor(Math.random() * 15),
    };
  });
  return {
    origin_city: oc, origin_state: os, destination_city: dc, destination_state: ds,
    avg_carrier_pay: base, avg_shipper_rate: base + spread,
    min_price: Math.round(base * 0.72), max_price: Math.round(base * 1.38),
    price_per_mile: rpm, distance_miles: dist,
    shipment_count: 40 + Math.floor(Math.random() * 120),
    trend_pct: trend, vehicle_type: vt,
    price_history: history,
    similar_lanes: [
      { origin: `${oc}, ${os}`, destination: `Chicago, IL`, avg_carrier_pay: base - 90, change_pct: +(Math.random() * 14 - 5).toFixed(1) },
      { origin: `${oc}, ${os}`, destination: `Dallas, TX`, avg_carrier_pay: base + 120, change_pct: +(Math.random() * 14 - 5).toFixed(1) },
      { origin: `Miami, FL`, destination: `${dc}, ${ds}`, avg_carrier_pay: base - 50, change_pct: +(Math.random() * 14 - 5).toFixed(1) },
      { origin: `Atlanta, GA`, destination: `${dc}, ${ds}`, avg_carrier_pay: base + 60, change_pct: +(Math.random() * 14 - 5).toFixed(1) },
    ],
    vehicle_breakdown: [
      { type: "Sedan", count: 28, avg_price: Math.round(base * 0.88) },
      { type: "SUV / Truck", count: 42, avg_price: Math.round(base * 1.05) },
      { type: "Van", count: 11, avg_price: Math.round(base * 0.94) },
      { type: "Sports Car", count: 7, avg_price: Math.round(base * 1.22) },
      { type: "Oversized", count: 4, avg_price: Math.round(base * 1.45) },
    ],
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────
const US_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","AB","BC","MB","NB","NL","NS","ON","PE","QC","SK"];

function fmtUSD(n: number) { return `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`; }
function TrendBadge({ pct }: { pct: number }) {
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full border ${up ? "bg-emerald-950/50 text-emerald-400 border-emerald-800/40" : "bg-red-950/50 text-red-400 border-red-800/40"}`}>
      {up ? "↑" : "↓"} {Math.abs(pct)}%
    </span>
  );
}

// ── Custom chart tooltip ─────────────────────────────────────────────────────
function PriceTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border rounded-xl px-4 py-3 shadow-2xl">
      <p className="text-xs font-bold text-muted-foreground mb-2">{label}</p>
      <p className="text-base font-bold text-orange-400">{fmtUSD(payload[0]?.value)}</p>
      {payload[1] && <p className="text-xs text-muted-foreground mt-1">{payload[1]?.value} shipments</p>}
    </div>
  );
}

// ── API Config Panel ──────────────────────────────────────────────────────────
function ApiConfigPanel({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const save = () => { setSaved(true); setTimeout(onClose, 1200); };
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div>
            <h3 className="text-base font-bold text-foreground">Connect Pricing API</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Super Dispatch Pricing Insights</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div className="bg-background/60 border border-border rounded-xl p-4 space-y-2">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">API Endpoint</p>
            <p className="text-xs font-mono text-orange-400 break-all">https://pricing-insights.superdispatch.com/</p>
          </div>
          <div>
            <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">API Key</label>
            <input value={key} onChange={e => setKey(e.target.value)}
              placeholder="Enter your Super Dispatch API key…"
              className="w-full px-4 py-2.5 bg-muted border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-orange-500" />
          </div>
          <p className="text-xs text-muted-foreground">Get your API key from your Super Dispatch account settings. Rate Intelligence will use real-time pricing data once connected.</p>
          <div className="flex gap-3 pt-1">
            <button onClick={save} disabled={!key || saved}
              className="flex-1 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-foreground font-bold text-sm rounded-xl transition-colors">
              {saved ? "✓ Saved" : "Save & Connect"}
            </button>
            <button onClick={onClose} className="px-4 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground border border-border hover:border-border rounded-xl transition-colors">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Metric card ───────────────────────────────────────────────────────────────
function MetricCard({ label, value, sub, trend, highlight }: {
  label: string; value: string; sub?: string; trend?: number; highlight?: boolean;
}) {
  return (
    <div className={`bg-card border rounded-xl px-5 py-4 ${highlight ? "border-orange-500/30 bg-orange-950/10" : "border-border"}`}>
      <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">{label}</p>
      <p className={`text-2xl font-bold tabular-nums ${highlight ? "text-orange-400" : "text-foreground"}`}>{value}</p>
      <div className="flex items-center gap-2 mt-1.5">
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        {trend !== undefined && <TrendBadge pct={trend} />}
      </div>
    </div>
  );
}

// ── Empty / Skeleton state ────────────────────────────────────────────────────
function EmptyState({ searched }: { searched: boolean }) {
  if (!searched) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="w-20 h-20 rounded-2xl bg-card border border-border flex items-center justify-center mb-6">
          <svg className="w-9 h-9 text-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5m.75-9l3-3 2.148 2.148A12.061 12.061 0 0116.5 7.605" />
          </svg>
        </div>
        <h3 className="text-lg font-bold text-foreground mb-2">Enter a Lane to Analyze</h3>
        <p className="text-sm text-muted-foreground max-w-sm">
          Select origin and destination cities, choose your vehicle type, and click Analyze Lane to see real-time market pricing data for that route.
        </p>
        <div className="mt-8 grid grid-cols-3 gap-4 w-full max-w-md opacity-40">
          {["Avg Carrier Pay","Spread","Price / Mile"].map(l => (
            <div key={l} className="bg-card border border-border rounded-xl px-4 py-4">
              <div className="h-2 bg-muted rounded w-3/4 mb-3" />
              <div className="h-7 bg-muted rounded w-1/2 mb-2" />
              <div className="h-2 bg-muted rounded w-1/3" />
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="w-7 h-7 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mb-4" />
      <p className="text-sm text-muted-foreground">Fetching market data…</p>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
function MarketIQContent() {
  const [originCity, setOriginCity] = useState("");
  const [originState, setOriginState] = useState("");
  const [originZip, setOriginZip] = useState("");
  const [destCity, setDestCity] = useState("");
  const [destState, setDestState] = useState("");
  const [destZip, setDestZip] = useState("");
  const [vehicleType, setVehicleType] = useState("open");
  const [dateRange, setDateRange] = useState("30");
  const [result, setResult] = useState<LaneResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [apiConnected] = useState(false);

  const analyze = useCallback(async () => {
    if (!originState || !destState) return;
    setLoading(true); setSearched(true); setResult(null);
    // Simulate API call delay
    await new Promise(r => setTimeout(r, 900));
    if (demoMode) {
      setResult(generateDemoData(
        originCity || "New York", originState,
        destCity || "Los Angeles", destState,
        vehicleType === "open" ? "Open" : "Enclosed"
      ));
    }
    setLoading(false);
  }, [originCity, originState, destCity, destState, vehicleType, demoMode]);

  const inp = "w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-orange-500 transition-colors";
  const lbl = "block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2";

  return (
    <div className="space-y-6 max-w-7xl">
      {showApiConfig && <ApiConfigPanel onClose={() => setShowApiConfig(false)} />}

      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold text-foreground">Rate Intelligence</h1>
            <span className="text-xs font-bold text-orange-400 bg-orange-500/10 border border-orange-500/20 px-2 py-0.5 rounded-full">BETA</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Real-time auto transport pricing intelligence
            <span className="ml-2 text-muted-foreground">powered by Super Dispatch</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Demo toggle */}
          <label className="flex items-center gap-2.5 cursor-pointer">
            <div className={`relative w-9 h-5 rounded-full transition-colors ${demoMode ? "bg-purple-600" : "bg-muted"}`}
              onClick={() => setDemoMode(m => !m)}>
              <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${demoMode ? "translate-x-4" : "translate-x-0.5"}`} />
            </div>
            <span className="text-xs font-semibold text-muted-foreground">Demo data</span>
          </label>
          <button onClick={() => setShowApiConfig(true)}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl border transition-colors ${apiConnected ? "border-emerald-700 text-emerald-400 bg-emerald-950/30" : "border-border text-muted-foreground hover:text-foreground hover:border-border bg-card"}`}>
            <div className={`w-2 h-2 rounded-full ${apiConnected ? "bg-emerald-400" : "bg-muted"}`} />
            {apiConnected ? "API Connected" : "Connect API"}
          </button>
        </div>
      </div>

      {/* API not connected banner */}
      {!apiConnected && (
        <div className="flex items-center gap-4 bg-amber-950/30 border border-amber-800/40 rounded-xl px-5 py-3.5">
          <svg className="w-5 h-5 text-amber-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
          <p className="text-sm text-amber-300 flex-1">
            <span className="font-bold">API not connected.</span> Toggle demo mode to preview the interface, or connect your Super Dispatch API key to see live market rates.
          </p>
          <button onClick={() => setShowApiConfig(true)}
            className="flex-shrink-0 text-xs font-bold text-amber-400 border border-amber-700/50 px-3 py-1.5 rounded-lg hover:bg-amber-900/30 transition-colors">
            Configure →
          </button>
        </div>
      )}

      {/* Search Bar */}
      <div className="bg-card border border-border rounded-2xl p-5">
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto_auto_auto] gap-3 items-end">
          {/* Origin */}
          <div>
            <label className={lbl}>Origin</label>
            <OsmLocationInput
              testId="origin"
              placeholder="Search city or ZIP (e.g. Toronto or M5V)…"
              value={{ city: originCity, state: originState, zip: originZip }}
              onChange={loc => { setOriginCity(loc.city); setOriginState(loc.state); setOriginZip(loc.zip); }}
            />
          </div>

          {/* Arrow */}
          <div className="flex items-center justify-center pb-0.5">
            <div className="flex items-center gap-1 text-muted-foreground">
              <div className="w-8 h-px bg-muted" />
              <svg className="w-5 h-5 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M17.25 8.25L21 12m0 0l-3.75 3.75M21 12H3" /></svg>
              <div className="w-8 h-px bg-muted" />
            </div>
          </div>

          {/* Destination */}
          <div>
            <label className={lbl}>Destination</label>
            <OsmLocationInput
              testId="destination"
              placeholder="Search city or ZIP (e.g. Vancouver or V6B)…"
              value={{ city: destCity, state: destState, zip: destZip }}
              onChange={loc => { setDestCity(loc.city); setDestState(loc.state); setDestZip(loc.zip); }}
            />
          </div>

          {/* Vehicle type */}
          <div>
            <label className={lbl}>Transport</label>
            <div className="flex rounded-xl bg-muted border border-border p-1 gap-1">
              {[["open","🚛 Open"],["enclosed","🏎️ Enclosed"]].map(([v, l]) => (
                <button key={v} onClick={() => setVehicleType(v)}
                  className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${vehicleType === v ? "bg-card text-foreground shadow border border-border" : "text-muted-foreground hover:text-foreground"}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>

          {/* Date range */}
          <div>
            <label className={lbl}>Period</label>
            <select value={dateRange} onChange={e => setDateRange(e.target.value)}
              className={inp + " w-32 cursor-pointer"}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
          </div>

          {/* Analyze button */}
          <div>
            <label className={lbl + " opacity-0"}>Go</label>
            <button onClick={analyze} disabled={!originState || !destState || loading}
              className="flex items-center gap-2 px-6 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-foreground font-bold text-sm rounded-xl transition-colors whitespace-nowrap">
              {loading
                ? <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                : <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941" /></svg>}
              Analyze Lane
            </button>
          </div>
        </div>
      </div>

      {/* Results */}
      {loading || !result ? (
        <EmptyState searched={searched && loading} />
      ) : (
        <div className="space-y-5">
          {/* Lane header */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-lg font-bold text-foreground">
              <span>{result.origin_city}, {result.origin_state}</span>
              <svg className="w-5 h-5 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M17.25 8.25L21 12m0 0l-3.75 3.75M21 12H3" /></svg>
              <span>{result.destination_city}, {result.destination_state}</span>
            </div>
            <span className="text-sm text-muted-foreground bg-card border border-border px-3 py-1 rounded-full">
              {result.vehicle_type} Transport · ~{result.distance_miles.toLocaleString()} mi
            </span>
            <span className="text-sm text-muted-foreground bg-card border border-border px-3 py-1 rounded-full">
              {result.shipment_count} shipments in last {dateRange} days
            </span>
            {demoMode && (
              <span className="text-xs font-bold text-purple-400 bg-purple-950/40 border border-purple-800/40 px-2.5 py-1 rounded-full">
                Demo Data
              </span>
            )}
          </div>

          {/* Key metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard label="Avg Carrier Pay" value={fmtUSD(result.avg_carrier_pay)} sub={`Range: ${fmtUSD(result.min_price)} – ${fmtUSD(result.max_price)}`} trend={result.trend_pct} highlight />
            <MetricCard label="Avg Shipper Rate" value={fmtUSD(result.avg_shipper_rate)} sub="Billed to customer" />
            <MetricCard label="Spread (Margin)" value={fmtUSD(result.avg_shipper_rate - result.avg_carrier_pay)} sub={`${(((result.avg_shipper_rate - result.avg_carrier_pay) / result.avg_shipper_rate) * 100).toFixed(1)}% margin`} />
            <MetricCard label="Rate / Mile" value={`$${result.price_per_mile.toFixed(2)}`} sub={`${result.distance_miles.toLocaleString()} miles`} />
          </div>

          {/* Price history chart */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-base font-bold text-foreground">Price History</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Average carrier pay over the last {dateRange} days</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <div className="w-3 h-3 rounded-sm bg-orange-500/60" />Carrier Pay
                </div>
              </div>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={result.price_history} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f97316" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#f97316" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: "#64748b", fontSize: 11 }} axisLine={false} tickLine={false} interval={4} />
                  <YAxis tick={{ fill: "#64748b", fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} width={52} />
                  <Tooltip content={<PriceTooltip />} />
                  <Area type="monotone" dataKey="avg_price" stroke="#f97316" strokeWidth={2.5} fill="url(#priceGrad)" dot={false} activeDot={{ r: 5, fill: "#f97316", stroke: "#fff", strokeWidth: 2 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Bottom row: vehicle breakdown + similar lanes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Vehicle breakdown */}
            <div className="bg-card border border-border rounded-2xl p-6">
              <h3 className="text-base font-bold text-foreground mb-1">Vehicle Breakdown</h3>
              <p className="text-xs text-muted-foreground mb-5">Average carrier pay by vehicle class</p>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={result.vehicle_breakdown} margin={{ top: 0, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis dataKey="type" tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} width={52} />
                    <Tooltip content={<PriceTooltip />} />
                    <Bar dataKey="avg_price" radius={[5, 5, 0, 0]}>
                      {result.vehicle_breakdown.map((_, i) => (
                        <Cell key={i} fill={i === 0 ? "#f97316" : `rgba(249,115,22,${0.7 - i * 0.12})`} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-4 space-y-2">
                {result.vehicle_breakdown.map(v => (
                  <div key={v.type} className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{v.type}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground">{v.count} ships</span>
                      <span className="font-bold text-foreground tabular-nums">{fmtUSD(v.avg_price)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Similar lanes */}
            <div className="bg-card border border-border rounded-2xl p-6">
              <h3 className="text-base font-bold text-foreground mb-1">Similar Lanes</h3>
              <p className="text-xs text-muted-foreground mb-5">Comparable routes and their current rates</p>
              <div className="space-y-3">
                {result.similar_lanes.map((lane, i) => (
                  <button key={i}
                    onClick={() => {
                      const [oc, os] = lane.origin.split(", ");
                      const [dc, ds] = lane.destination.split(", ");
                      setOriginCity(oc); setOriginState(os || "");
                      setDestCity(dc); setDestState(ds || "");
                    }}
                    className="w-full flex items-center justify-between gap-4 p-4 bg-muted/40 hover:bg-muted/70 border border-border hover:border-border rounded-xl transition-all text-left group">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm text-foreground font-medium group-hover:text-orange-400 transition-colors">
                        <span className="truncate">{lane.origin}</span>
                        <svg className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M17.25 8.25L21 12m0 0l-3.75 3.75M21 12H3" /></svg>
                        <span className="truncate">{lane.destination}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-base font-bold text-foreground tabular-nums">{fmtUSD(lane.avg_carrier_pay)}</span>
                      <TrendBadge pct={lane.change_pct} />
                    </div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-foreground mt-4 text-center">Click a lane to load it in the search bar</p>
            </div>
          </div>

          {/* Volume chart */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-base font-bold text-foreground">Shipment Volume</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Daily number of shipments on this lane</p>
              </div>
            </div>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={result.price_history} margin={{ top: 0, right: 4, bottom: 0, left: 0 }} barCategoryGap="20%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} interval={4} />
                  <YAxis tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} width={28} />
                  <Tooltip content={({ active, payload, label }) =>
                    active && payload?.length
                      ? <div className="bg-card border border-border rounded-xl px-4 py-3 shadow-2xl text-xs"><p className="text-muted-foreground mb-1">{label}</p><p className="font-bold text-blue-400">{payload[0]?.value} shipments</p></div>
                      : null} />
                  <Bar dataKey="volume" fill="rgba(59,130,246,0.5)" stroke="#3b82f6" strokeWidth={1} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BrokerMarketIQ() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Rate Intelligence">
          <MarketIQContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
