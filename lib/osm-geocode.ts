// OpenStreetMap (Nominatim) forward-geocoding helper.
// Public API, no key required. Per Nominatim usage policy:
//   - max 1 req/sec, send a descriptive User-Agent.
// We debounce per caller (300ms) and cache in-memory to be polite.

export interface OsmPlace {
  display_name: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  lat: number;
  lng: number;
  type: "city" | "zip" | "place";
}

interface NominatimRaw {
  display_name: string;
  lat: string;
  lon: string;
  type: string;
  address?: {
    city?: string; town?: string; village?: string; hamlet?: string; suburb?: string;
    state?: string; "ISO3166-2-lvl4"?: string;
    postcode?: string;
    country_code?: string; country?: string;
  };
}

const STATE_ABBR: Record<string, string> = {
  alabama:"AL", alaska:"AK", arizona:"AZ", arkansas:"AR", california:"CA", colorado:"CO",
  connecticut:"CT", delaware:"DE", florida:"FL", georgia:"GA", hawaii:"HI", idaho:"ID",
  illinois:"IL", indiana:"IN", iowa:"IA", kansas:"KS", kentucky:"KY", louisiana:"LA",
  maine:"ME", maryland:"MD", massachusetts:"MA", michigan:"MI", minnesota:"MN",
  mississippi:"MS", missouri:"MO", montana:"MT", nebraska:"NE", nevada:"NV",
  "new hampshire":"NH", "new jersey":"NJ", "new mexico":"NM", "new york":"NY",
  "north carolina":"NC", "north dakota":"ND", ohio:"OH", oklahoma:"OK", oregon:"OR",
  pennsylvania:"PA", "rhode island":"RI", "south carolina":"SC", "south dakota":"SD",
  tennessee:"TN", texas:"TX", utah:"UT", vermont:"VT", virginia:"VA",
  washington:"WA", "west virginia":"WV", wisconsin:"WI", wyoming:"WY",
  "district of columbia":"DC",
};

function toStateAbbr(s?: string): string {
  if (!s) return "";
  const u = s.trim();
  if (u.length === 2) return u.toUpperCase();
  return STATE_ABBR[u.toLowerCase()] || u.slice(0, 2).toUpperCase();
}

function normalizePlace(r: NominatimRaw): OsmPlace {
  const a = r.address || {};
  const city = a.city || a.town || a.village || a.hamlet || a.suburb || "";
  // Prefer ISO state code (e.g. "US-TX") over full state name
  const isoState = (a as any)["ISO3166-2-lvl4"]?.split("-")?.[1];
  const state = isoState || toStateAbbr(a.state);
  const isZip = /^\d{5}(-\d{4})?$/.test((a.postcode || "").trim());
  return {
    display_name: r.display_name,
    city,
    state,
    zip: a.postcode || "",
    country: (a.country_code || "").toUpperCase(),
    lat: Number(r.lat),
    lng: Number(r.lon),
    type: isZip ? "zip" : (city ? "city" : "place"),
  };
}

const cache = new Map<string, OsmPlace[]>();
const inflight = new Map<string, Promise<OsmPlace[]>>();

export async function searchOsmPlaces(
  query: string,
  opts: { country?: string; limit?: number; signal?: AbortSignal } = {},
): Promise<OsmPlace[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const country = opts.country || "us";
  const limit = opts.limit || 6;
  const key = `${country}|${limit}|${q.toLowerCase()}`;

  if (cache.has(key)) return cache.get(key)!;
  if (inflight.has(key)) return inflight.get(key)!;

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("countrycodes", country);

  const p = (async () => {
    try {
      const r = await fetch(url.toString(), {
        signal: opts.signal,
        headers: { "Accept": "application/json" },
      });
      if (!r.ok) return [];
      const data: NominatimRaw[] = await r.json();
      const places = data.map(normalizePlace).filter(p => p.city || p.zip);
      // De-dupe on city+state+zip
      const seen = new Set<string>();
      const out: OsmPlace[] = [];
      for (const pl of places) {
        const k = `${pl.city}|${pl.state}|${pl.zip}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(pl);
      }
      cache.set(key, out);
      return out;
    } catch {
      return [];
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, p);
  return p;
}

// Simple promise-based debouncer suitable for typeahead.
export function makeDebouncedSearcher(delayMs = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastController: AbortController | null = null;

  return function search(query: string, opts?: { country?: string; limit?: number }) {
    if (timer) clearTimeout(timer);
    if (lastController) lastController.abort();
    const controller = new AbortController();
    lastController = controller;

    return new Promise<OsmPlace[]>((resolve) => {
      timer = setTimeout(async () => {
        const places = await searchOsmPlaces(query, { ...opts, signal: controller.signal });
        if (!controller.signal.aborted) resolve(places);
      }, delayMs);
    });
  };
}
