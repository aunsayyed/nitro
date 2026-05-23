import { useEffect, useState } from "react";

interface CommStatsProps {
  leadId: number;
  refreshKey?: number;
}

interface Stats {
  calls: number;
  sms: number;
  emails: number;
}

export function CommStats({ leadId, refreshKey }: CommStatsProps) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const r = await fetch(`/api/hv/leads/${leadId}/comm-stats`);
        if (!r.ok) throw new Error("Failed to load");
        const data = await r.json();
        if (!cancel) { setStats(data); setError(null); }
      } catch (err: any) {
        if (!cancel) setError(err.message || "Failed to load");
      }
    })();
    return () => { cancel = true; };
  }, [leadId, refreshKey]);

  const items = [
    {
      key: "calls",
      label: "Calls",
      value: stats?.calls ?? 0,
      color: "#FF6633",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
        </svg>
      ),
    },
    {
      key: "emails",
      label: "Emails",
      value: stats?.emails ?? 0,
      color: "#2563EB",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
        </svg>
      ),
    },
    {
      key: "sms",
      label: "Texts",
      value: stats?.sms ?? 0,
      color: "#059669",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="bg-card border border-border rounded-2xl p-4" data-testid="section-comm-stats">
      <div className="flex items-center justify-between mb-3">
        <div className="text-sm font-bold text-foreground flex items-center gap-2">
          <svg className="w-4 h-4 text-[#FF6633]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5m.75-9l3-3 2.148 2.148A12.061 12.061 0 0116.5 7.605" />
          </svg>
          Communication Activity
        </div>
        {error && <div className="text-xs text-red-400" data-testid="text-comm-stats-error">{error}</div>}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {items.map(it => (
          <div
            key={it.key}
            className="flex items-center gap-3 p-3 rounded-xl bg-muted/40 border border-border"
            data-testid={`stat-comm-${it.key}`}
          >
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: it.color }}
            >
              {it.icon}
            </div>
            <div className="min-w-0">
              <div className="text-xl font-bold text-foreground leading-none" data-testid={`text-comm-${it.key}-count`}>
                {it.value}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 uppercase tracking-wide font-semibold">{it.label}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
