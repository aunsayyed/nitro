export type Hub = 'toronto' | 'montreal' | 'halifax' | 'winnipeg' | 'saskatoon' | 'regina' | 'calgary' | 'edmonton' | 'vancouver' | 'ottawa';

export type Province = 'ON' | 'QC' | 'BC' | 'AB' | 'SK' | 'MB' | 'NS' | 'NB' | 'PE' | 'NL';

export const DISTANCE_RATE_PER_KM = 0.72;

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
};

export function getAllHubs(): Hub[] {
  return Object.keys(hubLocations) as Hub[];
}

export function getHubProvince(hub: Hub): Province {
  return hubLocations[hub].province;
}

export function isOnRoute(cityHub: Hub, fromHub: Hub, toHub: Hub): boolean {
  const hubOrder: Hub[] = ['halifax', 'montreal', 'toronto', 'winnipeg', 'saskatoon', 'regina', 'calgary', 'edmonton', 'vancouver'];
  const cityIndex = hubOrder.indexOf(cityHub);
  const fromIndex = hubOrder.indexOf(fromHub);
  const toIndex = hubOrder.indexOf(toHub);
  
  if (cityIndex === -1 || fromIndex === -1 || toIndex === -1) return false;
  
  const minIndex = Math.min(fromIndex, toIndex);
  const maxIndex = Math.max(fromIndex, toIndex);
  
  return cityIndex >= minIndex && cityIndex <= maxIndex;
}

export const provinceTaxRates: Record<Province, { rate: number; name: string }> = {
  'ON': { rate: 0.13, name: 'HST' },      // Ontario - 13% HST
  'QC': { rate: 0.14975, name: 'GST+QST' }, // Quebec - 5% GST + 9.975% QST
  'BC': { rate: 0.12, name: 'GST+PST' },  // BC - 5% GST + 7% PST
  'AB': { rate: 0.05, name: 'GST' },      // Alberta - 5% GST only
  'SK': { rate: 0.11, name: 'GST+PST' },  // Saskatchewan - 5% GST + 6% PST
  'MB': { rate: 0.12, name: 'GST+PST' },  // Manitoba - 5% GST + 7% PST
  'NS': { rate: 0.15, name: 'HST' },      // Nova Scotia - 15% HST
  'NB': { rate: 0.15, name: 'HST' },      // New Brunswick - 15% HST
  'PE': { rate: 0.15, name: 'HST' },      // PEI - 15% HST
  'NL': { rate: 0.15, name: 'HST' },      // Newfoundland - 15% HST
};

export interface HubToHubRate {
  from: Hub;
  to: Hub;
  rate: number;
}

export interface CityOffset {
  city: string;
  hub: Hub;
  province: Province;
  offset: number;
  noChargeDirections?: ('east' | 'west')[];
  reducedOffset?: number;
  reducedDirections?: ('east' | 'west')[];
}

export const hubToHubRates: HubToHubRate[] = [
  // Toronto routes
  { from: 'toronto', to: 'montreal', rate: 600 },
  { from: 'toronto', to: 'halifax', rate: 1200 },
  { from: 'toronto', to: 'winnipeg', rate: 1500 },
  { from: 'toronto', to: 'saskatoon', rate: 1550 },
  { from: 'toronto', to: 'regina', rate: 1550 },
  { from: 'toronto', to: 'edmonton', rate: 1550 },
  { from: 'toronto', to: 'calgary', rate: 1550 },
  { from: 'toronto', to: 'vancouver', rate: 2250 },
  // Montreal routes
  { from: 'montreal', to: 'toronto', rate: 600 },
  { from: 'montreal', to: 'halifax', rate: 1000 },
  { from: 'montreal', to: 'winnipeg', rate: 2200 },
  { from: 'montreal', to: 'saskatoon', rate: 2200 },
  { from: 'montreal', to: 'regina', rate: 2200 },
  { from: 'montreal', to: 'edmonton', rate: 2200 },
  { from: 'montreal', to: 'calgary', rate: 2200 },
  { from: 'montreal', to: 'vancouver', rate: 2650 },
  // Halifax routes
  { from: 'halifax', to: 'toronto', rate: 1200 },
  { from: 'halifax', to: 'montreal', rate: 1000 },
  { from: 'halifax', to: 'winnipeg', rate: 2850 },
  { from: 'halifax', to: 'saskatoon', rate: 2850 },
  { from: 'halifax', to: 'regina', rate: 2850 },
  { from: 'halifax', to: 'edmonton', rate: 2850 },
  { from: 'halifax', to: 'calgary', rate: 2850 },
  { from: 'halifax', to: 'vancouver', rate: 3450 },
  // Winnipeg routes
  { from: 'winnipeg', to: 'montreal', rate: 2200 },
  { from: 'winnipeg', to: 'halifax', rate: 2850 },
  { from: 'winnipeg', to: 'toronto', rate: 1550 },
  { from: 'winnipeg', to: 'saskatoon', rate: 1550 },
  { from: 'winnipeg', to: 'regina', rate: 1550 },
  { from: 'winnipeg', to: 'edmonton', rate: 1550 },
  { from: 'winnipeg', to: 'calgary', rate: 1550 },
  { from: 'winnipeg', to: 'vancouver', rate: 2250 },
  // Saskatoon routes
  { from: 'saskatoon', to: 'montreal', rate: 2200 },
  { from: 'saskatoon', to: 'halifax', rate: 1200 },
  { from: 'saskatoon', to: 'winnipeg', rate: 1500 },
  { from: 'saskatoon', to: 'toronto', rate: 1550 },
  { from: 'saskatoon', to: 'regina', rate: 1500 },
  { from: 'saskatoon', to: 'edmonton', rate: 1550 },
  { from: 'saskatoon', to: 'calgary', rate: 1550 },
  { from: 'saskatoon', to: 'vancouver', rate: 2250 },
  // Regina routes
  { from: 'regina', to: 'montreal', rate: 2200 },
  { from: 'regina', to: 'halifax', rate: 2850 },
  { from: 'regina', to: 'winnipeg', rate: 1500 },
  { from: 'regina', to: 'toronto', rate: 1550 },
  { from: 'regina', to: 'saskatoon', rate: 800 },
  { from: 'regina', to: 'edmonton', rate: 1200 },
  { from: 'regina', to: 'calgary', rate: 1200 },
  { from: 'regina', to: 'vancouver', rate: 1900 },
  // Edmonton routes
  { from: 'edmonton', to: 'montreal', rate: 2200 },
  { from: 'edmonton', to: 'halifax', rate: 2850 },
  { from: 'edmonton', to: 'winnipeg', rate: 1500 },
  { from: 'edmonton', to: 'toronto', rate: 1550 },
  { from: 'edmonton', to: 'saskatoon', rate: 900 },
  { from: 'edmonton', to: 'regina', rate: 900 },
  { from: 'edmonton', to: 'calgary', rate: 600 },
  { from: 'edmonton', to: 'vancouver', rate: 900 },
  // Calgary routes
  { from: 'calgary', to: 'montreal', rate: 2200 },
  { from: 'calgary', to: 'halifax', rate: 2850 },
  { from: 'calgary', to: 'winnipeg', rate: 1500 },
  { from: 'calgary', to: 'toronto', rate: 1550 },
  { from: 'calgary', to: 'saskatoon', rate: 900 },
  { from: 'calgary', to: 'regina', rate: 900 },
  { from: 'calgary', to: 'edmonton', rate: 600 },
  { from: 'calgary', to: 'vancouver', rate: 900 },
  // Vancouver routes
  { from: 'vancouver', to: 'montreal', rate: 2650 },
  { from: 'vancouver', to: 'halifax', rate: 3450 },
  { from: 'vancouver', to: 'winnipeg', rate: 2250 },
  { from: 'vancouver', to: 'toronto', rate: 2250 },
  { from: 'vancouver', to: 'saskatoon', rate: 2250 },
  { from: 'vancouver', to: 'regina', rate: 2250 },
  { from: 'vancouver', to: 'edmonton', rate: 900 },
  { from: 'vancouver', to: 'calgary', rate: 900 },
];

export const cityOffsets: CityOffset[] = [
  // Toronto Hub cities (Ontario)
  { city: 'windsor', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'sarnia', hub: 'toronto', province: 'ON', offset: 600 },
  { city: 'chatham', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'chatham-kent', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'london', hub: 'toronto', province: 'ON', offset: 400 },
  { city: 'st. thomas', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'st thomas', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'brantford', hub: 'toronto', province: 'ON', offset: 400 },
  { city: 'kitchener', hub: 'toronto', province: 'ON', offset: 200 },
  { city: 'waterloo', hub: 'toronto', province: 'ON', offset: 200 },
  { city: 'cambridge', hub: 'toronto', province: 'ON', offset: 200 },
  { city: 'guelph', hub: 'toronto', province: 'ON', offset: 200 },
  { city: 'hamilton', hub: 'toronto', province: 'ON', offset: 200 },
  { city: 'grimsby', hub: 'toronto', province: 'ON', offset: 200 },
  { city: 'st. catharines', hub: 'toronto', province: 'ON', offset: 250 },
  { city: 'st catharines', hub: 'toronto', province: 'ON', offset: 250 },
  { city: 'niagara falls', hub: 'toronto', province: 'ON', offset: 250 },
  { city: 'thorold', hub: 'toronto', province: 'ON', offset: 250 },
  { city: 'welland', hub: 'toronto', province: 'ON', offset: 250 },
  { city: 'fort erie', hub: 'toronto', province: 'ON', offset: 400 },
  { city: 'milton', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'acton', hub: 'toronto', province: 'ON', offset: 150 },
  { city: 'georgetown', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'burlington', hub: 'toronto', province: 'ON', offset: 150 },
  { city: 'oakville', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'brampton', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'toronto', hub: 'toronto', province: 'ON', offset: 0 },
  { city: 'vaughan', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'richmond hill', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'markham', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'stouffville', hub: 'toronto', province: 'ON', offset: 120 },
  { city: 'mississauga', hub: 'toronto', province: 'ON', offset: 120 },
  // Free on-route east (Toronto to Montreal/Halifax)
  { city: 'pickering', hub: 'toronto', province: 'ON', offset: 120, noChargeDirections: ['east'] },
  { city: 'ajax', hub: 'toronto', province: 'ON', offset: 120, noChargeDirections: ['east'] },
  { city: 'whitby', hub: 'toronto', province: 'ON', offset: 120, noChargeDirections: ['east'] },
  { city: 'oshawa', hub: 'toronto', province: 'ON', offset: 120, noChargeDirections: ['east'] },
  { city: 'bowmanville', hub: 'toronto', province: 'ON', offset: 120, noChargeDirections: ['east'] },
  { city: 'clarington', hub: 'toronto', province: 'ON', offset: 120, noChargeDirections: ['east'] },
  { city: 'port hope', hub: 'toronto', province: 'ON', offset: 200, noChargeDirections: ['east'] },
  { city: 'cobourg', hub: 'toronto', province: 'ON', offset: 200, noChargeDirections: ['east'] },
  { city: 'colborne', hub: 'toronto', province: 'ON', offset: 250, noChargeDirections: ['east'] },
  { city: 'brighton', hub: 'toronto', province: 'ON', offset: 250, noChargeDirections: ['east'] },
  { city: 'quinte west', hub: 'toronto', province: 'ON', offset: 300, noChargeDirections: ['east'] },
  { city: 'belleville', hub: 'toronto', province: 'ON', offset: 350, noChargeDirections: ['east'] },
  { city: 'napanee', hub: 'toronto', province: 'ON', offset: 400, noChargeDirections: ['east'] },
  { city: 'kingston', hub: 'toronto', province: 'ON', offset: 450, noChargeDirections: ['east'] },
  { city: 'cornwall', hub: 'toronto', province: 'ON', offset: 550, noChargeDirections: ['east'] },
  { city: 'brockville', hub: 'toronto', province: 'ON', offset: 450, noChargeDirections: ['east'] },
  { city: 'gananoque', hub: 'toronto', province: 'ON', offset: 400, noChargeDirections: ['east'] },
  // Free on-route west (Toronto to Winnipeg and beyond) - also free coming FROM west
  { city: 'aurora', hub: 'toronto', province: 'ON', offset: 150 },
  { city: 'newmarket', hub: 'toronto', province: 'ON', offset: 150 },
  { city: 'barrie', hub: 'toronto', province: 'ON', offset: 350, noChargeDirections: ['east', 'west'] },
  { city: 'innisfil', hub: 'toronto', province: 'ON', offset: 300, noChargeDirections: ['east', 'west'] },
  { city: 'orillia', hub: 'toronto', province: 'ON', offset: 450, noChargeDirections: ['east', 'west'] },
  { city: 'parry sound', hub: 'toronto', province: 'ON', offset: 700, noChargeDirections: ['east', 'west'] },
  { city: 'sudbury', hub: 'toronto', province: 'ON', offset: 900, noChargeDirections: ['east', 'west'] },
  { city: 'greater sudbury', hub: 'toronto', province: 'ON', offset: 900, noChargeDirections: ['east', 'west'] },
  { city: 'north bay', hub: 'toronto', province: 'ON', offset: 900, noChargeDirections: ['east', 'west'] },
  { city: 'sault ste marie', hub: 'toronto', province: 'ON', offset: 1200, noChargeDirections: ['east', 'west'] },
  { city: 'sault ste. marie', hub: 'toronto', province: 'ON', offset: 1200, noChargeDirections: ['east', 'west'] },
  { city: 'thunder bay', hub: 'toronto', province: 'ON', offset: 1500, noChargeDirections: ['east', 'west'] },
  { city: 'nipigon', hub: 'toronto', province: 'ON', offset: 1600, noChargeDirections: ['east', 'west'] },
  { city: 'timmins', hub: 'toronto', province: 'ON', offset: 1200, noChargeDirections: ['east', 'west'] },
  { city: 'tobermory', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'grand bend', hub: 'toronto', province: 'ON', offset: 500 },
  { city: 'kawartha lakes', hub: 'toronto', province: 'ON', offset: 350 },
  { city: 'peterborough', hub: 'toronto', province: 'ON', offset: 350 },
  { city: 'ottawa', hub: 'toronto', province: 'ON', offset: 550 },
  { city: 'kenora', hub: 'winnipeg', province: 'ON', offset: 1000 },
  
  // Montreal Hub cities (Quebec) - Free dropoff from Toronto going east
  { city: 'montreal', hub: 'montreal', province: 'QC', offset: 0 },
  { city: 'laval', hub: 'montreal', province: 'QC', offset: 120, noChargeDirections: ['west'] },
  { city: 'saint-eustache', hub: 'montreal', province: 'QC', offset: 150, noChargeDirections: ['west'] },
  { city: 'longueuil', hub: 'montreal', province: 'QC', offset: 150 },
  { city: 'saint-jean-sur-richelieu', hub: 'montreal', province: 'QC', offset: 150 },
  { city: 'trois-rivières', hub: 'montreal', province: 'QC', offset: 300, noChargeDirections: ['east'] },
  { city: 'trois-rivieres', hub: 'montreal', province: 'QC', offset: 300, noChargeDirections: ['east'] },
  { city: 'sherbrooke', hub: 'montreal', province: 'QC', offset: 400 },
  { city: 'quebec city', hub: 'montreal', province: 'QC', offset: 300, noChargeDirections: ['east'] },
  { city: 'québec', hub: 'montreal', province: 'QC', offset: 300, noChargeDirections: ['east'] },
  { city: 'quebec', hub: 'montreal', province: 'QC', offset: 300, noChargeDirections: ['east'] },
  { city: 'mont-joli', hub: 'montreal', province: 'QC', offset: 600 },
  
  // New Brunswick cities - Free on-route Montreal to Halifax
  { city: 'edmundston', hub: 'montreal', province: 'NB', offset: 600, noChargeDirections: ['east'] },
  { city: 'grand falls', hub: 'montreal', province: 'NB', offset: 600, noChargeDirections: ['east'] },
  { city: 'woodstock', hub: 'montreal', province: 'NB', offset: 600, noChargeDirections: ['east'] },
  { city: 'fredericton', hub: 'montreal', province: 'NB', offset: 600, noChargeDirections: ['east'] },
  { city: 'saint john', hub: 'montreal', province: 'NB', offset: 600, noChargeDirections: ['east'] },
  { city: 'miramichi', hub: 'montreal', province: 'NB', offset: 750, noChargeDirections: ['east'] },
  { city: 'moncton', hub: 'montreal', province: 'NB', offset: 750, noChargeDirections: ['east'] },
  { city: 'bathurst', hub: 'montreal', province: 'NB', offset: 750, noChargeDirections: ['east'] },
  
  // Nova Scotia cities - Free on-route Montreal to Halifax
  { city: 'halifax', hub: 'halifax', province: 'NS', offset: 0 },
  { city: 'truro', hub: 'halifax', province: 'NS', offset: 200, noChargeDirections: ['east'] },
  { city: 'amherst', hub: 'halifax', province: 'NS', offset: 300, noChargeDirections: ['east'] },
  { city: 'antigonish', hub: 'halifax', province: 'NS', offset: 500 },
  
  // PEI
  { city: 'charlottetown', hub: 'halifax', province: 'PE', offset: 1000 },
  
  // Newfoundland
  { city: 'corner brook', hub: 'halifax', province: 'NL', offset: 1100 },
  { city: 'gander', hub: 'halifax', province: 'NL', offset: 1200 },
  { city: "st. john's", hub: 'halifax', province: 'NL', offset: 1200 },
  { city: "st john's", hub: 'halifax', province: 'NL', offset: 1200 },
  
  // Winnipeg Hub cities (Manitoba)
  { city: 'winnipeg', hub: 'winnipeg', province: 'MB', offset: 0 },
  { city: 'selkirk', hub: 'winnipeg', province: 'MB', offset: 400 },
  { city: 'portage la prairie', hub: 'winnipeg', province: 'MB', offset: 400 },
  { city: 'morden', hub: 'winnipeg', province: 'MB', offset: 500 },
  { city: 'winkler', hub: 'winnipeg', province: 'MB', offset: 500 },
  { city: 'brandon', hub: 'winnipeg', province: 'MB', offset: 400 },
  // Free dropoff on Toronto to Regina route
  { city: 'neepawa', hub: 'winnipeg', province: 'MB', offset: 400, noChargeDirections: ['west'] },
  { city: 'minnedosa', hub: 'winnipeg', province: 'MB', offset: 400, noChargeDirections: ['west'] },
  
  // Saskatchewan cities - Free dropoff on Toronto to Regina/Saskatoon routes
  { city: 'saskatoon', hub: 'saskatoon', province: 'SK', offset: 0 },
  { city: 'regina', hub: 'regina', province: 'SK', offset: 0 },
  { city: 'yorkton', hub: 'regina', province: 'SK', offset: 400, noChargeDirections: ['west'] },
  { city: 'humboldt', hub: 'saskatoon', province: 'SK', offset: 300, noChargeDirections: ['west'] },
  { city: 'foam lake', hub: 'saskatoon', province: 'SK', offset: 400, noChargeDirections: ['west'] },
  { city: 'wynyard', hub: 'saskatoon', province: 'SK', offset: 350, noChargeDirections: ['west'] },
  { city: 'north battleford', hub: 'saskatoon', province: 'SK', offset: 300, noChargeDirections: ['west'] },
  { city: 'moose jaw', hub: 'regina', province: 'SK', offset: 200, noChargeDirections: ['west'] },
  { city: 'swift current', hub: 'regina', province: 'SK', offset: 400, noChargeDirections: ['west'] },
  { city: 'maple creek', hub: 'regina', province: 'SK', offset: 500, noChargeDirections: ['west'] },
  
  // Calgary Hub cities (Alberta) - Free dropoff on Toronto to Calgary route
  { city: 'calgary', hub: 'calgary', province: 'AB', offset: 0 },
  { city: 'airdrie', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'okotoks', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'strathmore', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'red deer', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'olds', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'blackfalds', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'brooks', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'medicine hat', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'lethbridge', hub: 'calgary', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  
  // Edmonton Hub cities (Alberta) - Free dropoff on Toronto to Edmonton route
  { city: 'edmonton', hub: 'edmonton', province: 'AB', offset: 0 },
  { city: 'nisku', hub: 'edmonton', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'leduc', hub: 'edmonton', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'lloydminster', hub: 'edmonton', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'vegreville', hub: 'edmonton', province: 'AB', offset: 0, noChargeDirections: ['west'] },
  { city: 'fort mcmurray', hub: 'edmonton', province: 'AB', offset: 1200 },
  { city: 'fort mac', hub: 'edmonton', province: 'AB', offset: 1200 },
  { city: 'grande prairie', hub: 'edmonton', province: 'AB', offset: 900 },
  { city: 'high level', hub: 'edmonton', province: 'AB', offset: 1200 },
  
  // BC cities from Edmonton hub
  { city: 'prince george', hub: 'edmonton', province: 'BC', offset: 1200 },
  { city: 'fraser lake', hub: 'edmonton', province: 'BC', offset: 1500 },
  
  // Vancouver Hub cities (BC) - Free dropoff on Toronto to Vancouver route
  { city: 'vancouver', hub: 'vancouver', province: 'BC', offset: 0 },
  { city: 'burnaby', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'coquitlam', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'richmond', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'surrey', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'delta', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'langley', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'abbotsford', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'mission', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'chilliwack', hub: 'vancouver', province: 'BC', offset: 0, noChargeDirections: ['west'] },
  { city: 'hope', hub: 'vancouver', province: 'BC', offset: 200, noChargeDirections: ['west'] },
  { city: 'merritt', hub: 'vancouver', province: 'BC', offset: 300, noChargeDirections: ['west'] },
  { city: 'kamloops', hub: 'vancouver', province: 'BC', offset: 400, noChargeDirections: ['west'] },
  { city: 'kelowna', hub: 'vancouver', province: 'BC', offset: 400, noChargeDirections: ['west'] },
  { city: 'vernon', hub: 'vancouver', province: 'BC', offset: 450, noChargeDirections: ['west'] },
  { city: 'salmon arm', hub: 'vancouver', province: 'BC', offset: 500, noChargeDirections: ['west'] },
  { city: 'revelstoke', hub: 'vancouver', province: 'BC', offset: 600, noChargeDirections: ['west'] },
  { city: 'canmore', hub: 'calgary', province: 'AB', offset: 200, noChargeDirections: ['west'] },
  { city: 'banff', hub: 'calgary', province: 'AB', offset: 200, noChargeDirections: ['west'] },
  { city: 'victoria', hub: 'vancouver', province: 'BC', offset: 500 },
  { city: 'nanaimo', hub: 'vancouver', province: 'BC', offset: 600 },
];

const hubOrder: Hub[] = ['halifax', 'montreal', 'toronto', 'winnipeg', 'saskatoon', 'regina', 'calgary', 'edmonton', 'vancouver'];

function getHubIndex(hub: Hub): number {
  return hubOrder.indexOf(hub);
}

function isGoingEast(fromHub: Hub, toHub: Hub): boolean {
  return getHubIndex(fromHub) > getHubIndex(toHub);
}

function isGoingWest(fromHub: Hub, toHub: Hub): boolean {
  return getHubIndex(fromHub) < getHubIndex(toHub);
}

function normalizeCity(city: string): string {
  return city.toLowerCase()
    .replace(/,.*$/, '')
    .replace(/\s+(on|qc|bc|ab|sk|mb|ns|nb|pe|nl)$/i, '')
    .trim();
}

export function findCityOffset(cityName: string): CityOffset | null {
  const normalized = normalizeCity(cityName);
  return cityOffsets.find(c => normalizeCity(c.city) === normalized) || null;
}

export function findHubToHubRate(fromHub: Hub, toHub: Hub): number | null {
  if (fromHub === toHub) return 0;
  
  const direct = hubToHubRates.find(r => r.from === fromHub && r.to === toHub);
  if (direct) return direct.rate;
  
  const reverse = hubToHubRates.find(r => r.from === toHub && r.to === fromHub);
  if (reverse) return reverse.rate;
  
  // Route through Toronto for eastern cities going west
  if (['montreal', 'halifax'].includes(fromHub) && ['winnipeg', 'saskatoon', 'regina', 'calgary', 'edmonton', 'vancouver'].includes(toHub)) {
    const toToronto = findHubToHubRate(fromHub, 'toronto');
    const fromToronto = findHubToHubRate('toronto', toHub);
    if (toToronto !== null && fromToronto !== null) {
      return toToronto + fromToronto;
    }
  }
  
  // Route through Toronto for western cities going east
  if (['winnipeg', 'saskatoon', 'regina', 'calgary', 'edmonton', 'vancouver'].includes(fromHub) && ['montreal', 'halifax'].includes(toHub)) {
    const toToronto = findHubToHubRate(fromHub, 'toronto');
    const fromToronto = findHubToHubRate('toronto', toHub);
    if (toToronto !== null && fromToronto !== null) {
      return toToronto + fromToronto;
    }
  }
  
  // Route through Winnipeg for prairie cities
  if (['saskatoon', 'regina'].includes(fromHub) && ['calgary', 'edmonton', 'vancouver'].includes(toHub)) {
    const toWinnipeg = findHubToHubRate(fromHub, 'winnipeg');
    const fromWinnipeg = findHubToHubRate('winnipeg', toHub);
    if (toWinnipeg !== null && fromWinnipeg !== null) {
      return fromWinnipeg;
    }
  }
  
  // Route through Calgary for Edmonton to Vancouver
  if (fromHub === 'edmonton' && toHub === 'vancouver') {
    return 900; // Same as Calgary to Vancouver
  }
  if (fromHub === 'vancouver' && toHub === 'edmonton') {
    return 900;
  }
  
  return null;
}

export function calculateCityOffset(cityOffset: CityOffset, fromHub: Hub, toHub: Hub): number {
  const direction = isGoingEast(fromHub, toHub) ? 'east' : isGoingWest(fromHub, toHub) ? 'west' : null;
  
  if (direction && cityOffset.noChargeDirections?.includes(direction)) {
    return 0;
  }
  
  if (direction && cityOffset.reducedDirections?.includes(direction) && cityOffset.reducedOffset !== undefined) {
    return cityOffset.reducedOffset;
  }
  
  return cityOffset.offset;
}

export interface PriceCalculation {
  pickupHub: Hub;
  dropoffHub: Hub;
  pickupProvince: Province;
  dropoffProvince: Province;
  pickupOffset: number;
  dropoffOffset: number;
  hubToHubRate: number;
  baseRate: number;
  vehicleSurcharge: number;
  subtotal: number;
  taxRate: number;
  taxName: string;
  tax: number;
  processingFee: number;
  total: number;
  pickupCity: string;
  dropoffCity: string;
}

export function calculateHubBasedPrice(
  pickupCity: string,
  dropoffCity: string,
  vehicleType: string
): PriceCalculation | null {
  const pickupCityOffset = findCityOffset(pickupCity);
  const dropoffCityOffset = findCityOffset(dropoffCity);
  
  if (!pickupCityOffset || !dropoffCityOffset) {
    return null;
  }
  
  const hubRate = findHubToHubRate(pickupCityOffset.hub, dropoffCityOffset.hub);
  if (hubRate === null) {
    return null;
  }
  
  const pickupOffset = calculateCityOffset(pickupCityOffset, pickupCityOffset.hub, dropoffCityOffset.hub);
  const dropoffOffset = calculateCityOffset(dropoffCityOffset, pickupCityOffset.hub, dropoffCityOffset.hub);
  
  let vehicleSurcharge = 0;
  const vehicleLower = vehicleType.toLowerCase();
  if (vehicleLower.includes('pickup') || vehicleLower.includes('large suv')) {
    vehicleSurcharge = 300;
  } else if (vehicleLower.includes('van') || vehicleLower.includes('large truck')) {
    vehicleSurcharge = 400;
  }
  
  const baseRate = pickupOffset + hubRate + dropoffOffset;
  const subtotal = baseRate + vehicleSurcharge;
  
  // Use destination province tax rate
  const destinationTax = provinceTaxRates[dropoffCityOffset.province];
  const taxRate = destinationTax.rate;
  const taxName = destinationTax.name;
  const tax = subtotal * taxRate;
  
  const processingFeeRate = 0.035;
  const processingFee = (subtotal + tax) * processingFeeRate;
  const total = subtotal + tax + processingFee;
  
  return {
    pickupHub: pickupCityOffset.hub,
    dropoffHub: dropoffCityOffset.hub,
    pickupProvince: pickupCityOffset.province,
    dropoffProvince: dropoffCityOffset.province,
    pickupOffset,
    dropoffOffset,
    hubToHubRate: hubRate,
    baseRate,
    vehicleSurcharge,
    subtotal,
    taxRate,
    taxName,
    tax,
    processingFee,
    total,
    pickupCity,
    dropoffCity,
  };
}
