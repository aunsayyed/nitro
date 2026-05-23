import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { BrokerAuthProvider, BrokerShell, RequireHvAuth } from "./broker-shell";
import { SmsMessenger } from "@/components/broker/SmsMessenger";
import { LeadCardModal } from "@/components/broker/LeadCardModal";

interface SmsThread {
  lead_id: number;
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  quote_id: string | null;
  kanban_status: string | null;
  order_id: number | null;
  order_number: string | null;
  last_message: string | null;
  last_direction: string | null;
  last_at: string | null;
  unread_count: number;
}

function relativeTime(iso: string | null) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  return format(parseISO(iso), "MMM d");
}

function SmsContent() {
  const [threads, setThreads] = useState<SmsThread[]>([]);
  const [activeLeadId, setActiveLeadId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [showLeadModal, setShowLeadModal] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadThreads = async () => {
    try {
      const r = await fetch("/api/hv/sms/threads");
      if (!r.ok) throw new Error();
      const data = await r.json();
      setThreads(data);
      if (data.length && activeLeadId === null) setActiveLeadId(data[0].lead_id);
    } catch {
      /* keep prior */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadThreads();
    const t = setInterval(loadThreads, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = threads.filter(t => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (t.customer_name || "").toLowerCase().includes(q) ||
      (t.phone || "").toLowerCase().includes(q) ||
      (t.order_number || "").toLowerCase().includes(q) ||
      (t.quote_id || "").toLowerCase().includes(q)
    );
  });

  const active = threads.find(t => t.lead_id === activeLeadId);

  return (
    <div className="max-w-7xl mx-auto h-[calc(100vh-9rem)] flex flex-col">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-foreground" data-testid="text-sms-page-title">SMS</h1>
        <p className="text-sm text-muted-foreground">Conversations with customers across all your leads.</p>
      </div>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 min-h-0">
        {/* Threads list (left) */}
        <div className="bg-card border border-border rounded-xl flex flex-col overflow-hidden">
          <div className="p-3 border-b border-border">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name, phone, or order #"
              data-testid="input-sms-search"
              className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-[#FF6633]"
            />
          </div>
          <div className="flex-1 overflow-y-auto" data-testid="list-sms-threads">
            {loading && (
              <div className="p-6 text-sm text-muted-foreground text-center">Loading conversations…</div>
            )}
            {!loading && filtered.length === 0 && (
              <div className="p-6 text-sm text-muted-foreground text-center" data-testid="text-sms-threads-empty">
                {threads.length === 0 ? "No leads yet. Create a lead to start texting." : "No matches."}
              </div>
            )}
            {filtered.map(t => {
              const active = t.lead_id === activeLeadId;
              return (
                <button
                  key={t.lead_id}
                  onClick={() => setActiveLeadId(t.lead_id)}
                  data-testid={`button-thread-${t.lead_id}`}
                  className={`w-full text-left px-4 py-3 border-b border-border/60 hover:bg-muted/40 transition-colors ${active ? "bg-[#FF6633]/8" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-0.5">
                    <div className="font-semibold text-sm text-foreground truncate" data-testid={`text-thread-name-${t.lead_id}`}>
                      {t.customer_name || "Unknown"}
                    </div>
                    <div className="text-[10px] text-muted-foreground whitespace-nowrap">
                      {relativeTime(t.last_at)}
                    </div>
                  </div>
                  <div className="text-[11px] text-muted-foreground mb-1" data-testid={`text-thread-meta-${t.lead_id}`}>
                    {t.order_number ? `Order ${t.order_number}` : t.quote_id ? `Quote ${t.quote_id}` : "Lead"}
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <div className="text-xs text-muted-foreground line-clamp-1 flex-1" data-testid={`text-thread-preview-${t.lead_id}`}>
                      {t.last_direction === "outbound" && <span className="text-foreground/50">You: </span>}
                      {t.last_message || "—"}
                    </div>
                    {Number(t.unread_count) > 0 && (
                      <span className="text-[10px] font-bold bg-[#FF6633] text-white rounded-full px-1.5 py-0.5 min-w-[18px] text-center" data-testid={`badge-unread-${t.lead_id}`}>
                        {t.unread_count}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Messenger (right) */}
        <div className="min-h-0">
          {active ? (
            <SmsMessenger
              key={active.lead_id}
              leadId={active.lead_id}
              customerName={active.customer_name || undefined}
              customerPhone={active.phone || undefined}
              onOpenLead={() => setShowLeadModal(true)}
              className="h-full"
            />
          ) : (
            <div className="h-full bg-card border border-border rounded-xl flex items-center justify-center text-sm text-muted-foreground" data-testid="text-sms-no-thread">
              Select a conversation to start messaging.
            </div>
          )}
        </div>
      </div>

      {active && (
        <LeadCardModal
          leadId={active.lead_id}
          open={showLeadModal}
          onClose={() => setShowLeadModal(false)}
        />
      )}
    </div>
  );
}

export default function BrokerSms() {
  return (
    <BrokerAuthProvider>
      <RequireHvAuth>
        <BrokerShell title="SMS">
          <SmsContent />
        </BrokerShell>
      </RequireHvAuth>
    </BrokerAuthProvider>
  );
}
