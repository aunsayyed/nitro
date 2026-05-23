import { useState, useEffect, createContext, useContext } from "react";
import { useLocation, Link } from "wouter";
import { ThemeToggle } from "@/components/theme-toggle";
import { NotificationBell } from "@/components/notification-bell";
import { VinnyChat } from "@/components/vinny-chat";
import { VersionBadge } from "@/components/version-badge";

export interface HvUser {
  id: string; name: string; email: string; role: string;
  companyId: number; companyName: string; dot?: string; mc?: string;
}

const AuthCtx = createContext<{ user: HvUser | null; loading: boolean; refetch: () => void }>({ user: null, loading: true, refetch: () => {} });
export const useHvAuth = () => useContext(AuthCtx);

export function BrokerAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<HvUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refetch = async () => {
    try {
      const r = await fetch("/api/hv/auth/me");
      if (r.ok) setUser(await r.json());
      else setUser(null);
    } catch { setUser(null); }
    setLoading(false);
  };

  useEffect(() => { refetch(); }, []);
  return <AuthCtx.Provider value={{ user, loading, refetch }}>{children}</AuthCtx.Provider>;
}

export function RequireHvAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useHvAuth();
  const [, nav] = useLocation();
  useEffect(() => { if (!loading && !user) nav("/broker/login"); }, [user, loading]);
  if (loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-[#FF6633] border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!user) return null;
  return <>{children}</>;
}

type NavItem = { href: string; label: string; iconPath: string; superOnly?: boolean };
type NavGroup = { label: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Pipeline",
    items: [
      { href: "/broker/dashboard", label: "Dashboard", iconPath: "M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" },
      { href: "/broker/tasks", label: "Tasks", iconPath: "M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.063 2.522-.19 3.755A2.25 2.25 0 0118.572 17.71c-1.39.123-2.795.184-4.215.184a48.21 48.21 0 01-4.215-.184 2.25 2.25 0 01-2.238-1.955A48.225 48.225 0 017.5 12c0-1.268.063-2.522.19-3.755A2.25 2.25 0 019.928 6.29c1.39-.123 2.795-.184 4.215-.184 1.42 0 2.825.061 4.215.184a2.25 2.25 0 012.238 1.955c.127 1.233.19 2.487.19 3.755z" },
      { href: "/broker/leads", label: "Leads", iconPath: "M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" },
      { href: "/broker/orders", label: "Orders", iconPath: "M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" },
      { href: "/broker/ratescout", label: "RateScout", iconPath: "M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" },
      { href: "/broker/loadboard", label: "Load Board", iconPath: "M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" },
      { href: "/broker/dispatch", label: "Dispatch", iconPath: "M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" },
    ],
  },
  {
    label: "Communications",
    items: [
      { href: "/broker/dialer", label: "Dialer", iconPath: "M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" },
      { href: "/broker/sms", label: "SMS", iconPath: "M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" },
      { href: "/broker/marketing", label: "Marketing & Email", iconPath: "M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" },
    ],
  },
  {
    label: "Network",
    items: [
      { href: "/broker/carriers", label: "Carriers", iconPath: "M9 6.75h6m-6 3h6m-6 3h3m-7.5 9V6.108c0-1.135.845-2.098 1.976-2.192.373-.03.748-.057 1.123-.08M15.75 18h2.25c.621 0 1.125-.504 1.125-1.125V12.75c0-.621-.504-1.125-1.125-1.125h-2.25M3.375 5.5h2.25" },
      { href: "/broker/market-iq", label: "Rate Intelligence", iconPath: "M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/broker/commissions", label: "Commissions", iconPath: "M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" },
      { href: "/broker/accounting", label: "Accounting", iconPath: "M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z" },
      { href: "/broker/payments", label: "Payments", iconPath: "M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/broker/reports", label: "Reports", iconPath: "M9 17v-2a4 4 0 014-4h0a4 4 0 014 4v2M3 7v10a2 2 0 002 2h14a2 2 0 002-2V7m-9 6h.01M3 7l9-4 9 4M3 7h18" },
      { href: "/broker/settings", label: "Settings", iconPath: "M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" },
      { href: "/broker/vault", label: "Vault", iconPath: "M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" },
      { href: "/broker/users", label: "Users", iconPath: "M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z", superOnly: true },
    ],
  },
];

function NavLink({ item, active, onClick, badge }: { item: NavItem; active: boolean; onClick?: () => void; badge?: number }) {
  return (
    <Link
      href={item.href}
      data-testid={`nav-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
      onClick={onClick}
      className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
        active
          ? "bg-[#FF6633]/12 text-[#FF6633]"
          : "text-muted-foreground hover:text-foreground hover:bg-muted"
      }`}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d={item.iconPath} />
      </svg>
      <span className="flex-1">{item.label}</span>
      {badge && badge > 0 ? (
        <span
          className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#FF6633] text-white text-[10px] font-bold leading-none"
          data-testid={`nav-badge-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
        >
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </Link>
  );
}

export function BrokerShell({ children, title }: { children: React.ReactNode; title?: string }) {
  const { user } = useHvAuth();
  const [loc, nav] = useLocation();
  const [sideOpen, setSideOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [navBadges, setNavBadges] = useState<Record<string, number>>({});
  const [vinnyOpen, setVinnyOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const fetchBadges = async () => {
      try {
        const r = await fetch("/api/hv/notifications", { credentials: "include" });
        if (!r.ok || !alive) return;
        const j = await r.json();
        const bp = j?.byPipeline || {};
        setNavBadges({ "/broker/orders": Number(bp["nav:orders_unviewed"] || 0) });
      } catch {}
    };
    fetchBadges();
    const t = setInterval(fetchBadges, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [loc]);

  const logout = async () => {
    await fetch("/api/hv/auth/logout", { method: "POST" });
    nav("/broker/login");
  };

  const toggleGroup = (label: string) =>
    setCollapsed((c) => ({ ...c, [label]: !c[label] }));

  return (
    <div className="min-h-screen bg-background flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-card border-r border-border flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          sideOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="px-4 py-5 border-b border-border flex items-center gap-3">
          <img src="/haul-vin-logo.png" alt="Haul.VIN" className="h-7 dark:mix-blend-screen" />
          <VersionBadge />
        </div>

        <div className="px-3 py-2 border-b border-border">
          <div className="px-2 py-1.5">
            <div className="text-xs font-bold text-[#FF6633] truncate">{user?.companyName}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">Broker Workspace</div>
          </div>
          <button
            onClick={() => setVinnyOpen(true)}
            data-testid="button-ask-vinny"
            className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#FF6633] to-[#FF8855] text-white text-sm font-semibold shadow-sm hover:shadow-md hover:from-[#FF7744] hover:to-[#FF9966] transition-all"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
            </svg>
            Ask VINny
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 overflow-y-auto">
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((it) => !it.superOnly || user?.role === "super_admin");
            if (visibleItems.length === 0) return null;
            const isCollapsed = !!collapsed[group.label];
            return (
              <div key={group.label} className="mb-4">
                <button
                  onClick={() => toggleGroup(group.label)}
                  aria-expanded={!isCollapsed}
                  aria-controls={`nav-group-content-${group.label.toLowerCase()}`}
                  className="w-full flex items-center justify-between px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  data-testid={`nav-group-${group.label.toLowerCase()}`}
                >
                  <span>{group.label}</span>
                  <svg
                    className={`w-3 h-3 transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.5}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                  </svg>
                </button>
                {!isCollapsed && (
                  <div id={`nav-group-content-${group.label.toLowerCase()}`} className="space-y-0.5">
                    {visibleItems.map((it) => (
                      <NavLink
                        key={it.href}
                        item={it}
                        active={loc.startsWith(it.href)}
                        onClick={() => setSideOpen(false)}
                        badge={navBadges[it.href]}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="px-3 py-4 border-t border-border">
          <div className="px-2 mb-3">
            <div className="text-sm font-medium text-foreground truncate">{user?.name}</div>
            <div className="text-[11px] text-muted-foreground truncate">{user?.email}</div>
          </div>
          <button
            onClick={logout}
            data-testid="button-logout"
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
            </svg>
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile overlay */}
      {sideOpen && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setSideOpen(false)} />}

      {/* Main */}
      <div className="flex-1 lg:ml-60 flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-b border-border px-6 py-3 flex items-center gap-4">
          <button
            onClick={() => setSideOpen(true)}
            className="lg:hidden text-muted-foreground hover:text-foreground"
            data-testid="button-mobile-nav"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
          </button>
          {title && <h1 className="text-base font-semibold text-foreground" data-testid="text-page-title">{title}</h1>}
          <div className="ml-auto flex items-center gap-2">
            <NotificationBell
              endpoint="/api/hv/notifications"
              markAllReadEndpoint="/api/hv/notifications/mark-all-read"
            />
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>

      <VinnyChat
        open={vinnyOpen}
        onClose={() => setVinnyOpen(false)}
        userName={user?.name}
      />
    </div>
  );
}
