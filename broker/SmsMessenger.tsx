import { useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";

export interface SmsMessage {
  id: number;
  lead_id: number;
  phone: string;
  direction: "inbound" | "outbound";
  body: string;
  sent_by: number | null;
  status: string;
  error: string | null;
  created_at: string;
}

interface SmsMessengerProps {
  leadId: number;
  customerName?: string;
  customerPhone?: string;
  onOpenLead?: () => void;
  onSent?: () => void;
  className?: string;
  compact?: boolean;
}

function formatPhone(phone?: string) {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "").slice(-10);
  if (digits.length !== 10) return phone;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export function SmsMessenger({ leadId, customerName, customerPhone, onOpenLead, onSent, className, compact }: SmsMessengerProps) {
  const [messages, setMessages] = useState<SmsMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadMessages = async () => {
    try {
      const r = await fetch(`/api/hv/leads/${leadId}/sms`);
      if (!r.ok) throw new Error("Failed to load");
      const data = await r.json();
      setMessages(data);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err.message || "Could not load messages");
    }
  };

  useEffect(() => {
    if (!leadId) return;
    loadMessages();
    const t = setInterval(loadMessages, 10000);
    return () => clearInterval(t);
  }, [leadId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const r = await fetch(`/api/hv/leads/${leadId}/sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setSendError(data?.error || "Failed to send");
      } else {
        setDraft("");
        await loadMessages();
        if (onSent) onSent();
      }
    } catch (err: any) {
      setSendError(err.message || "Failed to send");
    } finally {
      setSending(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className={`flex flex-col bg-card border border-border rounded-xl overflow-hidden ${className || ""}`} data-testid="sms-messenger">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-muted/40">
        <div className="min-w-0">
          <div className="text-sm font-bold text-foreground truncate" data-testid="text-sms-customer-name">
            {customerName || "Customer"}
          </div>
          <div className="text-xs text-muted-foreground" data-testid="text-sms-customer-phone">
            {formatPhone(customerPhone)}
          </div>
        </div>
        {onOpenLead && (
          <button
            onClick={onOpenLead}
            data-testid="button-open-lead"
            className="text-xs px-3 py-1.5 bg-[#FF6633]/12 text-[#FF6633] rounded-lg hover:bg-[#FF6633]/20 font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
            Open Lead
          </button>
        )}
      </div>

      {/* Message list */}
      <div ref={scrollRef} className={`overflow-y-auto p-4 space-y-2 ${compact ? "max-h-[420px] min-h-[320px]" : "flex-1 min-h-0"}`} data-testid="list-sms-messages">
        {loadError && (
          <div className="text-xs text-red-400 text-center py-2" data-testid="text-sms-load-error">{loadError}</div>
        )}
        {!loadError && messages.length === 0 && (
          <div className="text-xs text-muted-foreground text-center py-10" data-testid="text-sms-empty">
            No messages yet. Send the first SMS below.
          </div>
        )}
        {messages.map(m => (
          <div key={m.id} className={`flex ${m.direction === "outbound" ? "justify-end" : "justify-start"}`} data-testid={`row-sms-${m.id}`}>
            <div className={`max-w-[78%] px-3 py-2 rounded-2xl text-sm leading-snug shadow-sm ${
              m.direction === "outbound"
                ? "bg-[#FF6633] text-white rounded-br-sm"
                : "bg-muted text-foreground rounded-bl-sm"
            }`}>
              <div className="whitespace-pre-wrap break-words">{m.body}</div>
              <div className={`text-[10px] mt-1 ${m.direction === "outbound" ? "text-white/70" : "text-muted-foreground"}`}>
                {format(parseISO(m.created_at), "MMM d, h:mm a")}
                {m.status === "failed" && <span className="ml-1 font-bold">· failed</span>}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Composer */}
      <div className="border-t border-border p-3 bg-card">
        {sendError && (
          <div className="text-xs text-red-400 mb-2" data-testid="text-sms-send-error">{sendError}</div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Type a message…"
            rows={2}
            data-testid="input-sms-body"
            className="flex-1 px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633] resize-none"
          />
          <button
            onClick={send}
            disabled={!draft.trim() || sending}
            data-testid="button-send-sms"
            className="px-4 py-2 bg-[#FF6633] text-white rounded-lg text-sm font-semibold hover:bg-[#FF6633]/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.125A59.769 59.769 0 0121.485 12 59.768 59.768 0 013.27 20.875L5.999 12zm0 0h7.5" />
            </svg>
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}
