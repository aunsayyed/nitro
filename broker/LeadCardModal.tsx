import { useEffect, useState } from "react";
import { Link } from "wouter";

interface LeadCardModalProps {
  leadId: number;
  open: boolean;
  onClose: () => void;
}

export function LeadCardModal({ leadId, open, onClose }: LeadCardModalProps) {
  const [lead, setLead] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !leadId) return;
    setLoading(true);
    fetch(`/api/hv/leads/${leadId}`)
      .then(r => r.json())
      .then(data => { setLead(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, [open, leadId]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" data-testid="modal-lead-card">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-card border border-border rounded-xl shadow-2xl max-w-2xl w-full max-h-[85vh] overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <div>
            <div className="text-base font-bold text-foreground" data-testid="text-modal-customer-name">
              {lead?.name || (loading ? "Loading…" : "Lead")}
            </div>
            {lead?.quote_id && (
              <div className="text-xs text-muted-foreground">Quote #{lead.quote_id}</div>
            )}
          </div>
          <button onClick={onClose} data-testid="button-close-lead-modal" className="text-muted-foreground hover:text-foreground p-1">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          {loading && <div className="text-sm text-muted-foreground text-center py-8">Loading…</div>}
          {!loading && lead && (
            <>
              {/* Contact */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Phone</div>
                  <div className="text-foreground" data-testid="text-modal-phone">{lead.phone || "—"}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Email</div>
                  <div className="text-foreground truncate" data-testid="text-modal-email">{lead.email || "—"}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Status</div>
                  <div className="text-foreground capitalize" data-testid="text-modal-status">{(lead.kanban_status || lead.status || "new").replace(/_/g, " ")}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Total Charge</div>
                  <div className="text-foreground font-semibold" data-testid="text-modal-total">
                    {lead.total_price ? `$${Number(lead.total_price).toLocaleString()}` : "—"}
                  </div>
                </div>
              </div>

              {/* Route */}
              <div className="border-t border-border pt-3 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Pickup</div>
                  <div className="text-foreground" data-testid="text-modal-pickup">
                    {[lead.pickup_city, lead.pickup_state].filter(Boolean).join(", ") || "—"}
                  </div>
                  {lead.pickup_zip && <div className="text-xs text-muted-foreground">{lead.pickup_zip}</div>}
                </div>
                <div>
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Dropoff</div>
                  <div className="text-foreground" data-testid="text-modal-dropoff">
                    {[lead.dropoff_city, lead.dropoff_state].filter(Boolean).join(", ") || "—"}
                  </div>
                  {lead.dropoff_zip && <div className="text-xs text-muted-foreground">{lead.dropoff_zip}</div>}
                </div>
              </div>

              {/* Vehicles */}
              {lead.vehicles?.length > 0 && (
                <div className="border-t border-border pt-3">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Vehicles ({lead.vehicles.length})</div>
                  <div className="space-y-1.5 text-sm">
                    {lead.vehicles.map((v: any) => (
                      <div key={v.id} className="flex justify-between items-center bg-muted/40 rounded-lg px-3 py-2" data-testid={`row-modal-vehicle-${v.id}`}>
                        <div className="text-foreground">
                          {[v.year, v.make, v.model].filter(Boolean).join(" ")}
                        </div>
                        {v.size && <div className="text-xs text-muted-foreground capitalize">{v.size}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {lead.notes && (
                <div className="border-t border-border pt-3">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Internal Notes</div>
                  <div className="text-sm text-foreground whitespace-pre-wrap" data-testid="text-modal-notes">{lead.notes}</div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="border-t border-border p-3 flex justify-end">
          <Link
            href={`/broker/leads/${leadId}`}
            data-testid="link-modal-go-to-lead"
            className="text-sm px-4 py-2 bg-[#FF6633] text-white rounded-lg font-semibold hover:bg-[#FF6633]/90 flex items-center gap-1.5"
          >
            Go to lead page
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
          </Link>
        </div>
      </div>
    </div>
  );
}
