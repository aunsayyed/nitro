import { useState, useEffect, useRef } from "react";
import { Bell } from "lucide-react";

export type NotificationItem = {
  id: number | string;
  title: string;
  body?: string;
  href?: string;
  createdAt?: string;
  read?: boolean;
};

type Props = {
  endpoint: string;
  markAllReadEndpoint?: string;
  pollMs?: number;
};

export function NotificationBell({ endpoint, markAllReadEndpoint, pollMs = 60000 }: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const popRef = useRef<HTMLDivElement | null>(null);

  const load = async () => {
    try {
      const r = await fetch(endpoint, { credentials: "include" });
      if (!r.ok) return;
      const d = await r.json();
      setItems(d.items || d.notifications || []);
      setUnread(typeof d.unread === "number" ? d.unread : 0);
    } catch {
      /* silent */
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, pollMs);
    return () => clearInterval(t);
  }, [endpoint]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", onClick);
      document.addEventListener("keydown", onKey);
    }
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markAll = async () => {
    if (!markAllReadEndpoint) return;
    try {
      await fetch(markAllReadEndpoint, { method: "PUT", credentials: "include" });
      setUnread(0);
      setItems((prev) => prev.map((i) => ({ ...i, read: true })));
    } catch {}
  };

  return (
    <div className="relative" ref={popRef}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative p-2 rounded-lg border border-border hover:bg-muted text-muted-foreground transition-colors"
        title="Notifications"
        data-testid="button-notifications"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF6633] text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto bg-popover border border-border rounded-xl shadow-lg z-50">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div className="font-semibold text-sm text-foreground">Notifications</div>
            {markAllReadEndpoint && unread > 0 && (
              <button onClick={markAll} className="text-xs text-[#FF6633] font-semibold hover:underline">
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">No notifications yet</div>
          ) : (
            <ul className="divide-y divide-border">
              {items.slice(0, 30).map((n) => (
                <li key={n.id}>
                  <a
                    href={n.href || "#"}
                    className={`block px-4 py-3 hover:bg-muted text-sm ${n.read ? "opacity-70" : ""}`}
                  >
                    <div className="flex items-start gap-2">
                      {!n.read && <span className="mt-1.5 w-2 h-2 rounded-full bg-[#FF6633] flex-shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-foreground truncate">{n.title}</div>
                        {n.body && <div className="text-muted-foreground text-xs mt-0.5 line-clamp-2">{n.body}</div>}
                        {n.createdAt && (
                          <div className="text-[10px] text-muted-foreground mt-1">
                            {new Date(n.createdAt).toLocaleString()}
                          </div>
                        )}
                      </div>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
