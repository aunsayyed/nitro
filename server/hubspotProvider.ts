import type { CrmProvider } from "./crmService";

const HUBSPOT_API = "https://api.hubapi.com";

function getApiKey(): string {
  return process.env.HUBSPOT_API_KEY || "";
}

function isConfigured(): boolean {
  return !!getApiKey();
}

async function hubspotRequest(endpoint: string, method: string, body?: any): Promise<any> {
  if (!isConfigured()) {
    return { id: `local-${Date.now()}`, status: "hubspot_not_configured" };
  }

  const url = `${HUBSPOT_API}${endpoint}`;
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${getApiKey()}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (response.status === 409) {
    const conflict = await response.json();
    if (conflict?.message?.includes("already exists")) {
      const existingId = conflict?.message?.match(/ID:\s*(\d+)/)?.[1];
      if (existingId) return { id: existingId, status: "already_exists" };
    }
    return conflict;
  }

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`HubSpot API error ${response.status}: ${errorBody}`);
  }

  return response.json();
}

async function searchContact(email: string): Promise<string | null> {
  if (!isConfigured() || !email) return null;
  try {
    const result = await hubspotRequest("/crm/v3/objects/contacts/search", "POST", {
      filterGroups: [{
        filters: [{ propertyName: "email", operator: "EQ", value: email }]
      }],
      properties: ["email", "firstname", "lastname"],
      limit: 1,
    });
    return result?.results?.[0]?.id || null;
  } catch {
    return null;
  }
}

async function searchCompany(name: string): Promise<string | null> {
  if (!isConfigured() || !name) return null;
  try {
    const result = await hubspotRequest("/crm/v3/objects/companies/search", "POST", {
      filterGroups: [{
        filters: [{ propertyName: "name", operator: "EQ", value: name }]
      }],
      properties: ["name"],
      limit: 1,
    });
    return result?.results?.[0]?.id || null;
  } catch {
    return null;
  }
}

export async function associateContactToCompany(contactId: string, companyId: string): Promise<void> {
  if (!isConfigured()) return;
  try {
    await hubspotRequest(
      `/crm/v3/objects/contacts/${contactId}/associations/companies/${companyId}/contact_to_company`,
      "PUT"
    );
  } catch (err: any) {
    console.error("[HubSpot] Association error:", err.message);
  }
}

export class HubSpotProvider implements CrmProvider {
  name = "hubspot";

  async upsertContact(data: Record<string, any>): Promise<{ id: string }> {
    const email = data.email;
    if (!email) throw new Error("Email required for HubSpot contact");

    const existingId = await searchContact(email);

    const properties: Record<string, any> = {};
    if (data.firstname) properties.firstname = data.firstname;
    if (data.lastname) properties.lastname = data.lastname;
    if (data.email) properties.email = data.email;
    if (data.phone) properties.phone = data.phone;
    if (data.company) properties.company = data.company;
    if (data.city) properties.city = data.city;
    if (data.state) properties.state = data.state;
    if (data.zip) properties.zip = data.zip;
    if (data.address) properties.address = data.address;
    if (data.website) properties.website = data.website;
    if (data.lifecyclestage) properties.lifecyclestage = data.lifecyclestage;
    if (data.hs_lead_status) properties.hs_lead_status = data.hs_lead_status;
    if (data.jobtitle) properties.jobtitle = data.jobtitle;
    if (data.nat_dealer_id) properties.nat_dealer_id = data.nat_dealer_id;
    if (data.nat_dealer_status) properties.nat_dealer_status = data.nat_dealer_status;
    if (data.nat_shipping_volume) properties.nat_shipping_volume = data.nat_shipping_volume;
    if (data.nat_avg_units) properties.nat_avg_units = data.nat_avg_units;
    if (data.nat_vehicle_types) properties.nat_vehicle_types = data.nat_vehicle_types;
    if (data.nat_lanes) properties.nat_lanes = data.nat_lanes;

    if (existingId) {
      const result = await hubspotRequest(`/crm/v3/objects/contacts/${existingId}`, "PATCH", { properties });
      return { id: existingId };
    } else {
      const result = await hubspotRequest("/crm/v3/objects/contacts", "POST", { properties });
      return { id: result.id };
    }
  }

  async upsertCompany(data: Record<string, any>): Promise<{ id: string }> {
    const name = data.name;
    if (!name) throw new Error("Company name required for HubSpot");

    const existingId = await searchCompany(name);

    const properties: Record<string, any> = {};
    if (data.name) properties.name = data.name;
    if (data.phone) properties.phone = data.phone;
    if (data.domain) properties.domain = data.domain;
    if (data.city) properties.city = data.city;
    if (data.state) properties.state = data.state;
    if (data.zip) properties.zip = data.zip;
    if (data.address) properties.address = data.address;
    if (data.website) properties.website = data.website;
    if (data.industry) properties.industry = data.industry;
    if (data.lifecyclestage) properties.lifecyclestage = data.lifecyclestage;
    if (data.nat_dealer_id) properties.nat_dealer_id = data.nat_dealer_id;
    if (data.nat_dealer_licence) properties.nat_dealer_licence = data.nat_dealer_licence;
    if (data.nat_business_type) properties.nat_business_type = data.nat_business_type;
    if (data.nat_shipping_volume) properties.nat_shipping_volume = data.nat_shipping_volume;
    if (data.nat_avg_units) properties.nat_avg_units = data.nat_avg_units;

    if (existingId) {
      await hubspotRequest(`/crm/v3/objects/companies/${existingId}`, "PATCH", { properties });
      return { id: existingId };
    } else {
      const result = await hubspotRequest("/crm/v3/objects/companies", "POST", { properties });
      return { id: result.id };
    }
  }

  async createActivity(data: Record<string, any>): Promise<{ id: string }> {
    const eventType = data.activity_type || data.eventType || "note";

    if (["login_success", "login_failed", "quote_requested", "quote_viewed",
         "order_created", "order_booked", "order_delivered", "dealer_status_changed",
         "marketprice_search", "profile_updated"].includes(eventType)) {
      return this.createNote(data, eventType);
    }

    if (["call_logged", "call"].includes(eventType)) {
      return this.createEngagement(data, "CALL");
    }

    if (["email_logged", "email_sent", "email"].includes(eventType)) {
      return this.createEngagement(data, "EMAIL");
    }

    return this.createNote(data, eventType);
  }

  private async createNote(data: Record<string, any>, eventType: string): Promise<{ id: string }> {
    const details = typeof data.details === "object" ? JSON.stringify(data.details) : (data.details || "");
    const timestamp = data.occurred_at || new Date().toISOString();

    const noteBody = `[NAT ${eventType.toUpperCase()}] ${details}`;

    const payload: any = {
      properties: {
        hs_timestamp: timestamp,
        hs_note_body: noteBody,
      },
    };

    if (data.contact_id) {
      payload.associations = [{
        to: { id: data.contact_id },
        types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }]
      }];
    }

    const result = await hubspotRequest("/crm/v3/objects/notes", "POST", payload);
    return { id: result.id };
  }

  private async createEngagement(data: Record<string, any>, type: "CALL" | "EMAIL"): Promise<{ id: string }> {
    const timestamp = data.occurred_at || new Date().toISOString();
    const details = typeof data.details === "object" ? JSON.stringify(data.details) : (data.details || "");

    if (type === "CALL") {
      const payload: any = {
        properties: {
          hs_timestamp: timestamp,
          hs_call_body: details,
          hs_call_direction: data.call_direction || "OUTBOUND",
          hs_call_status: "COMPLETED",
          hs_call_duration: data.call_duration || null,
        },
      };
      if (data.contact_id) {
        payload.associations = [{
          to: { id: data.contact_id },
          types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 194 }]
        }];
      }
      const result = await hubspotRequest("/crm/v3/objects/calls", "POST", payload);
      return { id: result.id };
    } else {
      const payload: any = {
        properties: {
          hs_timestamp: timestamp,
          hs_email_text: details,
          hs_email_subject: data.subject || `NAT Communication - ${new Date(timestamp).toLocaleDateString("en-CA")}`,
          hs_email_direction: "SENT_BY_AGENT",
          hs_email_status: "SENT",
        },
      };
      if (data.contact_id) {
        payload.associations = [{
          to: { id: data.contact_id },
          types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 198 }]
        }];
      }
      const result = await hubspotRequest("/crm/v3/objects/emails", "POST", payload);
      return { id: result.id };
    }
  }

  async updateDealMetrics(contactId: string, metrics: Record<string, any>): Promise<void> {
    const properties: Record<string, any> = {};
    if (metrics.total_orders !== undefined) properties.nat_total_orders = String(metrics.total_orders);
    if (metrics.total_revenue !== undefined) properties.nat_total_revenue = String(metrics.total_revenue);
    if (metrics.total_delivered !== undefined) properties.nat_total_delivered = String(metrics.total_delivered);
    if (metrics.total_quotes !== undefined) properties.nat_total_quotes = String(metrics.total_quotes);
    if (metrics.last_order_date) properties.nat_last_order_date = metrics.last_order_date;
    if (metrics.avg_order_value !== undefined) properties.nat_avg_order_value = String(metrics.avg_order_value);

    await hubspotRequest(`/crm/v3/objects/contacts/${contactId}`, "PATCH", { properties });
  }

  async recordPayment(contactId: string, data: Record<string, any>): Promise<{ id: string }> {
    const noteBody = [
      `[NAT PAYMENT ${(data.payment_status || "completed").toUpperCase()}]`,
      `Amount: $${data.amount || 0} ${data.currency || "CAD"}`,
      data.payment_type ? `Type: ${data.payment_type}` : "",
      data.stripe_payment_intent_id ? `Stripe: ${data.stripe_payment_intent_id}` : "",
      data.order_number ? `Order: #${data.order_number}` : "",
    ].filter(Boolean).join("\n");

    const payload: any = {
      properties: {
        hs_timestamp: new Date().toISOString(),
        hs_note_body: noteBody,
      },
      associations: [{
        to: { id: contactId },
        types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }]
      }],
    };

    const result = await hubspotRequest("/crm/v3/objects/notes", "POST", payload);
    return { id: result.id };
  }

  async recordSubscriptionStatus(contactId: string, data: Record<string, any>): Promise<void> {
    const properties: Record<string, any> = {};
    if (data.subscription_status) properties.nat_subscription_status = data.subscription_status;
    if (data.plan) properties.nat_plan = data.plan;

    await hubspotRequest(`/crm/v3/objects/contacts/${contactId}`, "PATCH", { properties });
  }

  async createDeal(data: {
    dealName: string;
    pipeline?: string;
    stage?: string;
    amount?: number;
    contactId?: string;
    companyId?: string;
    properties?: Record<string, any>;
  }): Promise<{ id: string }> {
    const properties: Record<string, any> = {
      dealname: data.dealName,
      pipeline: data.pipeline || "default",
      dealstage: data.stage || "qualifiedtobuy",
      ...(data.amount ? { amount: String(data.amount) } : {}),
      ...(data.properties || {}),
    };

    const associations: any[] = [];
    if (data.contactId) {
      associations.push({
        to: { id: data.contactId },
        types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 3 }]
      });
    }
    if (data.companyId) {
      associations.push({
        to: { id: data.companyId },
        types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 5 }]
      });
    }

    const result = await hubspotRequest("/crm/v3/objects/deals", "POST", {
      properties,
      ...(associations.length > 0 ? { associations } : {}),
    });
    return { id: result.id };
  }

  async updateDealStage(dealId: string, stage: string): Promise<void> {
    await hubspotRequest(`/crm/v3/objects/deals/${dealId}`, "PATCH", {
      properties: { dealstage: stage },
    });
  }
}

export function createHubSpotProvider(): HubSpotProvider {
  return new HubSpotProvider();
}
