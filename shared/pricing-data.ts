export type Hub = 'toronto' | 'montreal' | 'halifax' | 'winnipeg' | 'saskatoon' | 'regina' | 'calgary' | 'edmonton' | 'vancouver' | 'ottawa' | 'stjohns' | 'windsor' | 'quebec' | 'moncton';

export type Province = 'ON' | 'QC' | 'BC' | 'AB' | 'SK' | 'MB' | 'NS' | 'NB' | 'PE' | 'NL';

export const OFF_ROUTE_RATE_PER_KM = 5;
export const OFF_ROUTE_MAX = 1400;

export const hubLocations: Record<Hub, { city: string; province: Province }> = {
  toronto: { city: 'Toronto', province: 'ON' },
  montreal: { city: 'Montreal', province: 'QC' },
  halifax: { city: 'Halifax', province: 'NS' },
  winnipeg: { city: 'Winnipeg', province: 'MB' },
  saskatoon: { city: 'Saskatoon', province: 'SK' },
  regina: { city: 'Regina', province: 'SK' },
  calgary: { city: 'Calgary', province: 'AB' },
  edmonton: { city: 'Edmonton', province: 'AB' },
  vancouver: { city: 'Vancouver', province: 'BC' },
  ottawa: { city: 'Ottawa', province: 'ON' },
  stjohns: { city: "St. John's", province: 'NL' },
  windsor: { city: 'Windsor', province: 'ON' },
  quebec: { city: 'Quebec City', province: 'QC' },
  moncton: { city: 'Moncton', province: 'NB' },
};

export function getAllHubs(): Hub[] {
  return Object.keys(hubLocations) as Hub[];
}

export function getHubProvince(hub: Hub): Province {
  return hubLocations[hub].province;
}

export const provinceTaxRates: Record<Province, { rate: number; name: string }> = {
  'ON': { rate: 0.13, name: 'HST' },
  'QC': { rate: 0.14975, name: 'GST+QST' },
  'BC': { rate: 0.12, name: 'GST+PST' },
  'AB': { rate: 0.05, name: 'GST' },
  'SK': { rate: 0.11, name: 'GST+PST' },
  'MB': { rate: 0.12, name: 'GST+PST' },
  'NS': { rate: 0.14, name: 'HST' },
  'NB': { rate: 0.15, name: 'HST' },
  'PE': { rate: 0.15, name: 'HST' },
  'NL': { rate: 0.15, name: 'HST' },
};

// Hub-to-Hub base rates matrix
export const hubToHubRates: Record<Hub, Partial<Record<Hub, number>>> = {
  vancouver: {
    edmonton: 980,
    calgary: 980,
    saskatoon: 1300,
    regina: 1300,
    winnipeg: 2000,
    toronto: 2250,
    windsor: 2800,
    ottawa: 2750,
    montreal: 2750,
    quebec: 3100,
    moncton: 3750,
    halifax: 3950,
    stjohns: 5500,
  },
  edmonton: {
    vancouver: 980,
    calgary: 500,
    regina: 1000,
    saskatoon: 1000,
    winnipeg: 1500,
    toronto: 1550,
    windsor: 2050,
    ottawa: 2100,
    montreal: 2100,
    quebec: 2500,
    moncton: 3050,
    halifax: 3300,
    stjohns: 4700,
  },
  calgary: {
    vancouver: 980,
    edmonton: 500,
    regina: 1000,
    saskatoon: 1000,
    winnipeg: 1500,
    toronto: 1550,
    windsor: 2050,
    ottawa: 2100,
    montreal: 2100,
    quebec: 2500,
    moncton: 3050,
    halifax: 3300,
    stjohns: 4700,
  },
  regina: {
    vancouver: 1300,
    edmonton: 1000,
    calgary: 1000,
    saskatoon: 600,
    winnipeg: 1500,
    toronto: 1550,
    windsor: 2050,
    ottawa: 2100,
    montreal: 2100,
    quebec: 2500,
    moncton: 3050,
    halifax: 3300,
    stjohns: 4700,
  },
  saskatoon: {
    vancouver: 1300,
    edmonton: 1000,
    calgary: 1000,
    regina: 600,
    winnipeg: 1500,
    toronto: 1550,
    windsor: 2050,
    ottawa: 2100,
    montreal: 2100,
    quebec: 2500,
    moncton: 3050,
    halifax: 3300,
    stjohns: 4700,
  },
  winnipeg: {
    vancouver: 2000,
    edmonton: 1500,
    calgary: 1500,
    regina: 1500,
    saskatoon: 1500,
    toronto: 1500,
    windsor: 2050,
    ottawa: 2100,
    montreal: 2100,
    quebec: 2500,
    moncton: 3050,
    halifax: 3300,
    stjohns: 4700,
  },
  toronto: {
    vancouver: 2250,
    edmonton: 1550,
    calgary: 1550,
    regina: 1500,
    saskatoon: 1500,
    winnipeg: 1500,
    windsor: 500,
    ottawa: 600,
    montreal: 650,
    quebec: 950,
    moncton: 1200,
    halifax: 1400,
    stjohns: 3000,
  },
  windsor: {
    vancouver: 2750,
    edmonton: 2050,
    calgary: 2050,
    regina: 2000,
    saskatoon: 2000,
    winnipeg: 2000,
    toronto: 500,
    ottawa: 1000,
    montreal: 1050,
    quebec: 1400,
    moncton: 1700,
    halifax: 1900,
    stjohns: 3300,
  },
  ottawa: {
    vancouver: 2750,
    edmonton: 2050,
    calgary: 2050,
    regina: 2000,
    saskatoon: 2000,
    winnipeg: 2000,
    toronto: 500,
    windsor: 1000,
    montreal: 500,
    quebec: 950,
    moncton: 1300,
    halifax: 1700,
    stjohns: 3300,
  },
  montreal: {
    vancouver: 2750,
    edmonton: 2100,
    calgary: 2100,
    regina: 2000,
    saskatoon: 2000,
    winnipeg: 2000,
    toronto: 550,
    windsor: 1000,
    ottawa: 500,
    quebec: 500,
    moncton: 1200,
    halifax: 1500,
    stjohns: 2800,
  },
  quebec: {
    vancouver: 3350,
    edmonton: 2500,
    calgary: 2500,
    regina: 2400,
    saskatoon: 2400,
    winnipeg: 2400,
    toronto: 1000,
    windsor: 1300,
    ottawa: 1000,
    montreal: 500,
    moncton: 1100,
    halifax: 1300,
    stjohns: 2700,
  },
  moncton: {
    vancouver: 3750,
    edmonton: 2900,
    calgary: 2900,
    regina: 2800,
    saskatoon: 2800,
    winnipeg: 2800,
    toronto: 1200,
    windsor: 1700,
    ottawa: 1500,
    montreal: 1200,
    quebec: 1100,
    halifax: 900,
    stjohns: 2300,
  },
  halifax: {
    vancouver: 3850,
    edmonton: 2900,
    calgary: 2900,
    regina: 2850,
    saskatoon: 2850,
    winnipeg: 2850,
    toronto: 1400,
    windsor: 1900,
    ottawa: 1500,
    montreal: 1200,
    quebec: 1100,
    moncton: 600,
    stjohns: 1400,
  },
  stjohns: {
    vancouver: 5500,
    edmonton: 4700,
    calgary: 4700,
    regina: 4600,
    saskatoon: 4600,
    winnipeg: 4500,
    toronto: 2800,
    windsor: 3300,
    ottawa: 3300,
    montreal: 2800,
    quebec: 2500,
    moncton: 2000,
    halifax: 1400,
  },
};

// Vancouver Island reference cities with their rates to Vancouver Hub
// For unlisted cities: use closest reference city rate if within 50km, otherwise $5/km from closest city + closest city rate
export const vancouverIslandReferenceCities: Record<string, { rate: number; lat: number; lng: number }> = {
  'campbell river': { rate: 900, lat: 50.0244, lng: -125.2475 },
  'nanaimo': { rate: 500, lat: 49.1659, lng: -123.9401 },
  'victoria': { rate: 500, lat: 48.4284, lng: -123.3656 },
};

// Additional Vancouver Island cities with known rates (mapped to nearest reference)
export const vancouverIslandCities: Record<string, number> = {
  'campbell river': 900,
  'nanaimo': 500,
  'victoria': 500,
  'duncan': 500,
  'courtenay': 700,
  'comox': 700,
  'port alberni': 600,
  'parksville': 550,
  'qualicum beach': 550,
  'ladysmith': 500,
  'chemainus': 500,
  'sidney': 500,
  'sooke': 550,
  'langford': 500,
  'colwood': 500,
  'view royal': 500,
  'esquimalt': 500,
  'saanich': 500,
  'oak bay': 500,
  'north saanich': 500,
  'central saanich': 500,
};

// List of cities known to be on Vancouver Island (for fallback distance-based calculation)
export const allVancouverIslandCityNames: string[] = [
  'campbell river', 'nanaimo', 'victoria', 'duncan', 'courtenay', 'comox',
  'port alberni', 'parksville', 'qualicum beach', 'ladysmith', 'chemainus',
  'sidney', 'sooke', 'langford', 'colwood', 'view royal', 'esquimalt',
  'saanich', 'oak bay', 'north saanich', 'central saanich', 'tofino',
  'ucluelet', 'port hardy', 'port mcneill', 'gold river', 'sayward',
  'cumberland', 'union bay', 'bowser', 'fanny bay', 'malahat', 'mill bay',
  'cobble hill', 'shawnigan lake', 'lake cowichan', 'mesachie lake'
];

// Cities associated with each hub (for free pickup/dropoff when on route)
export const hubCities: Record<Hub, string[]> = {
  vancouver: ['vancouver', 'richmond', 'burnaby', 'coquitlam', 'surrey', 'delta', 'new westminster', 'langley', 'abbotsford', 'chilliwack', 'hope', 'merritt', 'west kelowna', 'kelowna', 'kamloops', 'vernon', 'salmon arm', 'revelstoke', 'north vancouver', 'west vancouver', 'port coquitlam', 'port moody', 'maple ridge', 'pitt meadows', 'mission', 'white rock', 'tsawwassen'],
  edmonton: ['edmonton', 'leduc', 'nisku', 'sherwood park', 'st albert', 'spruce grove', 'stony plain', 'fort saskatchewan', 'beaumont', 'devon'],
  calgary: ['calgary', 'airdrie', 'cochrane', 'okotoks', 'chestermere', 'strathmore', 'high river', 'canmore', 'banff', 'red deer', 'olds', 'blackfalds', 'innisfail', 'lacombe'],
  regina: ['regina', 'moose jaw', 'swift current', 'weyburn', 'estevan', 'yorkton', 'melville'],
  saskatoon: ['saskatoon', 'north battleford', 'prince albert', 'lloydminster', 'humboldt', 'martensville', 'warman', 'langham'],
  winnipeg: ['winnipeg', 'portage la prairie', 'brandon', 'steinbach', 'selkirk', 'winkler', 'morden', 'neepawa', 'dauphin'],
  toronto: ['toronto', 'mississauga', 'brampton', 'vaughan', 'markham', 'richmond hill', 'oakville', 'burlington', 'hamilton', 'kitchener', 'waterloo', 'guelph', 'cambridge', 'barrie', 'orillia', 'newmarket', 'aurora', 'pickering', 'ajax', 'whitby', 'oshawa', 'clarington', 'bowmanville', 'cobourg', 'port hope', 'peterborough', 'belleville', 'kingston', 'brockville', 'cornwall', 'north bay', 'sudbury', 'timmins', 'sault ste marie', 'sault ste. marie', 'thunder bay', 'kenora', 'dryden'],
  windsor: ['windsor', 'leamington', 'amherstburg', 'lasalle', 'tecumseh', 'lakeshore', 'kingsville', 'essex', 'chatham-kent', 'chatham', 'sarnia', 'london', 'st thomas', 'woodstock', 'brantford', 'stratford'],
  ottawa: ['ottawa', 'gatineau', 'kanata', 'orleans', 'nepean', 'barrhaven', 'gloucester', 'rockland', 'casselman', 'embrun', 'kemptville', 'smiths falls', 'carleton place', 'arnprior', 'pembroke', 'petawawa', 'renfrew'],
  montreal: ['montreal', 'laval', 'longueuil', 'brossard', 'terrebonne', 'blainville', 'saint-jerome', 'repentigny', 'mascouche', 'saint-eustache', 'boucherville', 'saint-jean-sur-richelieu', 'chateauguay', 'dollard-des-ormeaux', 'pointe-claire', 'vaudreuil-dorion', 'saint-laurent', 'lasalle', 'lachine', 'verdun', 'westmount', 'mount royal', 'outremont', 'saint-leonard', 'anjou', 'montreal-nord', 'riviere-des-prairies', 'drummondville', 'granby', 'sherbrooke', 'trois-rivieres'],
  quebec: ['quebec city', 'quebec', 'levis', 'beauport', 'charlesbourg', 'sainte-foy', 'cap-rouge', 'saint-augustin-de-desmaures', 'ancienne-lorette', 'val-belair', 'loretteville', 'saint-emile', 'lac-beauport', 'boischatel', 'saint-ferreol-les-neiges', 'sainte-anne-de-beaupre', 'baie-saint-paul', 'la malbaie', 'tadoussac', 'rimouski', 'riviere-du-loup'],
  moncton: ['moncton', 'dieppe', 'riverview', 'shediac', 'sackville', 'amherst', 'sussex', 'saint john', 'fredericton', 'oromocto', 'bathurst', 'miramichi', 'campbellton', 'edmundston'],
  halifax: ['halifax', 'dartmouth', 'bedford', 'sackville', 'cole harbour', 'eastern passage', 'fall river', 'waverley', 'lower sackville', 'middle sackville', 'timberlea', 'hammonds plains', 'tantallon', 'truro', 'new glasgow', 'antigonish', 'sydney', 'glace bay', 'north sydney', 'port hawkesbury', 'bridgewater', 'lunenburg', 'yarmouth', 'kentville', 'wolfville', 'windsor', 'annapolis royal'],
  stjohns: ['st johns', "st. john's", 'st john\'s', 'mount pearl', 'paradise', 'conception bay south', 'torbay', 'portugal cove-st philips', 'st philips', 'corner brook', 'gander', 'grand falls-windsor', 'clarenville', 'carbonear', 'bay roberts', 'harbour grace', 'stephenville', 'deer lake'],
};

// Find the hub for a given city
export function findCityHub(city: string): { city: string; hub: Hub; province: Province } | null {
  const normalizedCity = city.toLowerCase().trim();
  
  // Check if it's a Vancouver Island city
  if (vancouverIslandCities[normalizedCity]) {
    return { city, hub: 'vancouver', province: 'BC' };
  }
  
  // Check each hub's cities
  for (const [hub, cities] of Object.entries(hubCities)) {
    if (cities.some(c => c.toLowerCase() === normalizedCity || normalizedCity.includes(c.toLowerCase()) || c.toLowerCase().includes(normalizedCity))) {
      return { 
        city, 
        hub: hub as Hub, 
        province: hubLocations[hub as Hub].province 
      };
    }
  }
  
  // Check if city name matches hub directly
  for (const [hubKey, hubInfo] of Object.entries(hubLocations)) {
    if (hubInfo.city.toLowerCase() === normalizedCity) {
      return { city, hub: hubKey as Hub, province: hubInfo.province };
    }
  }
  
  return null;
}

// Get the rate for a Vancouver Island city
export function getVancouverIslandRate(city: string): number | null {
  const normalizedCity = city.toLowerCase().trim();
  return vancouverIslandCities[normalizedCity] || null;
}

// Check if a city is on Vancouver Island
export function isVancouverIslandCity(city: string): boolean {
  const normalizedCity = city.toLowerCase().trim();
  return normalizedCity in vancouverIslandCities;
}

export const provinceNames: Record<Province, string> = {
  'ON': 'Ontario',
  'QC': 'Quebec',
  'BC': 'British Columbia',
  'AB': 'Alberta',
  'SK': 'Saskatchewan',
  'MB': 'Manitoba',
  'NS': 'Nova Scotia',
  'NB': 'New Brunswick',
  'PE': 'Prince Edward Island',
  'NL': 'Newfoundland and Labrador',
};

export function getProvinceForCity(city: string): Province | null {
  if (!city) return null;
  const result = findCityHub(city);
  return result ? result.province : null;
}

// Find hub-to-hub rate
export function findHubToHubRate(fromHub: Hub, toHub: Hub): number | null {
  if (fromHub === toHub) return 0;
  return hubToHubRates[fromHub]?.[toHub] ?? null;
}

// Check if a hub is on the route between two hubs
export function isOnRoute(checkHub: Hub, fromHub: Hub, toHub: Hub): boolean {
  return checkHub === fromHub || checkHub === toHub;
}

export interface PriceCalculation {
  pickupCity: string;
  dropoffCity: string;
  pickupHub: Hub;
  dropoffHub: Hub;
  dropoffProvince: Province;
  baseRate: number;
  pickupSurcharge: number;
  dropoffSurcharge: number;
  isFreePickup: boolean;
  isFreeDropoff: boolean;
  vehicleSurcharge: number;
  subtotal: number;
  taxRate: number;
  taxName: string;
  tax: number;
  processingFee: number;
  total: number;
}

// Calculate price for a route
export function calculatePrice(
  pickupCity: string,
  dropoffCity: string,
  vehicleType: string = 'Sedan'
): PriceCalculation | null {
  const pickupHub = findCityHub(pickupCity);
  const dropoffHub = findCityHub(dropoffCity);
  
  if (!pickupHub || !dropoffHub) {
    return null;
  }
  
  // Get the base hub-to-hub rate
  let baseRate = findHubToHubRate(pickupHub.hub, dropoffHub.hub);
  if (baseRate === null) {
    return null;
  }
  
  // Check for Vancouver Island surcharges
  let pickupSurcharge = 0;
  let dropoffSurcharge = 0;
  
  const pickupIslandRate = getVancouverIslandRate(pickupCity);
  const dropoffIslandRate = getVancouverIslandRate(dropoffCity);
  
  if (pickupIslandRate !== null) {
    pickupSurcharge = pickupIslandRate;
  }
  
  if (dropoffIslandRate !== null) {
    dropoffSurcharge = dropoffIslandRate;
  }
  
  // Vehicle surcharge
  let vehicleSurcharge = 0;
  const vehicleLower = vehicleType.toLowerCase();
  if (vehicleLower.includes('pickup') || vehicleLower.includes('large suv')) {
    vehicleSurcharge = 300;
  } else if (vehicleLower.includes('van') || vehicleLower.includes('large truck')) {
    vehicleSurcharge = 400;
  }
  
  const subtotal = baseRate + pickupSurcharge + dropoffSurcharge + vehicleSurcharge;
  
  // Use destination province tax rate
  const destinationTax = provinceTaxRates[dropoffHub.province] || provinceTaxRates['ON'];
  const taxRate = destinationTax.rate;
  const taxName = destinationTax.name;
  const tax = subtotal * taxRate;
  
  const processingFeeRate = 0.035;
  const processingFee = (subtotal + tax) * processingFeeRate;
  const total = subtotal + tax + processingFee;
  
  return {
    pickupCity,
    dropoffCity,
    pickupHub: pickupHub.hub,
    dropoffHub: dropoffHub.hub,
    dropoffProvince: dropoffHub.province,
    baseRate,
    pickupSurcharge,
    dropoffSurcharge,
    isFreePickup: pickupIslandRate === null,
    isFreeDropoff: dropoffIslandRate === null,
    vehicleSurcharge,
    subtotal,
    taxRate,
    taxName,
    tax: Math.round(tax * 100) / 100,
    processingFee: Math.round(processingFee * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

// Find a route between two cities
export function findRoute(pickupCity: string, dropoffCity: string): { fromHub: Hub; toHub: Hub; rate: number } | null {
  const pickupHub = findCityHub(pickupCity);
  const dropoffHub = findCityHub(dropoffCity);
  
  if (!pickupHub || !dropoffHub) {
    return null;
  }
  
  const rate = findHubToHubRate(pickupHub.hub, dropoffHub.hub);
  if (rate === null) {
    return null;
  }
  
  return {
    fromHub: pickupHub.hub,
    toHub: dropoffHub.hub,
    rate,
  };
}
