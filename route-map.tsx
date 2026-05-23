import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface RouteEndpoint {
  city?: string;
  state?: string;
  zip?: string;
  lat?: number;
  lon?: number;
  label?: string;
}

interface Props {
  origin: RouteEndpoint;
  destination: RouteEndpoint;
  height?: number | string;
  showExpandButton?: boolean;
  className?: string;
}

interface Coords { lat: number; lon: number; }

async function geocode(ep: RouteEndpoint, signal?: AbortSignal): Promise<Coords | null> {
  if (typeof ep.lat === "number" && typeof ep.lon === "number") {
    return { lat: ep.lat, lon: ep.lon };
  }
  const parts = [ep.city, ep.state, ep.zip].filter(Boolean).join(", ");
  if (!parts) return null;
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(parts)}&limit=1&countrycodes=us,ca`,
      { headers: { "Accept-Language": "en" }, signal }
    );
    if (!r.ok) return null;
    const arr = await r.json();
    if (!arr.length) return null;
    return { lat: parseFloat(arr[0].lat), lon: parseFloat(arr[0].lon) };
  } catch {
    return null;
  }
}

async function fetchRoute(o: Coords, d: Coords, signal?: AbortSignal): Promise<{ coords: [number, number][]; distanceMi: number; durationHr: number } | null> {
  try {
    const r = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${o.lon},${o.lat};${d.lon},${d.lat}?overview=full&geometries=geojson`,
      { signal }
    );
    if (!r.ok) return null;
    const j = await r.json();
    const route = j.routes?.[0];
    if (!route) return null;
    const coords = (route.geometry.coordinates as [number, number][]).map(([lon, lat]) => [lat, lon] as [number, number]);
    return {
      coords,
      distanceMi: route.distance / 1609.344,
      durationHr: route.duration / 3600,
    };
  } catch {
    return null;
  }
}

function buildPopup(title: string, ep: RouteEndpoint): HTMLElement {
  const wrap = document.createElement("div");
  const titleEl = document.createElement("b");
  titleEl.textContent = title;
  wrap.appendChild(titleEl);
  wrap.appendChild(document.createElement("br"));
  const text = [ep.city, ep.state, ep.zip].filter(Boolean).join(", ");
  wrap.appendChild(document.createTextNode(text));
  return wrap;
}

function makeIcon(color: string, label: string) {
  const html = `
    <div style="position:relative; width:28px; height:36px;">
      <svg viewBox="0 0 32 40" width="28" height="36" style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.4));">
        <path d="M16 0C7.2 0 0 7.2 0 16c0 11 16 24 16 24s16-13 16-24C32 7.2 24.8 0 16 0z" fill="${color}"/>
        <circle cx="16" cy="16" r="6" fill="white"/>
      </svg>
      <span style="position:absolute; top:6px; left:0; right:0; text-align:center; font-size:11px; font-weight:700; color:${color};">${label}</span>
    </div>
  `;
  return L.divIcon({ html, className: "", iconSize: [28, 36], iconAnchor: [14, 36] });
}

function MapInner({ origin, destination, height = 240 }: { origin: RouteEndpoint; destination: RouteEndpoint; height: number | string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [meta, setMeta] = useState<{ distanceMi: number; durationHr: number } | null>(null);
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    }).setView([39.5, -98.35], 4);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 18,
    }).addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    setError(""); setMeta(null); setLoading(true);
    (async () => {
      const map = mapRef.current;
      if (!map) return;
      // clear old layers (except tile layer)
      map.eachLayer(layer => {
        if (!(layer instanceof L.TileLayer)) map.removeLayer(layer);
      });
      const [o, d] = await Promise.all([geocode(origin, ctrl.signal), geocode(destination, ctrl.signal)]);
      if (cancelled || !map) return;
      if (!o || !d) {
        setError("Enter origin and destination to see the route.");
        setLoading(false);
        return;
      }
      const oMarker = L.marker([o.lat, o.lon], { icon: makeIcon("#3b82f6", "A") })
        .bindPopup(buildPopup("Pickup", origin));
      const dMarker = L.marker([d.lat, d.lon], { icon: makeIcon("#f97316", "B") })
        .bindPopup(buildPopup("Delivery", destination));
      oMarker.addTo(map);
      dMarker.addTo(map);

      const route = await fetchRoute(o, d, ctrl.signal);
      if (cancelled || !map) return;
      if (route && route.coords.length > 1) {
        L.polyline(route.coords, { color: "#f97316", weight: 4, opacity: 0.85 }).addTo(map);
        L.polyline(route.coords, { color: "#fff", weight: 1.5, opacity: 0.4, dashArray: "6 8" }).addTo(map);
        setMeta({ distanceMi: route.distanceMi, durationHr: route.durationHr });
        const bounds = L.latLngBounds(route.coords);
        map.fitBounds(bounds, { padding: [40, 40] });
      } else {
        // fallback: just fit to two markers
        const bounds = L.latLngBounds([[o.lat, o.lon], [d.lat, d.lon]]);
        map.fitBounds(bounds, { padding: [50, 50] });
        L.polyline([[o.lat, o.lon], [d.lat, d.lon]], { color: "#f97316", weight: 3, opacity: 0.7, dashArray: "8 8" }).addTo(map);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; ctrl.abort(); };
  }, [origin.city, origin.state, origin.zip, origin.lat, origin.lon, destination.city, destination.state, destination.zip, destination.lat, destination.lon]);

  // ensure size recalculation
  useEffect(() => {
    const t = setTimeout(() => mapRef.current?.invalidateSize(), 100);
    return () => clearTimeout(t);
  }, [height]);

  return (
    <div className="relative w-full" style={{ height }}>
      <div ref={containerRef} className="absolute inset-0 rounded-lg overflow-hidden bg-muted z-0" />
      {loading && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-card/40 backdrop-blur-sm rounded-lg pointer-events-none z-[400]">
          <div className="flex items-center gap-2 px-3 py-2 bg-card border border-border rounded-lg shadow">
            <div className="w-3.5 h-3.5 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs text-muted-foreground">Loading route…</span>
          </div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[400]">
          <div className="text-xs text-muted-foreground bg-card/90 border border-border rounded-lg px-3 py-2">{error}</div>
        </div>
      )}
      {meta && (
        <div className="absolute top-2 left-2 bg-card/95 backdrop-blur-sm border border-border rounded-lg px-2.5 py-1.5 shadow text-[11px] z-[450]">
          <span className="font-semibold text-foreground">{Math.round(meta.distanceMi).toLocaleString()} mi</span>
          <span className="mx-1.5 text-muted-foreground">·</span>
          <span className="text-muted-foreground">~{meta.durationHr < 1 ? `${Math.round(meta.durationHr * 60)} min` : `${meta.durationHr.toFixed(1)} hrs`}</span>
        </div>
      )}
    </div>
  );
}

export function RouteMap({ origin, destination, height = 240, showExpandButton = true, className = "" }: Props) {
  const [expanded, setExpanded] = useState(false);
  const hasEndpoints = (origin.city || origin.zip || origin.lat) && (destination.city || destination.zip || destination.lat);

  if (!hasEndpoints) {
    return (
      <div className={`flex items-center justify-center bg-muted/30 border border-dashed border-border rounded-lg text-xs text-muted-foreground ${className}`} style={{ height }}>
        Add pickup and delivery locations to see the route.
      </div>
    );
  }

  return (
    <div className={className}>
      <MapInner origin={origin} destination={destination} height={height} />
      {showExpandButton && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          data-testid="button-expand-map"
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 bg-muted hover:bg-muted/70 border border-border rounded-lg text-xs font-semibold text-foreground transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
          </svg>
          Expand Map
        </button>
      )}
      {expanded && (
        <div
          className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={e => e.target === e.currentTarget && setExpanded(false)}
          data-testid="modal-expand-map"
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-6xl flex flex-col overflow-hidden" style={{ height: "85vh" }}>
            <div className="flex items-center justify-between px-5 py-3 border-b border-border flex-shrink-0">
              <div>
                <div className="text-sm font-bold text-foreground">Route Map</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {[origin.city, origin.state].filter(Boolean).join(", ") || "Pickup"}
                  <span className="mx-2 text-orange-500">→</span>
                  {[destination.city, destination.state].filter(Boolean).join(", ") || "Delivery"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted"
                data-testid="button-close-map"
                aria-label="Close map"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex-1 p-3 min-h-0">
              <MapInner origin={origin} destination={destination} height="100%" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
