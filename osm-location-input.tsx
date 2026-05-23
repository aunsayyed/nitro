import { useState, useEffect, useRef, useCallback } from "react";

export interface OsmLocation {
  city: string;
  state: string;
  zip: string;
  lat?: number;
  lon?: number;
  display?: string;
}

interface NominatimResult {
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    municipality?: string;
    county?: string;
    state?: string;
    "ISO3166-2-lvl4"?: string;
    postcode?: string;
    country?: string;
    country_code?: string;
  };
}

const STATE_NAME_TO_ABBR: Record<string, string> = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", Florida: "FL", Georgia: "GA",
  Hawaii: "HI", Idaho: "ID", Illinois: "IL", Indiana: "IN", Iowa: "IA",
  Kansas: "KS", Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD",
  Massachusetts: "MA", Michigan: "MI", Minnesota: "MN", Mississippi: "MS", Missouri: "MO",
  Montana: "MT", Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH", "New Jersey": "NJ",
  "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND",
  Ohio: "OH", Oklahoma: "OK", Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI",
  "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT",
  Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV",
  Wisconsin: "WI", Wyoming: "WY", "District of Columbia": "DC",
  Alberta: "AB", "British Columbia": "BC", Manitoba: "MB", "New Brunswick": "NB",
  "Newfoundland and Labrador": "NL", "Nova Scotia": "NS", Ontario: "ON",
  "Prince Edward Island": "PE", Quebec: "QC", Québec: "QC", Saskatchewan: "SK",
};

function extractCity(addr: NominatimResult["address"]): string {
  if (!addr) return "";
  return addr.city || addr.town || addr.village || addr.hamlet || addr.municipality || addr.county || "";
}

function extractStateAbbr(addr: NominatimResult["address"]): string {
  if (!addr) return "";
  const iso = addr["ISO3166-2-lvl4"];
  if (iso && iso.includes("-")) return iso.split("-")[1] || "";
  if (addr.state && STATE_NAME_TO_ABBR[addr.state]) return STATE_NAME_TO_ABBR[addr.state];
  return addr.state || "";
}

function toLocation(r: NominatimResult): OsmLocation {
  return {
    city: extractCity(r.address),
    state: extractStateAbbr(r.address),
    zip: r.address?.postcode || "",
    lat: parseFloat(r.lat),
    lon: parseFloat(r.lon),
    display: r.display_name,
  };
}

interface Props {
  value: OsmLocation;
  onChange: (loc: OsmLocation) => void;
  placeholder?: string;
  countries?: string;
  label?: string;
  className?: string;
  testId?: string;
  disabled?: boolean;
}

export function OsmLocationInput({
  value,
  onChange,
  placeholder = "Type city or ZIP code…",
  countries = "us,ca",
  label,
  className = "",
  testId,
  disabled,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);

  const search = useCallback(async (q: string, signal: AbortSignal) => {
    setLoading(true);
    try {
      const isZip = /^\d{4,6}$/.test(q.trim());
      let url: string;
      if (isZip) {
        const country = q.trim().length === 5 ? "us" : "ca";
        url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&postalcode=${encodeURIComponent(q.trim())}&country=${country}&limit=8`;
      } else {
        url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&q=${encodeURIComponent(q.trim())}&countrycodes=${countries}&limit=8&featuretype=city`;
      }
      const r = await fetch(url, { signal, headers: { "Accept-Language": "en" } });
      if (!r.ok) throw new Error("nominatim error");
      const data: NominatimResult[] = await r.json();
      const filtered = data.filter(d => extractCity(d.address) || d.address?.postcode);
      setResults(filtered);
      setOpen(true);
      setActiveIdx(filtered.length > 0 ? 0 : -1);
    } catch (e: any) {
      if (e.name !== "AbortError") {
        setResults([]);
      }
    } finally {
      setLoading(false);
    }
  }, [countries]);

  useEffect(() => {
    if (!query || query.trim().length < 2) {
      setResults([]); setOpen(false); return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => search(query, ctrl.signal), 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [query, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const pick = (r: NominatimResult) => {
    const loc = toLocation(r);
    onChange(loc);
    setQuery("");
    setResults([]);
    setOpen(false);
    setActiveIdx(-1);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx(i => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIdx(i => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && activeIdx >= 0) { e.preventDefault(); pick(results[activeIdx]); }
    else if (e.key === "Escape") { setOpen(false); }
  };

  const clear = () => onChange({ city: "", state: "", zip: "" });

  const hasSelection = !!(value.city || value.zip);

  const formatResult = (r: NominatimResult) => {
    const loc = toLocation(r);
    const parts = [loc.city, loc.state, loc.zip].filter(Boolean);
    return parts.join(", ") || r.display_name.split(",").slice(0, 3).join(",");
  };

  return (
    <div className={`relative ${className}`} ref={wrapRef}>
      {label && <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>}
      {hasSelection ? (
        <div className="flex items-center gap-2 w-full px-3 py-2 bg-muted border border-border rounded-lg" data-testid={testId ? `chip-${testId}` : undefined}>
          <svg className="w-4 h-4 text-orange-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
          </svg>
          <div className="flex-1 min-w-0 truncate text-sm text-foreground">
            <span className="font-medium">{value.city}{value.state ? `, ${value.state}` : ""}</span>
            {value.zip && <span className="text-muted-foreground ml-1.5">· {value.zip}</span>}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={clear}
              className="text-muted-foreground hover:text-foreground p-0.5"
              data-testid={testId ? `button-clear-${testId}` : undefined}
              aria-label="Clear location"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          <svg className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onFocus={() => results.length > 0 && setOpen(true)}
            onKeyDown={onKey}
            placeholder={placeholder}
            disabled={disabled}
            data-testid={testId ? `input-${testId}` : undefined}
            className="w-full pl-9 pr-9 py-2 bg-muted border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-orange-500 disabled:opacity-50"
            autoComplete="off"
          />
          {loading && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
          )}
        </div>
      )}

      {open && results.length > 0 && !hasSelection && (
        <div className="absolute z-50 mt-1 w-full bg-card border border-border rounded-lg shadow-2xl max-h-64 overflow-y-auto" data-testid={testId ? `dropdown-${testId}` : undefined}>
          {results.map((r, i) => (
            <button
              key={`${r.lat}-${r.lon}-${i}`}
              type="button"
              onClick={() => pick(r)}
              onMouseEnter={() => setActiveIdx(i)}
              data-testid={testId ? `option-${testId}-${i}` : undefined}
              className={`w-full text-left px-3 py-2 text-sm flex items-start gap-2 transition-colors ${i === activeIdx ? "bg-orange-500/15 text-foreground" : "text-foreground hover:bg-muted"}`}
            >
              <svg className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
              </svg>
              <div className="flex-1 min-w-0">
                <div className="font-medium">{formatResult(r)}</div>
                <div className="text-[10px] text-muted-foreground truncate">{r.display_name}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {open && !loading && query.trim().length >= 2 && results.length === 0 && (
        <div className="absolute z-50 mt-1 w-full bg-card border border-border rounded-lg shadow-2xl px-3 py-2 text-xs text-muted-foreground">
          No matches found. Try a different city or ZIP.
        </div>
      )}
    </div>
  );
}
