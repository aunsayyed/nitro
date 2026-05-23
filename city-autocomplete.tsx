import { useEffect, useMemo, useRef, useState } from "react";
import { makeDebouncedSearcher, type OsmPlace } from "@/lib/osm-geocode";

interface Props {
  value: string;
  onChange: (city: string) => void;
  onPick?: (place: OsmPlace) => void;
  placeholder?: string;
  className?: string;
  testId?: string;
  dotColor?: "green" | "red" | "blue" | "gray";
  inputClassName?: string;
}

const DOT: Record<string, string> = {
  green: "bg-green-500",
  red:   "bg-red-400",
  blue:  "bg-blue-500",
  gray:  "bg-gray-400",
};

export function CityAutocomplete({
  value, onChange, onPick, placeholder, className, testId, dotColor = "gray", inputClassName,
}: Props) {
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<OsmPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const search = useMemo(() => makeDebouncedSearcher(300), []);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function onInput(v: string) {
    onChange(v);
    setActive(0);
    if (v.trim().length < 2) { setPlaces([]); setOpen(false); setLoading(false); return; }
    setOpen(true); setLoading(true);
    search(v)
      .then(p => { setPlaces(p); setLoading(false); })
      .catch(() => { setPlaces([]); setLoading(false); });
  }

  function pick(p: OsmPlace) {
    onChange(p.city || p.zip);
    onPick?.(p);
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || places.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, places.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(places[active]); }
    else if (e.key === "Escape") setOpen(false);
  }

  return (
    <div ref={wrapRef} className={`relative ${className || ""}`} data-testid={testId ? `${testId}-wrap` : undefined}>
      <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 w-full">
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${DOT[dotColor]}`} />
        <input
          value={value}
          onChange={e => onInput(e.target.value)}
          onFocus={() => { if (places.length > 0) setOpen(true); }}
          onKeyDown={onKey}
          placeholder={placeholder}
          className={`bg-transparent text-sm outline-none w-full ${inputClassName || ""}`}
          data-testid={testId}
          autoComplete="off"
        />
        {loading && (
          <span className="w-3 h-3 border-2 border-[#FF6633] border-t-transparent rounded-full animate-spin flex-shrink-0" />
        )}
      </div>
      {open && (places.length > 0 || (!loading && value.trim().length >= 2)) && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-72 overflow-y-auto" data-testid={testId ? `${testId}-dropdown` : undefined}>
          {places.length === 0 ? (
            <div className="px-3 py-2 text-xs text-gray-400">No matches</div>
          ) : places.map((p, i) => (
            <button
              key={`${p.lat},${p.lng},${i}`}
              type="button"
              onClick={() => pick(p)}
              data-testid={testId ? `${testId}-option-${i}` : undefined}
              className={`block w-full text-left px-3 py-2 text-sm hover:bg-orange-50 ${i === active ? "bg-orange-50" : ""}`}>
              <div className="font-semibold text-gray-900 leading-tight">
                {p.city || p.zip}{p.state ? `, ${p.state}` : ""}
              </div>
              <div className="text-[11px] text-gray-500 truncate">{p.display_name}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
