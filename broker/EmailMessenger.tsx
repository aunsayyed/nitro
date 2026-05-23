import { useEffect, useState } from "react";
import { Link } from "wouter";

interface EmailTemplate {
  id: number;
  name: string;
  subject: string;
  body: string;
}

interface EmailMessengerProps {
  leadId: number;
  defaultTo?: string;
  customerName?: string;
  onSent?: () => void;
}

function fillTokens(text: string, ctx: Record<string, string>) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => ctx[k] ?? "");
}

export function EmailMessenger({ leadId, defaultTo, customerName, onSent }: EmailMessengerProps) {
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [templateId, setTemplateId] = useState<string>("");
  const [to, setTo] = useState(defaultTo || "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  useEffect(() => { setTo(defaultTo || ""); }, [defaultTo]);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/hv/email-templates`);
        if (!r.ok) return;
        setTemplates(await r.json());
      } catch {}
    })();
  }, []);

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    if (!id) return;
    const t = templates.find(x => String(x.id) === id);
    if (!t) return;
    const ctx = { customer_name: customerName || "", lead_id: String(leadId) };
    setSubject(fillTokens(t.subject || "", ctx));
    setBody(fillTokens(t.body || "", ctx));
  };

  const send = async () => {
    if (!to.trim() || !subject.trim() || !body.trim() || sending) return;
    setSending(true); setError(null); setOkMsg(null);
    try {
      const r = await fetch(`/api/hv/leads/${leadId}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: to.trim(), subject: subject.trim(), body }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { setError(data?.error || "Failed to send"); return; }
      setOkMsg("Email sent.");
      setSubject(""); setBody(""); setTemplateId("");
      if (onSent) onSent();
    } catch (err: any) {
      setError(err?.message || "Failed to send");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl p-3 space-y-2" data-testid="email-messenger">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-foreground">Email</div>
        {templates.length > 0 ? (
          <select
            value={templateId}
            onChange={e => applyTemplate(e.target.value)}
            data-testid="select-email-template"
            className="text-xs px-2 py-1 bg-muted border border-border rounded-lg text-foreground focus:outline-none focus:border-[#FF6633]"
          >
            <option value="">Choose template…</option>
            {templates.map(t => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        ) : (
          <Link
            href="/broker/settings?tab=emails"
            data-testid="link-create-email-template"
            className="text-xs text-[#FF6633] hover:underline font-semibold flex items-center gap-1"
            title="No email templates yet — create one in Settings"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Add templates
          </Link>
        )}
      </div>
      <input
        type="email"
        value={to}
        onChange={e => setTo(e.target.value)}
        placeholder="recipient@example.com"
        data-testid="input-email-to"
        className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
      />
      <input
        type="text"
        value={subject}
        onChange={e => setSubject(e.target.value)}
        placeholder="Subject"
        data-testid="input-email-subject"
        className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
      />
      <textarea
        value={body}
        onChange={e => setBody(e.target.value)}
        placeholder="Write your message…"
        rows={6}
        data-testid="input-email-body"
        className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633] resize-y"
      />
      {error && <div className="text-xs text-red-400" data-testid="text-email-error">{error}</div>}
      {okMsg && <div className="text-xs text-emerald-400" data-testid="text-email-ok">{okMsg}</div>}
      <div className="flex justify-end">
        <button
          onClick={send}
          disabled={!to.trim() || !subject.trim() || !body.trim() || sending}
          data-testid="button-send-email"
          className="px-4 py-2 bg-[#FF6633] text-white rounded-lg text-sm font-semibold hover:bg-[#FF6633]/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.125A59.769 59.769 0 0121.485 12 59.768 59.768 0 013.27 20.875L5.999 12zm0 0h7.5" />
          </svg>
          {sending ? "Sending…" : "Send Email"}
        </button>
      </div>
    </div>
  );
}
