import { useState, useEffect, useRef } from "react";
import { Phone, PhoneOff, Mic, MicOff, Volume2, Grid3x3, UserCircle2, Loader2, X } from "lucide-react";

type DialerState = "calling" | "in_call" | "ended";

const fmtPhone = (raw: string | null | undefined): string => {
  if (!raw) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11 && digits[0] === "1") return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  return raw;
};

const fmtDuration = (s: number): string => {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
};

const OUTCOMES = [
  { key: "answered", label: "Answered", color: "bg-emerald-500" },
  { key: "voicemail", label: "Voicemail", color: "bg-amber-500" },
  { key: "no_answer", label: "No Answer", color: "bg-slate-500" },
  { key: "busy", label: "Busy", color: "bg-orange-500" },
  { key: "wrong_number", label: "Wrong #", color: "bg-rose-500" },
];

interface CallOverlayProps {
  contactName: string;
  phone: string;
  leadId?: number;
  onClose: () => void;
}

export function CallOverlay({ contactName, phone, leadId, onClose }: CallOverlayProps) {
  const [state, setState] = useState<DialerState>("calling");
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [showDisp, setShowDisp] = useState(false);
  const [outcome, setOutcome] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [logging, setLogging] = useState(false);
  const [logErr, setLogErr] = useState<string | null>(null);
  const tickRef = useRef<number | null>(null);
  const startedAt = useRef<number>(Date.now());
  const cardRef = useRef<HTMLDivElement | null>(null);
  const endBtnRef = useRef<HTMLButtonElement | null>(null);
  const firstOutcomeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  // Simulate ring → connect after 2s
  useEffect(() => {
    const t = setTimeout(() => {
      setState("in_call");
      startedAt.current = Date.now();
    }, 2000);
    return () => clearTimeout(t);
  }, []);

  // Tick duration while in call
  useEffect(() => {
    if (state !== "in_call") return;
    tickRef.current = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 1000);
    return () => { if (tickRef.current) window.clearInterval(tickRef.current); };
  }, [state]);

  // Remember caller's focused element so we can restore it on close.
  // We deliberately DO NOT lock body scroll — the dialer is a floating widget
  // and the broker should be able to keep reading the page while the call is up.
  useEffect(() => {
    previouslyFocused.current = (document.activeElement as HTMLElement) || null;
    return () => {
      try { previouslyFocused.current?.focus({ preventScroll: true }); } catch { /* noop */ }
    };
  }, []);

  // Move initial focus into the dialog so keyboard users land inside it.
  // In-call view → focus the End button (most likely action).
  // Disposition view → focus the first outcome chip (Save is disabled until outcome chosen).
  useEffect(() => {
    const t = setTimeout(() => {
      const target = showDisp ? firstOutcomeBtnRef.current : endBtnRef.current;
      target?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(t);
  }, [showDisp]);

  // Esc to close + lightweight focus trap (Tab cycles within the card)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab" || !cardRef.current) return;
      const focusables = cardRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const endCall = () => {
    if (tickRef.current) window.clearInterval(tickRef.current);
    setState("ended");
    if (leadId) setShowDisp(true);
    else onClose();
  };

  const submitDisposition = async () => {
    if (!outcome || !leadId) { onClose(); return; }
    setLogging(true);
    setLogErr(null);
    try {
      const r = await fetch("/api/hv/dialer/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ lead_id: leadId, outcome, notes: notes || null, duration_seconds: seconds }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({} as any));
        throw new Error(e?.error || `Failed to save (status ${r.status})`);
      }
      onClose();
    } catch (err: any) {
      setLogErr(err?.message || "Failed to save call log. Please try again.");
    } finally {
      setLogging(false);
    }
  };

  const skipDisposition = () => onClose();

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[100] pointer-events-none" data-testid="overlay-floating-dialer" role="dialog" aria-label={`Call with ${contactName}`}>
      {/* iPhone-style floating call card — non-modal so the broker can keep using the page */}
      <div ref={cardRef} className="pointer-events-auto relative w-[300px] sm:w-[320px] rounded-[36px] overflow-hidden shadow-[0_30px_80px_-15px_rgba(0,0,0,0.7)] animate-in zoom-in-95 slide-in-from-bottom-4 duration-200" style={{ background: "linear-gradient(180deg, #1f2937 0%, #0b1220 60%, #000 100%)" }}>
        {/* Dynamic-island-style notch */}
        <div className="pt-3 pb-1 flex justify-center">
          <div className="w-24 h-6 rounded-full bg-black/80" />
        </div>

        {/* Status bar (decorative) */}
        <div className="px-6 -mt-5 pb-1 flex items-center justify-between text-[10px] text-white/60 font-medium">
          <span className="ml-1">●●● Cellular</span>
          <span>HD</span>
        </div>

        {showDisp ? (
          /* ── Disposition (post-call quick log) ── */
          <div className="px-6 pt-4 pb-7 text-white">
            <p className="text-xs text-white/60 uppercase tracking-wider font-bold">Call Ended</p>
            <p className="text-lg font-semibold mt-0.5" data-testid="text-dialer-contact">{contactName}</p>
            <p className="text-xs text-white/60">Duration {fmtDuration(seconds)}</p>

            <p className="text-[11px] text-white/70 font-bold uppercase tracking-wider mt-5 mb-2">Outcome</p>
            <div className="grid grid-cols-2 gap-2">
              {OUTCOMES.map((o, i) => (
                <button key={o.key} ref={i === 0 ? firstOutcomeBtnRef : undefined} onClick={() => setOutcome(o.key)} data-testid={`button-outcome-${o.key}`}
                  className={`text-xs font-semibold py-2.5 rounded-xl border transition-all ${outcome === o.key ? `${o.color} text-white border-transparent` : "bg-white/5 border-white/10 text-white/80 hover:bg-white/10"}`}>
                  {o.label}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-white/70 font-bold uppercase tracking-wider mt-4 mb-1.5">Notes (optional)</p>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Quick note about the call…"
              data-testid="input-call-notes"
              className="w-full bg-white/5 border border-white/10 rounded-xl text-sm text-white px-3 py-2 placeholder-white/30 focus:outline-none focus:border-white/30 resize-none" />

            {logErr && (
              <div className="mt-3 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" data-testid="text-disposition-error" role="alert">
                {logErr}
              </div>
            )}

            <div className="flex gap-2 mt-4">
              <button onClick={skipDisposition} data-testid="button-skip-disposition"
                className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-white/80 text-sm font-semibold hover:bg-white/10">
                Skip
              </button>
              <button onClick={submitDisposition} disabled={!outcome || logging} data-testid="button-save-disposition"
                className="flex-1 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white text-sm font-bold flex items-center justify-center gap-2">
                {logging ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Avatar */}
            <div className="flex justify-center mt-6 mb-4">
              <div className="w-24 h-24 rounded-full bg-gradient-to-br from-slate-300 to-slate-500 flex items-center justify-center shadow-xl ring-4 ring-white/5">
                <UserCircle2 className="h-16 w-16 text-white/80" strokeWidth={1.2} />
              </div>
            </div>

            {/* Name + number + status */}
            <div className="text-center px-6">
              <p className="text-2xl font-semibold text-white tracking-tight" data-testid="text-dialer-contact">{contactName || "Unknown"}</p>
              <p className="text-base text-white/70 mt-1" data-testid="text-dialer-number">{fmtPhone(phone)}</p>
              <p className="mt-2 text-sm text-white/50 flex items-center justify-center gap-1.5" data-testid="text-dialer-status">
                {state === "calling" && <><span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> calling…</>}
                {state === "in_call" && <span className="font-mono">{fmtDuration(seconds)}</span>}
              </p>
            </div>

            {/* Action grid (mute / keypad / speaker) */}
            <div className="grid grid-cols-3 gap-4 mt-7 px-8">
              <ActionButton
                icon={muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
                label={muted ? "Unmute" : "Mute"}
                active={muted}
                onClick={() => setMuted(m => !m)}
                testId="button-call-mute"
              />
              <ActionButton
                icon={<Grid3x3 className="h-6 w-6" />}
                label="Keypad"
                disabled
                onClick={() => {}}
              />
              <ActionButton
                icon={<Volume2 className="h-6 w-6" />}
                label={speaker ? "Speaker" : "Audio"}
                active={speaker}
                onClick={() => setSpeaker(s => !s)}
                testId="button-call-speaker"
              />
            </div>

            {/* End call button */}
            <div className="flex justify-center my-7">
              <button ref={endBtnRef} onClick={endCall} data-testid="button-end-call"
                className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 active:scale-95 text-white flex items-center justify-center shadow-[0_8px_24px_-4px_rgba(239,68,68,0.6)] transition-all focus:outline-none focus:ring-4 focus:ring-red-500/50"
                aria-label="End call">
                <PhoneOff className="h-7 w-7" />
              </button>
            </div>
          </>
        )}

        {/* Tiny close X (escape hatch — top right of card) */}
        {!showDisp && (
          <button onClick={onClose} aria-label="Close dialer" data-testid="button-close-dialer"
            className="absolute top-4 right-4 w-7 h-7 rounded-full bg-white/5 border border-white/10 text-white/40 hover:text-white/80 hover:bg-white/10 flex items-center justify-center transition-colors">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function ActionButton({ icon, label, active, disabled, onClick, testId }: { icon: React.ReactNode; label: string; active?: boolean; disabled?: boolean; onClick: () => void; testId?: string }) {
  return (
    <button onClick={onClick} disabled={disabled} data-testid={testId}
      className={`flex flex-col items-center gap-1.5 transition-all ${disabled ? "opacity-30 cursor-not-allowed" : "hover:scale-105 active:scale-95"}`}>
      <span className={`w-14 h-14 rounded-full flex items-center justify-center border ${active ? "bg-white text-slate-900 border-white" : "bg-white/10 text-white border-white/15"}`}>
        {icon}
      </span>
      <span className="text-[10px] font-medium text-white/70 uppercase tracking-wider">{label}</span>
    </button>
  );
}

/**
 * Compact phone-icon trigger for use inline next to a phone number.
 * Renders a phone icon button; opens CallOverlay when clicked.
 *
 * Usage:
 *   <DialerTrigger contactName={lead.name} phone={lead.phone} leadId={lead.id} />
 */
export function DialerTrigger({ contactName, phone, leadId, size = "sm", className = "" }: { contactName: string; phone: string | null | undefined; leadId?: number; size?: "sm" | "md"; className?: string; }) {
  const [open, setOpen] = useState(false);
  if (!phone) return null;
  const dim = size === "md" ? "w-7 h-7" : "w-6 h-6";
  const icon = size === "md" ? "h-3.5 w-3.5" : "h-3 w-3";
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        aria-label={`Call ${contactName}`}
        title={`Call ${contactName}`}
        data-testid={leadId ? `button-call-lead-${leadId}` : "button-call"}
        className={`${dim} inline-flex items-center justify-center rounded-full bg-emerald-500/15 hover:bg-emerald-500 text-emerald-500 hover:text-white border border-emerald-500/30 hover:border-emerald-500 transition-all ${className}`}
      >
        <Phone className={icon} />
      </button>
      {open && <CallOverlay contactName={contactName} phone={phone} leadId={leadId} onClose={() => setOpen(false)} />}
    </>
  );
}
