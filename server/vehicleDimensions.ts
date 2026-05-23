/**
 * Vehicle dimension intelligence for auto-transport trailer fit calculation.
 * Returns estimated length in feet + confidence for a given vehicle.
 *
 * Standard 9-car hauler: trailer_length_ft default = 135 ft
 *   (sum of car lengths that can be carried, i.e. 9 × 15 ft average)
 * Each "slot" is one car position; slot length varies by vehicle size.
 * A vehicle FITS if: remaining_slots >= 1 AND remaining_length_ft >= vehicle_length_ft
 */

export type FitConfidence = "known" | "estimated" | "unknown";

export interface VehicleDimensions {
  length_ft: number;
  confidence: FitConfidence;
  category: string;
}

// ─── Known model overrides (exact or partial lower-case model match) ──────────
const MODEL_OVERRIDES: Array<{ keywords: string[]; length_ft: number; category: string }> = [
  // XL Full-size SUV
  { keywords: ["suburban", "yukon xl", "escalade esv", "expedition max", "navigator l"], length_ft: 19.5, category: "XL SUV" },
  // Full-size SUV
  { keywords: ["tahoe", "yukon", "expedition", "navigator", "sequoia", "armada", "qx80", "gx 460", "gx460", "4runner"], length_ft: 18.5, category: "Full-Size SUV" },
  // HD / Heavy-duty pickup
  { keywords: ["f-250", "f250", "f-350", "f350", "f-450", "f450", "ram 2500", "ram 3500", "silverado hd", "silverado 2500", "silverado 3500", "sierra hd", "sierra 2500", "sierra 3500", "tundra", "titan xl"], length_ft: 21, category: "HD Pickup" },
  // Full-size pickup (crew/supercrew)
  { keywords: ["f-150", "f150", "ram 1500", "silverado 1500", "sierra 1500", "tacoma", "ranger", "colorado", "canyon", "frontier", "titan", "ridgeline"], length_ft: 20, category: "Full-Size Pickup" },
  // Compact pickup
  { keywords: ["maverick", "santa cruz"], length_ft: 17, category: "Compact Pickup" },
  // Cargo / commercial van
  { keywords: ["transit", "promaster", "sprinter", "nv200", "express van", "savana", "e-350"], length_ft: 20, category: "Cargo Van" },
  // Minivan
  { keywords: ["odyssey", "sienna", "pacifica", "caravan", "carnival", "sedona", "quest"], length_ft: 17, category: "Minivan" },
  // Midsize SUV
  { keywords: ["explorer", "highlander", "pilot", "pathfinder", "murano", "traverse", "acadia", "atlas", "palisade", "telluride", "cx-9", "cx9", "ascent", "three-row", "3-row"], length_ft: 16.5, category: "Midsize SUV" },
  // Compact SUV / Crossover
  { keywords: ["rav4", "cr-v", "crv", "rogue", "escape", "tucson", "sportage", "forester", "outback", "equinox", "terrain", "cx-5", "cx5", "tiguan", "trailblazer", "bronco sport", "compass", "cherokee", "edge", "blazer"], length_ft: 15, category: "Compact SUV" },
  // Subcompact SUV
  { keywords: ["trax", "encore", "ecosport", "venue", "kicks", "qashqai", "yaris cross", "ch-r", "chr"], length_ft: 13.5, category: "Subcompact SUV" },
  // Full-size luxury sedan
  { keywords: ["s-class", "s class", "s500", "s550", "7 series", "745", "750", "760", "a8", "genesis g90", "ls 500", "ls500", "gls", "xts", "ct6"], length_ft: 17.5, category: "Full-Size Luxury Sedan" },
  // Full-size sedan
  { keywords: ["charger", "challenger", "300", "impala", "avalon", "genesis g80", "genesis g70", "cadenza", "maxima"], length_ft: 16.5, category: "Full-Size Sedan" },
  // Sports car / pony car
  { keywords: ["corvette", "camaro", "mustang", "gt500", "hellcat", "supra", "brz", "wrx", "miata", "mx-5", "mx5", "86", "fr-s", "cayman", "boxster", "911", "viper"], length_ft: 14.5, category: "Sports Car" },
  // Compact / midsize sedan
  { keywords: ["civic", "corolla", "jetta", "golf", "sentra", "elantra", "forte", "altima", "accord", "camry", "malibu", "fusion", "passat", "sonata", "optima", "k5"], length_ft: 15, category: "Midsize Sedan" },
  // Subcompact / economy
  { keywords: ["fit", "yaris", "spark", "sonic", "fiesta", "rio", "accent", "versa", "mirage"], length_ft: 12.5, category: "Subcompact Car" },
  // Motorcycle
  { keywords: ["motorcycle", "bike", "harley", "kawasaki", "honda cbr", "yamaha r", "ducati", "triumph"], length_ft: 7, category: "Motorcycle" },
];

// ─── Make-level fallback ──────────────────────────────────────────────────────
const MAKE_DEFAULTS: Record<string, { length_ft: number; category: string }> = {
  ferrari:    { length_ft: 14.5, category: "Sports Car" },
  lamborghini:{ length_ft: 14.5, category: "Sports Car" },
  porsche:    { length_ft: 14.5, category: "Sports Car" },
  maserati:   { length_ft: 16,   category: "Luxury Sedan" },
  bentley:    { length_ft: 17.5, category: "Full-Size Luxury" },
  rolls:      { length_ft: 18,   category: "Full-Size Luxury" },
  bugatti:    { length_ft: 14.5, category: "Sports Car" },
  mclaren:    { length_ft: 14,   category: "Sports Car" },
  aston:      { length_ft: 15,   category: "Sports Car" },
  tesla:      { length_ft: 16,   category: "Midsize Sedan" },
  rivian:     { length_ft: 20.5, category: "Full-Size Pickup" },
  hummer:     { length_ft: 19.5, category: "XL SUV/Truck" },
};

// ─── Type keyword → base size ─────────────────────────────────────────────────
function fromTypeKeyword(model: string): VehicleDimensions | null {
  const m = model.toLowerCase();
  if (/(pickup|truck\b)/.test(m) && /(hd|2500|3500|heavy)/.test(m)) return { length_ft: 21, confidence: "estimated", category: "HD Pickup" };
  if (/(pickup|truck\b)/.test(m)) return { length_ft: 20, confidence: "estimated", category: "Full-Size Pickup" };
  if (/\bvan\b/.test(m)) return { length_ft: 19, confidence: "estimated", category: "Van" };
  if (/suv|crossover/.test(m)) return { length_ft: 16, confidence: "estimated", category: "SUV" };
  if (/sedan/.test(m)) return { length_ft: 15.5, confidence: "estimated", category: "Sedan" };
  if (/coupe/.test(m)) return { length_ft: 14.5, confidence: "estimated", category: "Coupe" };
  if (/wagon/.test(m)) return { length_ft: 15.5, confidence: "estimated", category: "Wagon" };
  if (/minivan|mini-van/.test(m)) return { length_ft: 17, confidence: "estimated", category: "Minivan" };
  if (/convertible/.test(m)) return { length_ft: 14.5, confidence: "estimated", category: "Convertible" };
  if (/motorcycle|bike/.test(m)) return { length_ft: 7, confidence: "estimated", category: "Motorcycle" };
  return null;
}

// ─── Public API ───────────────────────────────────────────────────────────────
export function decodeVehicleLength(
  year: string | null | undefined,
  make: string | null | undefined,
  model: string | null | undefined
): VehicleDimensions {
  const makeStr  = (make  || "").toLowerCase().trim();
  const modelStr = (model || "").toLowerCase().trim();
  const combined = `${makeStr} ${modelStr}`.trim();

  if (!makeStr && !modelStr) {
    return { length_ft: 15.5, confidence: "unknown", category: "Unknown" };
  }

  // 1. Check model overrides (partial match on combined make+model)
  for (const entry of MODEL_OVERRIDES) {
    for (const kw of entry.keywords) {
      if (combined.includes(kw)) {
        return { length_ft: entry.length_ft, confidence: "known", category: entry.category };
      }
    }
  }

  // 2. Check make-level defaults
  for (const [mkKey, val] of Object.entries(MAKE_DEFAULTS)) {
    if (makeStr.includes(mkKey)) {
      return { length_ft: val.length_ft, confidence: "estimated", category: val.category };
    }
  }

  // 3. Type keyword extraction from model string
  const byType = fromTypeKeyword(combined);
  if (byType) return byType;

  // 4. Generic fallback: average passenger car
  return { length_ft: 15.5, confidence: "unknown", category: "Unknown" };
}

// ─── Fit calculation ──────────────────────────────────────────────────────────
export type FitResult = "fits" | "may_fit" | "does_not_fit";

export interface FitAssessment {
  result: FitResult;
  reason: string;
  vehicle_length_ft: number;
  confidence: FitConfidence;
}

export function assessFit(
  remainingSlots: number,
  remainingLengthFt: number,
  dim: VehicleDimensions
): FitAssessment {
  const { length_ft, confidence, category } = dim;

  if (remainingSlots <= 0) {
    return { result: "does_not_fit", reason: "No open slots on trailer", vehicle_length_ft: length_ft, confidence };
  }
  if (remainingLengthFt <= 0) {
    return { result: "does_not_fit", reason: "No remaining trailer length", vehicle_length_ft: length_ft, confidence };
  }

  if (confidence === "unknown") {
    // Can't determine: may or may not fit
    if (remainingSlots >= 2 && remainingLengthFt >= 20) {
      return { result: "may_fit", reason: "Vehicle type unknown — dimensions estimated; trailer has ample space", vehicle_length_ft: length_ft, confidence };
    }
    return { result: "may_fit", reason: "Vehicle type unknown — verify dimensions before accepting", vehicle_length_ft: length_ft, confidence };
  }

  if (remainingLengthFt >= length_ft && remainingSlots >= 1) {
    if (confidence === "estimated") {
      return { result: "may_fit", reason: `Estimated ${category} (~${length_ft} ft) — fits if actual length within tolerance`, vehicle_length_ft: length_ft, confidence };
    }
    return { result: "fits", reason: `${category} (~${length_ft} ft) fits within ${remainingLengthFt.toFixed(0)} ft remaining`, vehicle_length_ft: length_ft, confidence };
  }

  // Borderline: vehicle is close to remaining length
  if (length_ft - remainingLengthFt <= 2) {
    return { result: "may_fit", reason: `${category} (~${length_ft} ft) is borderline — only ${remainingLengthFt.toFixed(0)} ft remaining`, vehicle_length_ft: length_ft, confidence };
  }

  return { result: "does_not_fit", reason: `${category} (~${length_ft} ft) exceeds remaining ${remainingLengthFt.toFixed(0)} ft`, vehicle_length_ft: length_ft, confidence };
}
