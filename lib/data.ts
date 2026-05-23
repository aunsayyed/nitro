
export interface City {
  name: string;
  province: string;
  isHub: boolean;
  hubName: string;
  offset: number;
}

export const HUBS = ["Toronto", "Montreal", "Halifax", "Winnipeg", "Saskatoon", "Regina", "Calgary", "Edmonton", "Vancouver"];

export const BASE_HUB_RATES: Record<string, number> = {
  "Toronto-Montreal": 600,
  "Toronto-Halifax": 1300,
  "Toronto-Winnipeg": 1500,
  "Toronto-Saskatoon": 1600,
  "Toronto-Regina": 1600,
  "Toronto-Calgary": 1600,
  "Toronto-Edmonton": 1600,
  "Toronto-Vancouver": 2250,
  "Winnipeg-Edmonton": 1400,
  "Winnipeg-Saskatoon": 1400,
  "Winnipeg-Regina": 1400,
  "Winnipeg-Calgary": 1400,
  "Calgary-Vancouver": 900,
  "Halifax-Montreal": 800,
  "Montreal-Ottawa": 400,
  "Edmonton-Calgary": 300,
  "Edmonton-Vancouver": 1200,
  "Saskatoon-Regina": 300,
  "Saskatoon-Calgary": 600,
  "Saskatoon-Edmonton": 550,
  "Regina-Calgary": 750,
  "Regina-Edmonton": 850,
  "Calgary-Edmonton": 300,
  "Montreal-Halifax": 800,
  "Montreal-Winnipeg": 2100,
  "Halifax-Winnipeg": 2800,
  "Vancouver-Winnipeg": 2300,
};

export const HUB_OFFSETS: Record<string, Record<string, number>> = {
  Toronto: {
    "Oakville": 120,
    "Milton": 120,
    "Burlington": 120,
    "Hamilton": 220,
    "Waterdown": 220,
    "Cambridge": 250,
    "Kitchener": 250,
    "London": 350,
    "Windsor": 600,
    "Niagara Falls": 220,
    "St. Catharines": 220,
    "Welland": 220,
    "Fort Erie": 220,
    "Guelph": 220,
    "Orangeville": 250,
    "Barrie": 200,
    "Orillia": 350,
    "Newmarket": 120,
    "Bradford": 120,
    "Innisfil": 200,
    "Markham": 70,
    "Vaughan": 70,
    "Richmond Hill": 70,
    "Pickering": 120,
    "Ajax": 120,
    "Whitby": 120,
    "Oshawa": 120,
    "Bowmanville": 120,
    "Kawartha Lakes": 350,
    "Peterborough": 350,
    "Brampton": 70,
    "Mississauga": 70,
  },
  Montreal: {
    "Laval": 120,
    "Longueuil": 150,
    "Brossard": 150,
    "Saint-Jerome": 250,
    "Saint-Jean-sur-Richelieu": 220,
    "Granby": 350,
    "Sherbrooke": 350,
    "Trois-Rivieres": 350,
    "Quebec City": 500,
    "Moncton": 450,
    "Ottawa": 400,
    "Cornwall": 0,
    "Brockville": 0,
    "Gananoque": 0,
    "Kingston": 0,
    "Belleville": 0,
  },
  Halifax: {
    "Truro": 250,
    "New Glasgow": 300,
    "Moncton": 550,
    "Saint John": 550,
    "Fredericton": 550,
    "Charlottetown": 600,
    "Sydney": 650,
    "Antigonish": 500,
  },
  Winnipeg: {
    "Brandon": 300,
    "Steinbach": 300,
    "Kenora": 300,
  },
  Edmonton: {
    "Red Deer": 250,
    "Fort McMurray": 600,
  },
  Calgary: {},
  Saskatoon: {},
  Regina: {},
  Vancouver: {
    "Kelowna": 450,
    "Kamloops": 350,
    "Vernon": 450,
    "Victoria": 500,
    "Nanaimo": 600,
    "Dawson Creek": 900,
    "Prince George": 900,
    "Fort St. John": 1200,
    "Prince Rupert": 1300,
    "Surrey": 0,
    "Richmond": 0,
    "Burnaby": 0,
    "Abbotsford": 120,
    "Chilliwack": 150,
  },
};

export const CITIES: City[] = [
  { name: "Toronto", province: "ON", isHub: true, hubName: "Toronto", offset: 0 },
  { name: "Montreal", province: "QC", isHub: true, hubName: "Montreal", offset: 0 },
  { name: "Halifax", province: "NS", isHub: true, hubName: "Halifax", offset: 0 },
  { name: "Winnipeg", province: "MB", isHub: true, hubName: "Winnipeg", offset: 0 },
  { name: "Saskatoon", province: "SK", isHub: true, hubName: "Saskatoon", offset: 0 },
  { name: "Regina", province: "SK", isHub: true, hubName: "Regina", offset: 0 },
  { name: "Calgary", province: "AB", isHub: true, hubName: "Calgary", offset: 0 },
  { name: "Edmonton", province: "AB", isHub: true, hubName: "Edmonton", offset: 0 },
  { name: "Vancouver", province: "BC", isHub: true, hubName: "Vancouver", offset: 0 },
  { name: "Oakville", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Milton", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Burlington", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Hamilton", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "Waterdown", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "Cambridge", province: "ON", isHub: false, hubName: "Toronto", offset: 250 },
  { name: "Kitchener", province: "ON", isHub: false, hubName: "Toronto", offset: 250 },
  { name: "London", province: "ON", isHub: false, hubName: "Toronto", offset: 350 },
  { name: "Windsor", province: "ON", isHub: false, hubName: "Toronto", offset: 600 },
  { name: "Niagara Falls", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "St. Catharines", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "Welland", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "Fort Erie", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "Guelph", province: "ON", isHub: false, hubName: "Toronto", offset: 220 },
  { name: "Orangeville", province: "ON", isHub: false, hubName: "Toronto", offset: 250 },
  { name: "Barrie", province: "ON", isHub: false, hubName: "Toronto", offset: 200 },
  { name: "Orillia", province: "ON", isHub: false, hubName: "Toronto", offset: 350 },
  { name: "Newmarket", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Bradford", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Innisfil", province: "ON", isHub: false, hubName: "Toronto", offset: 200 },
  { name: "Markham", province: "ON", isHub: false, hubName: "Toronto", offset: 70 },
  { name: "Vaughan", province: "ON", isHub: false, hubName: "Toronto", offset: 70 },
  { name: "Richmond Hill", province: "ON", isHub: false, hubName: "Toronto", offset: 70 },
  { name: "Pickering", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Ajax", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Whitby", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Oshawa", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Bowmanville", province: "ON", isHub: false, hubName: "Toronto", offset: 120 },
  { name: "Kawartha Lakes", province: "ON", isHub: false, hubName: "Toronto", offset: 350 },
  { name: "Peterborough", province: "ON", isHub: false, hubName: "Toronto", offset: 350 },
  { name: "Brampton", province: "ON", isHub: false, hubName: "Toronto", offset: 70 },
  { name: "Mississauga", province: "ON", isHub: false, hubName: "Toronto", offset: 70 },
  { name: "Laval", province: "QC", isHub: false, hubName: "Montreal", offset: 120 },
  { name: "Longueuil", province: "QC", isHub: false, hubName: "Montreal", offset: 150 },
  { name: "Brossard", province: "QC", isHub: false, hubName: "Montreal", offset: 150 },
  { name: "Saint-Jerome", province: "QC", isHub: false, hubName: "Montreal", offset: 250 },
  { name: "Saint-Jean-sur-Richelieu", province: "QC", isHub: false, hubName: "Montreal", offset: 220 },
  { name: "Granby", province: "QC", isHub: false, hubName: "Montreal", offset: 350 },
  { name: "Sherbrooke", province: "QC", isHub: false, hubName: "Montreal", offset: 350 },
  { name: "Trois-Rivieres", province: "QC", isHub: false, hubName: "Montreal", offset: 350 },
  { name: "Quebec City", province: "QC", isHub: false, hubName: "Montreal", offset: 500 },
  { name: "Ottawa", province: "ON", isHub: false, hubName: "Montreal", offset: 400 },
  { name: "Cornwall", province: "ON", isHub: false, hubName: "Montreal", offset: 0 },
  { name: "Brockville", province: "ON", isHub: false, hubName: "Montreal", offset: 0 },
  { name: "Gananoque", province: "ON", isHub: false, hubName: "Montreal", offset: 0 },
  { name: "Kingston", province: "ON", isHub: false, hubName: "Montreal", offset: 0 },
  { name: "Belleville", province: "ON", isHub: false, hubName: "Montreal", offset: 0 },
  { name: "Truro", province: "NS", isHub: false, hubName: "Halifax", offset: 250 },
  { name: "New Glasgow", province: "NS", isHub: false, hubName: "Halifax", offset: 300 },
  { name: "Moncton", province: "NB", isHub: false, hubName: "Halifax", offset: 550 },
  { name: "Saint John", province: "NB", isHub: false, hubName: "Halifax", offset: 550 },
  { name: "Fredericton", province: "NB", isHub: false, hubName: "Halifax", offset: 550 },
  { name: "Charlottetown", province: "PEI", isHub: false, hubName: "Halifax", offset: 600 },
  { name: "Sydney", province: "NS", isHub: false, hubName: "Halifax", offset: 650 },
  { name: "Antigonish", province: "NS", isHub: false, hubName: "Halifax", offset: 500 },
  { name: "Brandon", province: "MB", isHub: false, hubName: "Winnipeg", offset: 300 },
  { name: "Steinbach", province: "MB", isHub: false, hubName: "Winnipeg", offset: 300 },
  { name: "Kenora", province: "ON", isHub: false, hubName: "Winnipeg", offset: 300 },
  { name: "Red Deer", province: "AB", isHub: false, hubName: "Edmonton", offset: 250 },
  { name: "Fort McMurray", province: "AB", isHub: false, hubName: "Edmonton", offset: 600 },
  { name: "Kelowna", province: "BC", isHub: false, hubName: "Vancouver", offset: 450 },
  { name: "Kamloops", province: "BC", isHub: false, hubName: "Vancouver", offset: 350 },
  { name: "Vernon", province: "BC", isHub: false, hubName: "Vancouver", offset: 450 },
  { name: "Victoria", province: "BC", isHub: false, hubName: "Vancouver", offset: 500 },
  { name: "Nanaimo", province: "BC", isHub: false, hubName: "Vancouver", offset: 600 },
  { name: "Dawson Creek", province: "BC", isHub: false, hubName: "Vancouver", offset: 900 },
  { name: "Prince George", province: "BC", isHub: false, hubName: "Vancouver", offset: 900 },
  { name: "Fort St. John", province: "BC", isHub: false, hubName: "Vancouver", offset: 1200 },
  { name: "Prince Rupert", province: "BC", isHub: false, hubName: "Vancouver", offset: 1300 },
  { name: "Surrey", province: "BC", isHub: false, hubName: "Vancouver", offset: 0 },
  { name: "Richmond", province: "BC", isHub: false, hubName: "Vancouver", offset: 0 },
  { name: "Burnaby", province: "BC", isHub: false, hubName: "Vancouver", offset: 0 },
  { name: "Abbotsford", province: "BC", isHub: false, hubName: "Vancouver", offset: 120 },
  { name: "Chilliwack", province: "BC", isHub: false, hubName: "Vancouver", offset: 150 },
];

const WESTERN_HUBS = ["Winnipeg", "Saskatoon", "Regina", "Calgary", "Edmonton", "Vancouver"];
const EASTBOUND_WAIVER_CITIES = ["Pickering", "Ajax", "Whitby", "Oshawa", "Bowmanville"];
const WESTBOUND_WAIVER_CITIES = ["Barrie", "Orillia"];
const KAWARTHA_PETERBOROUGH = ["Kawartha Lakes", "Peterborough"];
const CORRIDOR_CITIES = ["Cornwall", "Brockville", "Gananoque", "Kingston", "Belleville"];

function getHubRate(hub1: string, hub2: string): number | null {
  const key1 = `${hub1}-${hub2}`;
  const key2 = `${hub2}-${hub1}`;
  return BASE_HUB_RATES[key1] ?? BASE_HUB_RATES[key2] ?? null;
}

function findHubForCity(cityName: string): string {
  if (HUBS.includes(cityName)) {
    return cityName;
  }
  
  for (const [hubName, offsets] of Object.entries(HUB_OFFSETS)) {
    if (cityName in offsets) {
      return hubName;
    }
  }
  
  const city = CITIES.find(c => c.name === cityName);
  if (city) {
    return city.hubName;
  }
  
  return "Toronto";
}

function getCityOffset(cityName: string, hubName: string): number {
  if (HUBS.includes(cityName)) {
    return 0;
  }
  
  const hubOffsets = HUB_OFFSETS[hubName];
  if (hubOffsets && cityName in hubOffsets) {
    return hubOffsets[cityName];
  }
  
  const city = CITIES.find(c => c.name === cityName);
  return city?.offset ?? 0;
}

export function getDeliveryEstimate(pickupProvince: string, dropoffProvince: string): string {
  const estimates: Record<string, string> = {
    "ON-AB": "10-14 days",
    "ON-BC": "12-20 days",
    "ON-SK": "9-12 days",
    "ON-MB": "8-11 days",
    "ON-QC": "2-5 days",
    "ON-NB": "8-11 days",
    "ON-PEI": "9-12 days",
    "ON-NS": "9-12 days",
    "ON-NF": "13-19 days",
    "BC-NF": "19-24 days",
    "BC-NS": "14-19 days",
    "BC-NB": "14-19 days",
    "BC-PEI": "14-19 days",
    "BC-QC": "12-17 days",
    "BC-AB": "4-9 days",
    "BC-SK": "7-12 days",
    "BC-MB": "9-14 days",
    "BC-ON": "12-20 days",
    "AB-SK": "4-9 days",
    "AB-MB": "4-11 days",
    "AB-ON": "10-14 days",
    "AB-QC": "12-16 days",
    "AB-NB": "14-18 days",
    "AB-NS": "14-18 days",
    "AB-PEI": "14-18 days",
    "AB-NF": "18-23 days",
    "AB-BC": "4-9 days",
    "SK-MB": "3-6 days",
    "SK-ON": "9-12 days",
    "SK-QC": "10-14 days",
    "SK-BC": "7-12 days",
    "SK-AB": "4-9 days",
    "SK-NB": "12-16 days",
    "SK-NS": "12-16 days",
    "SK-PEI": "12-16 days",
    "SK-NF": "16-21 days",
    "MB-ON": "8-11 days",
    "MB-QC": "9-13 days",
    "MB-BC": "9-14 days",
    "MB-AB": "4-11 days",
    "MB-SK": "3-6 days",
    "MB-NB": "11-15 days",
    "MB-NS": "11-15 days",
    "MB-PEI": "11-15 days",
    "MB-NF": "15-20 days",
    "QC-ON": "2-5 days",
    "QC-NB": "5-8 days",
    "QC-NS": "6-9 days",
    "QC-PEI": "6-9 days",
    "QC-NF": "10-14 days",
    "QC-BC": "12-17 days",
    "QC-AB": "12-16 days",
    "QC-SK": "10-14 days",
    "QC-MB": "9-13 days",
    "NB-NS": "2-4 days",
    "NB-PEI": "2-4 days",
    "NB-NF": "6-10 days",
    "NB-ON": "8-11 days",
    "NB-QC": "5-8 days",
    "NB-BC": "14-19 days",
    "NB-AB": "14-18 days",
    "NB-SK": "12-16 days",
    "NB-MB": "11-15 days",
    "NS-NB": "2-4 days",
    "NS-PEI": "2-4 days",
    "NS-NF": "5-9 days",
    "NS-ON": "9-12 days",
    "NS-QC": "6-9 days",
    "NS-BC": "14-19 days",
    "NS-AB": "14-18 days",
    "NS-SK": "12-16 days",
    "NS-MB": "11-15 days",
    "PEI-NS": "2-4 days",
    "PEI-NB": "2-4 days",
    "PEI-NF": "6-10 days",
    "PEI-ON": "9-12 days",
    "PEI-QC": "6-9 days",
    "PEI-BC": "14-19 days",
    "PEI-AB": "14-18 days",
    "PEI-SK": "12-16 days",
    "PEI-MB": "11-15 days",
    "NF-NS": "5-9 days",
    "NF-NB": "6-10 days",
    "NF-PEI": "6-10 days",
    "NF-ON": "13-19 days",
    "NF-QC": "10-14 days",
    "NF-BC": "19-24 days",
    "NF-AB": "18-23 days",
    "NF-SK": "16-21 days",
    "NF-MB": "15-20 days",
  };

  if (pickupProvince === dropoffProvince) {
    return "1-3 days";
  }

  const key = `${pickupProvince}-${dropoffProvince}`;
  const reverseKey = `${dropoffProvince}-${pickupProvince}`;
  
  return estimates[key] || estimates[reverseKey] || "10-14 days";
}

export interface QuoteResult {
  price: number;
  breakdown: {
    baseHubRate: number;
    pickupOffset: number;
    dropoffOffset: number;
    vehicleSurcharge: number;
    manualTow: number;
    surcharges: number;
  };
  route: {
    originHub: string;
    destHub: string;
  };
  appliedRules: string[];
}

export function calculatePrice(pickupCityName: string, dropoffCityName: string, vehicleType: string, options?: { nonRunner?: boolean; oversize?: boolean; manualTow?: number }): QuoteResult | null {
  const pickupCity = CITIES.find(c => c.name === pickupCityName);
  const dropoffCity = CITIES.find(c => c.name === dropoffCityName);

  if (!pickupCity || !dropoffCity) return null;

  const appliedRules: string[] = [];
  
  let vehicleSurcharge = 0;
  if (vehicleType === "truck" || vehicleType === "suv") {
    vehicleSurcharge = 200;
  } else if (vehicleType === "van") {
    vehicleSurcharge = 200;
  }

  const manualTow = options?.manualTow ?? 0;
  let surcharges = 0;
  if (options?.nonRunner) surcharges += 200;
  if (options?.oversize) surcharges += 300;

  let originHub = findHubForCity(pickupCityName);
  let destHub = findHubForCity(dropoffCityName);

  if (pickupCityName === dropoffCityName) {
    return {
      price: 150 + vehicleSurcharge + manualTow + surcharges,
      breakdown: {
        baseHubRate: 150,
        pickupOffset: 0,
        dropoffOffset: 0,
        vehicleSurcharge,
        manualTow,
        surcharges,
      },
      route: { originHub, destHub },
      appliedRules: ["Same city delivery"],
    };
  }

  if (originHub === destHub) {
    const pickupOffset = getCityOffset(pickupCityName, originHub);
    const dropoffOffset = getCityOffset(dropoffCityName, destHub);
    const baseRate = 300;
    
    return {
      price: baseRate + pickupOffset + dropoffOffset + vehicleSurcharge + manualTow + surcharges,
      breakdown: {
        baseHubRate: baseRate,
        pickupOffset,
        dropoffOffset,
        vehicleSurcharge,
        manualTow,
        surcharges,
      },
      route: { originHub, destHub },
      appliedRules: ["Same hub delivery"],
    };
  }

  let baseHubRate: number | null = null;
  let routeDescription = "";

  if (originHub === "Montreal" && WESTERN_HUBS.includes(destHub)) {
    const montrealToToronto = getHubRate("Montreal", "Toronto") ?? 600;
    const torontoToWest = getHubRate("Toronto", destHub);
    
    if (torontoToWest !== null) {
      baseHubRate = montrealToToronto + torontoToWest;
      appliedRules.push("Montreal→West route via Toronto (Rule #5)");
      routeDescription = `Montreal→Toronto (${montrealToToronto}) + Toronto→${destHub} (${torontoToWest})`;
    }
  }

  if (baseHubRate === null) {
    baseHubRate = getHubRate(originHub, destHub);
  }

  if (baseHubRate === null) {
    if (originHub !== "Toronto" && destHub !== "Toronto") {
      const originToToronto = getHubRate(originHub, "Toronto");
      const torontoToDest = getHubRate("Toronto", destHub);
      
      if (originToToronto !== null && torontoToDest !== null) {
        baseHubRate = originToToronto + torontoToDest;
        appliedRules.push(`Route via Toronto: ${originHub}→Toronto + Toronto→${destHub}`);
      }
    }
  }

  if (baseHubRate === null && originHub !== "Winnipeg" && destHub !== "Winnipeg") {
    const originToWinnipeg = getHubRate(originHub, "Winnipeg");
    const winnipegToDest = getHubRate("Winnipeg", destHub);
    
    if (originToWinnipeg !== null && winnipegToDest !== null) {
      baseHubRate = originToWinnipeg + winnipegToDest;
      appliedRules.push(`Route via Winnipeg: ${originHub}→Winnipeg + Winnipeg→${destHub}`);
    }
  }

  if (baseHubRate === null && originHub !== "Calgary" && destHub !== "Calgary") {
    const originToCalgary = getHubRate(originHub, "Calgary");
    const calgaryToDest = getHubRate("Calgary", destHub);
    
    if (originToCalgary !== null && calgaryToDest !== null) {
      baseHubRate = originToCalgary + calgaryToDest;
      appliedRules.push(`Route via Calgary: ${originHub}→Calgary + Calgary→${destHub}`);
    }
  }

  if (baseHubRate === null) {
    const originToToronto = getHubRate(originHub, "Toronto") ?? 0;
    const torontoToWinnipeg = getHubRate("Toronto", "Winnipeg") ?? 1500;
    const winnipegToDest = getHubRate("Winnipeg", destHub);
    
    if (winnipegToDest !== null) {
      baseHubRate = originToToronto + torontoToWinnipeg + winnipegToDest;
      appliedRules.push(`Multi-hop route: ${originHub}→Toronto→Winnipeg→${destHub}`);
    }
  }

  if (baseHubRate === null) {
    baseHubRate = 3000;
    appliedRules.push("Default long-distance rate applied");
  }

  let pickupOffset = getCityOffset(pickupCityName, originHub);
  let dropoffOffset = getCityOffset(dropoffCityName, destHub);

  if (originHub === "Toronto" && (destHub === "Montreal" || destHub === "Halifax")) {
    if (EASTBOUND_WAIVER_CITIES.includes(pickupCityName)) {
      pickupOffset = 0;
      appliedRules.push(`Eastbound waiver: ${pickupCityName} offset waived (Toronto→${destHub})`);
    }
    
    if (KAWARTHA_PETERBOROUGH.includes(pickupCityName)) {
      pickupOffset = 200;
      appliedRules.push(`Kawartha/Peterborough reduced offset: 200 (instead of 350)`);
    }
  }

  if (originHub === "Toronto" && WESTERN_HUBS.includes(destHub)) {
    if (WESTBOUND_WAIVER_CITIES.includes(pickupCityName)) {
      pickupOffset = 0;
      appliedRules.push(`Westbound waiver: ${pickupCityName} offset waived (Toronto→${destHub})`);
    }
  }

  if (destHub === "Montreal" && originHub === "Toronto") {
    if (CORRIDOR_CITIES.includes(dropoffCityName)) {
      dropoffOffset = 0;
      appliedRules.push(`Montreal corridor: ${dropoffCityName} is on-route (offset = 0)`);
    }
  }

  const total = baseHubRate + pickupOffset + dropoffOffset + vehicleSurcharge + manualTow + surcharges;

  return {
    price: total,
    breakdown: {
      baseHubRate,
      pickupOffset,
      dropoffOffset,
      vehicleSurcharge,
      manualTow,
      surcharges,
    },
    route: { originHub, destHub },
    appliedRules,
  };
}
