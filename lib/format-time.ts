// Helpers for Time-to-Lead (TTL) duration formatting and timezone-aware date formatting.
// Falls back to the user's local timezone if no company timezone is configured.

export function formatTtl(seconds?: number | null): string {
  if (seconds == null || isNaN(Number(seconds)) || Number(seconds) < 0) return "—";
  const s = Math.round(Number(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) {
    const r = s % 60;
    return r ? `${m}m ${r}s` : `${m}m`;
  }
  const h = Math.floor(m / 60);
  if (h < 24) {
    const r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  }
  const d = Math.floor(h / 24);
  const r = h % 24;
  return r ? `${d}d ${r}h` : `${d}d`;
}

// Returns a Tailwind text color class based on TTL bucket for visual feedback.
export function ttlColorClass(seconds?: number | null): string {
  if (seconds == null) return "text-muted-foreground";
  const s = Number(seconds);
  if (s < 5 * 60) return "text-emerald-500";        // < 5 minutes — excellent
  if (s < 60 * 60) return "text-yellow-500";        // < 1 hour    — good
  if (s < 24 * 60 * 60) return "text-orange-500";   // < 1 day     — slow
  return "text-red-500";                             // > 1 day     — bad
}

// Format a date in a specific IANA timezone (e.g., "America/New_York").
// Pattern is a date-fns-like token subset; falls back to Intl.DateTimeFormat.
export function formatInTz(
  iso: string | Date | undefined | null,
  timezone: string | undefined,
  opts: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (isNaN(d.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: timezone || undefined }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-US", opts).format(d);
  }
}

export const COMMON_TIMEZONES: { value: string; label: string }[] = [
  { value: "America/New_York",    label: "Eastern Time (ET) — New York"     },
  { value: "America/Chicago",     label: "Central Time (CT) — Chicago"      },
  { value: "America/Denver",      label: "Mountain Time (MT) — Denver"      },
  { value: "America/Phoenix",     label: "Mountain Time (MST, no DST) — Phoenix" },
  { value: "America/Los_Angeles", label: "Pacific Time (PT) — Los Angeles"  },
  { value: "America/Anchorage",   label: "Alaska Time (AKT) — Anchorage"    },
  { value: "Pacific/Honolulu",    label: "Hawaii Time (HST) — Honolulu"     },
  { value: "America/Toronto",     label: "Eastern Time — Toronto"           },
  { value: "America/Vancouver",   label: "Pacific Time — Vancouver"         },
  { value: "America/Mexico_City", label: "Central Time — Mexico City"       },
  { value: "UTC",                 label: "UTC"                              },
];
