export interface CrmFieldMap {
  localField: string;
  crmField: string;
  transform?: (value: any) => any;
}

export const dealerToContactMapping: CrmFieldMap[] = [
  { localField: "contactPerson", crmField: "firstname", transform: (v: string) => v?.split(" ")[0] || v },
  { localField: "contactPerson", crmField: "lastname", transform: (v: string) => v?.split(" ").slice(1).join(" ") || "" },
  { localField: "email", crmField: "email" },
  { localField: "phone", crmField: "phone" },
  { localField: "companyName", crmField: "company" },
  { localField: "city", crmField: "city" },
  { localField: "province", crmField: "state" },
  { localField: "postalCode", crmField: "zip" },
  { localField: "address", crmField: "address" },
  { localField: "website", crmField: "website" },
  { localField: "status", crmField: "lifecyclestage", transform: mapDealerStatusToLifecycle },
  { localField: "status", crmField: "hs_lead_status", transform: mapDealerStatusToLeadStatus },
  { localField: "id", crmField: "nat_dealer_id" },
  { localField: "status", crmField: "nat_dealer_status" },
  { localField: "shippingVolume", crmField: "nat_shipping_volume" },
  { localField: "avgUnitsPerMonth", crmField: "nat_avg_units" },
  { localField: "vehicleTypes", crmField: "nat_vehicle_types", transform: (v: any) => Array.isArray(v) ? v.join(", ") : v },
  { localField: "lanes", crmField: "nat_lanes" },
];

export const dealerToCompanyMapping: CrmFieldMap[] = [
  { localField: "companyName", crmField: "name" },
  { localField: "phone", crmField: "phone" },
  { localField: "website", crmField: "domain", transform: extractDomain },
  { localField: "website", crmField: "website" },
  { localField: "city", crmField: "city" },
  { localField: "province", crmField: "state" },
  { localField: "postalCode", crmField: "zip" },
  { localField: "address", crmField: "address" },
  { localField: "businessType", crmField: "industry" },
  { localField: "status", crmField: "lifecyclestage", transform: mapDealerStatusToLifecycle },
  { localField: "id", crmField: "nat_dealer_id" },
  { localField: "dealerLicence", crmField: "nat_dealer_licence" },
  { localField: "businessType", crmField: "nat_business_type" },
  { localField: "shippingVolume", crmField: "nat_shipping_volume" },
  { localField: "avgUnitsPerMonth", crmField: "nat_avg_units" },
];

export const activityEventMapping: CrmFieldMap[] = [
  { localField: "eventType", crmField: "activity_type" },
  { localField: "dealerId", crmField: "contact_id" },
  { localField: "metadataJson", crmField: "details" },
  { localField: "createdAt", crmField: "occurred_at", transform: (v: any) => v instanceof Date ? v.toISOString() : v },
];

export const paymentMapping: CrmFieldMap[] = [
  { localField: "amount", crmField: "amount" },
  { localField: "currency", crmField: "currency" },
  { localField: "status", crmField: "payment_status" },
  { localField: "paymentType", crmField: "payment_type" },
  { localField: "stripePaymentIntentId", crmField: "stripe_payment_intent_id" },
  { localField: "orderNumber", crmField: "order_number" },
];

export function applyFieldMapping(data: Record<string, any>, mapping: CrmFieldMap[]): Record<string, any> {
  const result: Record<string, any> = {};
  for (const map of mapping) {
    const value = data[map.localField];
    if (value !== undefined && value !== null) {
      result[map.crmField] = map.transform ? map.transform(value) : value;
    }
  }
  return result;
}

function mapDealerStatusToLifecycle(status: string): string {
  const map: Record<string, string> = {
    scraped: "subscriber",
    prospect: "lead",
    lead: "marketingqualifiedlead",
    onboarded: "salesqualifiedlead",
    active: "customer",
    disqualified: "other",
  };
  return map[status] || "lead";
}

function mapDealerStatusToLeadStatus(status: string): string {
  const map: Record<string, string> = {
    scraped: "NEW",
    prospect: "OPEN",
    lead: "IN_PROGRESS",
    onboarded: "OPEN_DEAL",
    active: "CONNECTED",
    disqualified: "UNQUALIFIED",
  };
  return map[status] || "OPEN";
}

function extractDomain(url: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
