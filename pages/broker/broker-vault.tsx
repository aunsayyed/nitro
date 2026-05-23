import { useState, useEffect, useRef, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";

// ── Types ───────────────────────────────────────────────────────────────────
interface VaultFile {
  id: number; year: number; folder_path: string; filename: string;
  original_name: string; file_size: number; mime_type: string;
  file_type: string; created_at: string; order_id?: number;
}

interface Order {
  id: number; quote_id: string; customer_name?: string; created_at: string;
}

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const FILE_ICONS: Record<string, string> = {
  "application/pdf": "📄", "image/jpeg": "🖼️", "image/png": "🖼️",
  "image/webp": "🖼️", "application/msword": "📝",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "📝",
  "text/plain": "📃", "application/zip": "🗜️",
};
function fileIcon(mime?: string) { return FILE_ICONS[mime || ""] || "📎"; }
function fmtSize(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ── Vault Door SVG ───────────────────────────────────────────────────────────
function VaultDoor({ phase }: { phase: "idle" | "spinning" | "opening" | "wrong" }) {
  return (
    <div className={`relative transition-all duration-700 ${phase === "opening" ? "translate-x-[-120%] opacity-0" : "translate-x-0 opacity-100"}`}>
      <style>{`
        @keyframes spinWheel {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(1080deg); }
        }
        @keyframes wrongShake {
          0%,100% { transform: translateX(0); }
          20% { transform: translateX(-12px); }
          40% { transform: translateX(12px); }
          60% { transform: translateX(-8px); }
          80% { transform: translateX(8px); }
        }
        .wheel-spin { animation: spinWheel 1.5s cubic-bezier(0.4, 0, 0.2, 1) forwards; }
        .door-wrong { animation: wrongShake 0.5s ease-in-out; }
      `}</style>
      <svg
        width="220" height="220" viewBox="0 0 220 220"
        className={phase === "wrong" ? "door-wrong" : ""}
        style={{ filter: phase === "wrong" ? "drop-shadow(0 0 12px rgba(239,68,68,0.8))" : phase === "spinning" ? "drop-shadow(0 0 16px rgba(249,115,22,0.6))" : "drop-shadow(0 0 8px rgba(71,85,105,0.4))" }}>
        {/* Vault frame */}
        <rect x="4" y="4" width="212" height="212" rx="12" fill="#0f172a" stroke="#334155" strokeWidth="5"/>
        {/* Hinge marks */}
        <rect x="4" y="40" width="10" height="20" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="2"/>
        <rect x="4" y="160" width="10" height="20" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="2"/>
        {/* Door body */}
        <circle cx="110" cy="110" r="92" fill="#1e293b" stroke={phase === "wrong" ? "#ef4444" : "#475569"} strokeWidth="7"/>
        {/* Inner ring */}
        <circle cx="110" cy="110" r="78" fill="#0f172a" stroke="#334155" strokeWidth="3"/>
        {/* Lock bolts — retract when spinning */}
        <rect x="100" y="14" width="20" height="16" rx="5" fill={phase === "spinning" || phase === "opening" ? "#0f172a" : "#334155"} stroke={phase === "spinning" || phase === "opening" ? "#1e293b" : "#64748b"} strokeWidth="2.5" style={{transition: "all 0.5s ease"}}/>
        <rect x="100" y="190" width="20" height="16" rx="5" fill={phase === "spinning" || phase === "opening" ? "#0f172a" : "#334155"} stroke={phase === "spinning" || phase === "opening" ? "#1e293b" : "#64748b"} strokeWidth="2.5" style={{transition: "all 0.5s ease"}}/>
        <rect x="14" y="100" width="16" height="20" rx="5" fill={phase === "spinning" || phase === "opening" ? "#0f172a" : "#334155"} stroke={phase === "spinning" || phase === "opening" ? "#1e293b" : "#64748b"} strokeWidth="2.5" style={{transition: "all 0.5s ease"}}/>
        <rect x="190" y="100" width="16" height="20" rx="5" fill={phase === "spinning" || phase === "opening" ? "#0f172a" : "#334155"} stroke={phase === "spinning" || phase === "opening" ? "#1e293b" : "#64748b"} strokeWidth="2.5" style={{transition: "all 0.5s ease"}}/>
        {/* Wheel handle — rotates on unlock */}
        <g
          className={phase === "spinning" ? "wheel-spin" : ""}
          style={{ transformOrigin: "110px 110px" }}>
          <circle cx="110" cy="110" r="32" fill="#1e293b" stroke="#94a3b8" strokeWidth="5"/>
          {/* 8 spokes */}
          {[0,45,90,135].map(angle => (
            <line key={angle}
              x1={110 + 32 * Math.cos(angle * Math.PI / 180)} y1={110 + 32 * Math.sin(angle * Math.PI / 180)}
              x2={110 - 32 * Math.cos(angle * Math.PI / 180)} y2={110 - 32 * Math.sin(angle * Math.PI / 180)}
              stroke="#94a3b8" strokeWidth="4" strokeLinecap="round"/>
          ))}
          {/* Center knob */}
          <circle cx="110" cy="110" r="10" fill={phase === "spinning" ? "#f97316" : "#475569"} stroke="#94a3b8" strokeWidth="3" style={{transition: "fill 0.3s ease"}}/>
          {/* Outer grip marks */}
          {[0,60,120,180,240,300].map(angle => (
            <circle key={angle}
              cx={110 + 26 * Math.cos(angle * Math.PI / 180)} cy={110 + 26 * Math.sin(angle * Math.PI / 180)}
              r="3" fill="#64748b"/>
          ))}
        </g>
        {/* Rivets around door edge */}
        {[0,30,60,90,120,150,180,210,240,270,300,330].map(angle => (
          <circle key={angle}
            cx={110 + 84 * Math.cos(angle * Math.PI / 180)} cy={110 + 84 * Math.sin(angle * Math.PI / 180)}
            r="4" fill="#1e293b" stroke="#475569" strokeWidth="1.5"/>
        ))}
      </svg>
    </div>
  );
}

// ── Year Vault Safe Card ─────────────────────────────────────────────────────
function YearVaultCard({ year, fileCount, onSelect }: { year: number; fileCount?: number; onSelect: () => void }) {
  return (
    <button onClick={onSelect}
      className="group flex flex-col items-center gap-3 p-6 bg-card hover:bg-muted/60 border border-border hover:border-orange-500/40 rounded-xl transition-all duration-200 hover:scale-105">
      <svg width="120" height="150" viewBox="0 0 120 150"
        style={{ filter: "drop-shadow(0 4px 16px rgba(0,0,0,0.6))" }}
        className="group-hover:drop-shadow-[0_4px_20px_rgba(249,115,22,0.3)] transition-all">
        {/* Safe body */}
        <rect x="5" y="5" width="110" height="140" rx="8" fill="#1e293b" stroke="#334155" strokeWidth="3"/>
        {/* Bolts / corners */}
        {[[15,15],[105,15],[15,135],[105,135]].map(([cx,cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="5" fill="#0f172a" stroke="#475569" strokeWidth="1.5"/>
        ))}
        {/* Year display panel */}
        <rect x="15" y="18" width="90" height="28" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1.5"/>
        <text x="60" y="37" textAnchor="middle" fontSize="14" fontWeight="bold" fontFamily="monospace" fill="#f97316">{year}</text>
        {/* Door */}
        <circle cx="60" cy="95" r="42" fill="#0f172a" stroke="#475569" strokeWidth="4"/>
        <circle cx="60" cy="95" r="34" fill="#1e293b" stroke="#334155" strokeWidth="2"/>
        {/* Handle */}
        <circle cx="60" cy="95" r="14" fill="#1e293b" stroke="#94a3b8" strokeWidth="3"/>
        <line x1="60" y1="81" x2="60" y2="109" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round"/>
        <line x1="46" y1="95" x2="74" y2="95" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round"/>
        <circle cx="60" cy="95" r="4" fill="#475569"/>
        {/* Bolts */}
        {[[60,53],[60,137],[18,95],[102,95]].map(([cx,cy], i) => (
          <rect key={i} x={cx-6} y={cy-4} width="12" height="8" rx="2" fill="#334155" stroke="#475569" strokeWidth="1.5"/>
        ))}
        {/* Hinge */}
        <rect x="5" y="70" width="8" height="12" rx="3" fill="#334155" stroke="#64748b" strokeWidth="1.5"/>
        <rect x="5" y="95" width="8" height="12" rx="3" fill="#334155" stroke="#64748b" strokeWidth="1.5"/>
      </svg>
      <div className="text-center">
        <div className="text-lg font-bold text-foreground group-hover:text-orange-400 transition-colors">{year} Vault</div>
        {fileCount !== undefined && (
          <div className="text-xs text-muted-foreground mt-0.5">{fileCount} file{fileCount !== 1 ? "s" : ""}</div>
        )}
      </div>
    </button>
  );
}

// ── PIN Entry Screen ─────────────────────────────────────────────────────────
function PinEntry({ year, onUnlocked, onBack }: { year: number; onUnlocked: () => void; onBack: () => void }) {
  const [pin, setPin] = useState("");
  const [phase, setPhase] = useState<"idle" | "spinning" | "opening" | "wrong">("idle");
  const [status, setStatus] = useState("Enter PIN to access vault");

  const handleDigit = (d: string) => {
    if (pin.length >= 4 || phase !== "idle") return;
    const next = pin + d;
    setPin(next);
    if (next.length === 4) verify(next);
  };

  const verify = async (p: string) => {
    const r = await fetch("/api/hv/vault/pin/verify", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: p }),
    });
    if (r.ok) {
      setStatus("Unlocking vault…");
      setPhase("spinning");
      setTimeout(() => {
        setPhase("opening");
        setTimeout(() => onUnlocked(), 800);
      }, 1600);
    } else {
      setPhase("wrong");
      setStatus("Incorrect PIN — try again");
      setTimeout(() => { setPhase("idle"); setPin(""); setStatus("Enter PIN to access vault"); }, 800);
    }
  };

  const del = () => { if (phase !== "idle") return; setPin(p => p.slice(0, -1)); };

  return (
    <div className="flex flex-col items-center justify-center min-h-[70vh] gap-8">
      {/* Back */}
      <button onClick={onBack} className="absolute top-6 left-6 flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
        Back
      </button>

      {/* Year label */}
      <div className="text-center">
        <div className="text-sm font-bold text-orange-400 uppercase tracking-widest">{year} Vault</div>
        <p className={`mt-1 text-sm font-medium transition-colors ${phase === "wrong" ? "text-red-400" : phase === "spinning" || phase === "opening" ? "text-orange-400" : "text-muted-foreground"}`}>
          {status}
        </p>
      </div>

      {/* Vault door */}
      <div className="relative">
        <VaultDoor phase={phase} />
        {/* Glow ring */}
        {(phase === "spinning" || phase === "opening") && (
          <div className="absolute inset-0 rounded-full" style={{ boxShadow: "0 0 40px rgba(249,115,22,0.3)", borderRadius: "50%" }} />
        )}
      </div>

      {/* PIN dots */}
      <div className="flex items-center gap-4">
        {[0,1,2,3].map(i => (
          <div key={i} className={`w-5 h-5 rounded-full border-2 transition-all duration-200
            ${pin.length > i
              ? phase === "wrong" ? "bg-red-500 border-red-400 scale-110" : phase === "spinning" ? "bg-orange-500 border-orange-400 scale-110" : "bg-white border-white scale-110"
              : "bg-transparent border-border"}`} />
        ))}
      </div>

      {/* Number pad */}
      <div className="grid grid-cols-3 gap-3">
        {["1","2","3","4","5","6","7","8","9","","0","⌫"].map((k, i) => (
          k === "" ? <div key={i} /> :
          <button key={i}
            onClick={() => k === "⌫" ? del() : handleDigit(k)}
            disabled={phase !== "idle"}
            className={`w-16 h-16 rounded-2xl text-xl font-bold transition-all duration-150
              ${k === "⌫" ? "text-muted-foreground bg-muted hover:bg-muted hover:text-foreground" : "text-foreground bg-muted hover:bg-muted active:scale-95"}
              disabled:opacity-50 disabled:cursor-not-allowed border border-border hover:border-border`}>
            {k}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Folder / File Browser ────────────────────────────────────────────────────
type BreadcrumbStep =
  | { type: "root" }
  | { type: "section"; name: string }
  | { type: "month"; name: string; num: number }
  | { type: "order"; folder: string; orderId?: number };

function FolderBrowser({ year }: { year: number }) {
  const [crumbs, setCrumbs] = useState<BreadcrumbStep[]>([{ type: "root" }]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [uploading, setUploading] = useState(false);
  const [fileType, setFileType] = useState("other");
  const fileRef = useRef<HTMLInputElement>(null);

  const cur = crumbs[crumbs.length - 1];

  const folderPath = (): string => {
    const steps = crumbs.slice(1);
    return steps.map(s => {
      if (s.type === "section") return s.name;
      if (s.type === "month") return s.name;
      if (s.type === "order") return s.folder;
      return "";
    }).join("/");
  };

  const loadFiles = useCallback(async () => {
    if (cur.type !== "order") return;
    const params = new URLSearchParams({ year: String(year), folder_path: folderPath() });
    const r = await fetch(`/api/hv/vault/files?${params}`);
    if (r.ok) setFiles(await r.json());
  }, [crumbs, year]);

  const loadOrders = useCallback(async () => {
    if (cur.type !== "month") return;
    const monthStep = crumbs.find(s => s.type === "month") as { type: "month"; num: number } | undefined;
    if (!monthStep) return;
    const params = new URLSearchParams({ year: String(year), month: String(monthStep.num) });
    const r = await fetch(`/api/hv/vault/orders?${params}`);
    if (r.ok) setOrders(await r.json());
  }, [crumbs, year]);

  useEffect(() => { loadFiles(); }, [loadFiles]);
  useEffect(() => { loadOrders(); }, [loadOrders]);

  const navigate = (step: BreadcrumbStep) => setCrumbs(prev => [...prev, step]);
  const goTo = (idx: number) => setCrumbs(prev => prev.slice(0, idx + 1));

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    form.append("year", String(year));
    form.append("folder_path", folderPath());
    form.append("file_type", fileType);
    await fetch("/api/hv/vault/files", { method: "POST", body: form });
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    loadFiles();
  };

  const deleteFile = async (id: number) => {
    if (!confirm("Delete this file?")) return;
    await fetch(`/api/hv/vault/files/${id}`, { method: "DELETE" });
    loadFiles();
  };

  const FolderCard = ({ icon, name, subtitle, onClick }: { icon: string; name: string; subtitle?: string; onClick: () => void }) => (
    <button onClick={onClick}
      className="flex items-center gap-4 p-4 bg-card hover:bg-muted/60 border border-border hover:border-border rounded-xl transition-all text-left w-full group">
      <span className="text-3xl flex-shrink-0">{icon}</span>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-foreground group-hover:text-orange-400 transition-colors truncate">{name}</div>
        {subtitle && <div className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</div>}
      </div>
      <svg className="w-4 h-4 text-muted-foreground ml-auto flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
    </button>
  );

  return (
    <div className="space-y-5 max-w-4xl">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 flex-wrap">
        {crumbs.map((c, i) => (
          <div key={i} className="flex items-center gap-2">
            {i > 0 && <svg className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>}
            <button onClick={() => goTo(i)}
              className={`text-sm font-medium transition-colors ${i === crumbs.length - 1 ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {c.type === "root" ? `${year} Vault` : c.type === "order" ? c.folder : (c as any).name}
            </button>
          </div>
        ))}
      </div>

      {/* ── Root level: category folders ── */}
      {cur.type === "root" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FolderCard icon="💼" name="Sales Records" subtitle="Orders, contracts, invoices by month"
            onClick={() => navigate({ type: "section", name: "Sales Records" })} />
          <div className="flex items-center gap-4 p-4 bg-card/50 border border-dashed border-border rounded-xl">
            <span className="text-3xl opacity-30">📁</span>
            <div>
              <div className="text-sm font-medium text-muted-foreground">More folders coming soon</div>
              <div className="text-xs text-foreground mt-0.5">HR, Compliance, Finance…</div>
            </div>
          </div>
        </div>
      )}

      {/* ── Section (Sales Records): month folders ── */}
      {cur.type === "section" && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {MONTHS.map((month, i) => (
            <FolderCard key={month} icon="📅" name={month}
              subtitle={`${year}`}
              onClick={() => navigate({ type: "month", name: month, num: i + 1 })} />
          ))}
        </div>
      )}

      {/* ── Month level: order subfolders ── */}
      {cur.type === "month" && (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-border rounded-xl">
              <div className="text-3xl mb-2">📂</div>
              <p className="text-sm text-muted-foreground">No orders for this month</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {orders.map(o => {
                const lastName = o.customer_name ? o.customer_name.split(" ").pop() || o.customer_name : "Unknown";
                const folder = `${o.quote_id}_${lastName}`;
                return (
                  <FolderCard key={o.id} icon="🗂️"
                    name={folder}
                    subtitle={o.customer_name || o.quote_id}
                    onClick={() => navigate({ type: "order", folder, orderId: o.id })} />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Order level: files ── */}
      {cur.type === "order" && (
        <div className="space-y-4">
          {/* Upload bar */}
          <div className="flex items-center gap-3 bg-card border border-border rounded-xl p-4 flex-wrap">
            <select value={fileType} onChange={e => setFileType(e.target.value)}
              className="px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground focus:outline-none focus:border-orange-500 cursor-pointer">
              <option value="other">Other</option>
              <option value="contract">Contract</option>
              <option value="invoice">Invoice</option>
              <option value="rate_con">Rate Confirmation</option>
              <option value="title">Title</option>
              <option value="photo">Photo</option>
            </select>
            <label className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${uploading ? "bg-muted text-muted-foreground" : "bg-orange-500 hover:bg-orange-600 text-foreground"}`}>
              {uploading
                ? <><div className="w-4 h-4 border-2 border-muted-foreground/40 border-t-transparent rounded-full animate-spin" />Uploading…</>
                : <><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" /></svg>Upload File</>}
              <input ref={fileRef} type="file" className="hidden" onChange={upload} disabled={uploading} />
            </label>
            <span className="text-xs text-muted-foreground">Max 25 MB · PDF, images, docs</span>
          </div>

          {/* File list */}
          {files.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-border rounded-xl">
              <div className="text-3xl mb-2">📭</div>
              <p className="text-sm text-muted-foreground">No files yet — upload one above</p>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-background/40">
                    {["File", "Type", "Size", "Uploaded", ""].map(h => (
                      <th key={h} className="px-5 py-3 text-left text-xs font-bold text-muted-foreground uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {files.map(f => (
                    <tr key={f.id} className="border-b border-border/50 hover:bg-muted/20 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="text-xl">{fileIcon(f.mime_type)}</span>
                          <div>
                            <div className="text-sm font-medium text-foreground">{f.original_name || f.filename}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="text-xs font-semibold text-muted-foreground bg-muted border border-border px-2.5 py-1 rounded uppercase">{f.file_type}</span>
                      </td>
                      <td className="px-5 py-3.5 text-sm text-muted-foreground">{fmtSize(f.file_size)}</td>
                      <td className="px-5 py-3.5 text-sm text-muted-foreground">
                        {f.created_at ? format(parseISO(f.created_at), "MMM d, yyyy") : "—"}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3 justify-end">
                          <a href={`/api/hv/vault/files/${f.id}/download`} target="_blank" rel="noreferrer"
                            className="text-sm text-orange-400 hover:text-orange-300 font-semibold transition-colors">
                            Download
                          </a>
                          <button onClick={() => deleteFile(f.id)}
                            className="text-sm text-muted-foreground hover:text-red-400 transition-colors">
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main vault page ──────────────────────────────────────────────────────────
function VaultContent() {
  const [years, setYears] = useState<number[]>([]);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [unlocked, setUnlocked] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/hv/vault/years").then(r => r.json()).then(setYears).catch(() => {
      const cur = new Date().getFullYear();
      setYears([cur, cur - 1, cur - 2]);
    });
  }, []);

  // Unlocked vault → show folder browser
  if (unlocked !== null) {
    return (
      <div className="relative space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
              <span>🔓</span> {unlocked} Vault
            </h1>
            <p className="text-sm text-muted-foreground mt-1">Shared document storage for your team</p>
          </div>
          <button onClick={() => { setUnlocked(null); setSelectedYear(null); }}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-muted-foreground border border-border hover:border-border hover:text-foreground rounded-lg transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" /></svg>
            Lock Vault
          </button>
        </div>
        <FolderBrowser year={unlocked} />
      </div>
    );
  }

  // PIN entry for selected year
  if (selectedYear !== null) {
    return (
      <div className="relative">
        <h1 className="text-2xl font-bold text-foreground mb-2">Vault Access</h1>
        <PinEntry
          year={selectedYear}
          onUnlocked={() => setUnlocked(selectedYear)}
          onBack={() => setSelectedYear(null)} />
      </div>
    );
  }

  // Year selection grid
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Vault</h1>
        <p className="text-sm text-muted-foreground mt-1">Secure document storage. Select a year to access your records.</p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-6">
        {years.map(y => (
          <YearVaultCard key={y} year={y} onSelect={() => setSelectedYear(y)} />
        ))}
      </div>
      <div className="flex items-start gap-3 bg-card/60 border border-border rounded-xl px-5 py-4">
        <svg className="w-5 h-5 text-orange-400 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" /></svg>
        <div>
          <p className="text-sm font-semibold text-foreground">Default PIN is 1111</p>
          <p className="text-xs text-muted-foreground mt-0.5">You can change the vault PIN in settings. Access is shared across your team.</p>
        </div>
      </div>
    </div>
  );
}

export default function BrokerVault() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="Vault">
          <VaultContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
