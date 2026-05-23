import { db } from "./db";
import { crmSyncLogs, dealerActivityEvents } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import {
  applyFieldMapping,
  dealerToContactMapping,
  dealerToCompanyMapping,
  activityEventMapping,
  paymentMapping,
} from "./crmFieldMapping";

export interface CrmProvider {
  name: string;
  upsertContact(data: Record<string, any>): Promise<{ id: string }>;
  upsertCompany(data: Record<string, any>): Promise<{ id: string }>;
  createActivity(data: Record<string, any>): Promise<{ id: string }>;
  updateDealMetrics(contactId: string, metrics: Record<string, any>): Promise<void>;
  recordPayment(contactId: string, data: Record<string, any>): Promise<{ id: string }>;
  recordSubscriptionStatus(contactId: string, data: Record<string, any>): Promise<void>;
}

class GenericCrmProvider implements CrmProvider {
  name = "generic";
  private baseUrl: string;
  private apiKey: string;

  constructor() {
    this.baseUrl = process.env.CRM_BASE_URL || "";
    this.apiKey = process.env.CRM_API_KEY || "";
  }

  private isConfigured(): boolean {
    return !!(this.baseUrl && this.apiKey);
  }

  private async makeRequest(endpoint: string, method: string, body?: any): Promise<any> {
    if (!this.isConfigured()) {
      return { id: `local-${Date.now()}`, status: "crm_not_configured" };
    }

    const url = `${this.baseUrl}${endpoint}`;
    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`CRM API error ${response.status}: ${errorBody}`);
    }

    return response.json();
  }

  async upsertContact(data: Record<string, any>): Promise<{ id: string }> {
    return this.makeRequest("/contacts", "POST", data);
  }

  async upsertCompany(data: Record<string, any>): Promise<{ id: string }> {
    return this.makeRequest("/companies", "POST", data);
  }

  async createActivity(data: Record<string, any>): Promise<{ id: string }> {
    return this.makeRequest("/activities", "POST", data);
  }

  async updateDealMetrics(contactId: string, metrics: Record<string, any>): Promise<void> {
    await this.makeRequest(`/contacts/${contactId}/metrics`, "PATCH", metrics);
  }

  async recordPayment(contactId: string, data: Record<string, any>): Promise<{ id: string }> {
    return this.makeRequest(`/contacts/${contactId}/payments`, "POST", data);
  }

  async recordSubscriptionStatus(contactId: string, data: Record<string, any>): Promise<void> {
    await this.makeRequest(`/contacts/${contactId}/subscriptions`, "PATCH", data);
  }
}

let provider: CrmProvider = new GenericCrmProvider();

export function setCrmProvider(p: CrmProvider) {
  provider = p;
}

export function getCrmProvider(): CrmProvider {
  return provider;
}

async function logSync(
  dealerId: string | null,
  eventId: string | null,
  syncType: string,
  request: any,
  response: any,
  status: "success" | "failed",
  errorMessage?: string
) {
  try {
    await db.insert(crmSyncLogs).values({
      dealerId,
      dealerActivityEventId: eventId,
      syncType,
      requestPayload: request,
      responsePayload: response,
      status,
      errorMessage: errorMessage || null,
    });
  } catch (err) {
    console.error("[CRM Sync] Failed to write sync log:", err);
  }
}

async function markEventSynced(eventId: string) {
  await db.update(dealerActivityEvents)
    .set({
      crmSyncStatus: "synced",
      crmSyncedAt: new Date(),
    })
    .where(eq(dealerActivityEvents.id, eventId));
}

async function markEventFailed(eventId: string) {
  await db.update(dealerActivityEvents)
    .set({
      crmSyncStatus: "failed",
      crmSyncAttempts: sql`${dealerActivityEvents.crmSyncAttempts} + 1`,
    })
    .where(eq(dealerActivityEvents.id, eventId));
}

export const crmService = {
  async upsertDealerAccount(dealer: Record<string, any>, eventId?: string): Promise<void> {
    const companyPayload = applyFieldMapping(dealer, dealerToCompanyMapping);
    try {
      const result = await provider.upsertCompany(companyPayload);
      await logSync(dealer.id, eventId || null, "upsert_company", companyPayload, result, "success");
      if (eventId) await markEventSynced(eventId);
    } catch (err: any) {
      await logSync(dealer.id, eventId || null, "upsert_company", companyPayload, null, "failed", err.message);
      if (eventId) await markEventFailed(eventId);
    }
  },

  async syncDealerKdmContacts(dealer: Record<string, any>, eventId?: string): Promise<void> {
    const kdmContacts: any[] = dealer.kdmContacts || [];
    const fallback = dealer.kdmName ? [{ name: dealer.kdmName, title: dealer.kdmTitle, email: dealer.kdmEmail, phone: dealer.kdmPhone }] : [];
    const contacts = kdmContacts.length > 0 ? kdmContacts : fallback;

    if (contacts.length === 0) {
      console.log("[CRM] No KDM contacts to sync for dealer", dealer.id);
      return;
    }

    let companyId: string | null = null;
    try {
      const companyPayload = applyFieldMapping(dealer, dealerToCompanyMapping);
      const companyResult = await provider.upsertCompany(companyPayload);
      companyId = companyResult.id;
      await logSync(dealer.id, eventId || null, "upsert_company_for_kdm", companyPayload, companyResult, "success");
    } catch (err: any) {
      console.error("[CRM] Failed to upsert company for KDM sync:", err.message);
    }

    for (let i = 0; i < contacts.length; i++) {
      const kdm = contacts[i];
      if (!kdm.email && !kdm.name) continue;

      const nameParts = (kdm.name || "").split(" ");
      const contactPayload: Record<string, any> = {
        firstname: nameParts[0] || "",
        lastname: nameParts.slice(1).join(" ") || "",
        email: kdm.email || undefined,
        phone: kdm.phone || dealer.phone || "",
        company: dealer.companyName,
        jobtitle: kdm.title || "",
        city: dealer.city || "",
        state: dealer.province || "",
        zip: dealer.postalCode || "",
        address: dealer.address || "",
        website: dealer.website || "",
        lifecyclestage: "marketingqualifiedlead",
        hs_lead_status: "OPEN",
        nat_dealer_id: dealer.id,
        nat_dealer_status: dealer.status,
      };

      try {
        if (!contactPayload.email) {
          console.log(`[CRM] Skipping KDM contact ${i + 1} - no email`);
          continue;
        }
        const result = await provider.upsertContact(contactPayload);
        await logSync(dealer.id, eventId || null, `upsert_kdm_contact_${i + 1}`, contactPayload, result, "success");

        if (companyId && result.id) {
          try {
            const { associateContactToCompany } = await import("./hubspotProvider");
            await associateContactToCompany(result.id, companyId);
            console.log(`[CRM] Associated KDM contact ${kdm.name} with company ${dealer.companyName}`);
          } catch (assocErr: any) {
            console.error(`[CRM] Association failed for KDM ${i + 1}:`, assocErr.message);
          }
        }
      } catch (err: any) {
        await logSync(dealer.id, eventId || null, `upsert_kdm_contact_${i + 1}`, contactPayload, null, "failed", err.message);
        console.error(`[CRM] Failed to sync KDM contact ${i + 1}:`, err.message);
      }
    }

    if (eventId) await markEventSynced(eventId);
  },

  async upsertDealerContact(dealer: Record<string, any>, eventId?: string): Promise<void> {
    const contactPayload = applyFieldMapping(dealer, dealerToContactMapping);
    try {
      const result = await provider.upsertContact(contactPayload);
      await logSync(dealer.id, eventId || null, "upsert_contact", contactPayload, result, "success");
      if (eventId) await markEventSynced(eventId);
    } catch (err: any) {
      await logSync(dealer.id, eventId || null, "upsert_contact", contactPayload, null, "failed", err.message);
      if (eventId) await markEventFailed(eventId);
    }
  },

  async createActivityEvent(dealerId: string, eventData: Record<string, any>, eventId?: string): Promise<void> {
    const payload = applyFieldMapping(eventData, activityEventMapping);
    try {
      const result = await provider.createActivity(payload);
      await logSync(dealerId, eventId || null, "create_activity", payload, result, "success");
      if (eventId) await markEventSynced(eventId);
    } catch (err: any) {
      await logSync(dealerId, eventId || null, "create_activity", payload, null, "failed", err.message);
      if (eventId) await markEventFailed(eventId);
    }
  },

  async updateDealerMetrics(dealerId: string, crmContactId: string, metrics: Record<string, any>, eventId?: string): Promise<void> {
    try {
      await provider.updateDealMetrics(crmContactId, metrics);
      await logSync(dealerId, eventId || null, "update_metrics", metrics, { success: true }, "success");
      if (eventId) await markEventSynced(eventId);
    } catch (err: any) {
      await logSync(dealerId, eventId || null, "update_metrics", metrics, null, "failed", err.message);
      if (eventId) await markEventFailed(eventId);
    }
  },

  async recordPayment(dealerId: string, crmContactId: string, paymentData: Record<string, any>, eventId?: string): Promise<void> {
    const payload = applyFieldMapping(paymentData, paymentMapping);
    try {
      const result = await provider.recordPayment(crmContactId, payload);
      await logSync(dealerId, eventId || null, "record_payment", payload, result, "success");
      if (eventId) await markEventSynced(eventId);
    } catch (err: any) {
      await logSync(dealerId, eventId || null, "record_payment", payload, null, "failed", err.message);
      if (eventId) await markEventFailed(eventId);
    }
  },

  async recordSubscriptionStatus(dealerId: string, crmContactId: string, subData: Record<string, any>, eventId?: string): Promise<void> {
    try {
      await provider.recordSubscriptionStatus(crmContactId, subData);
      await logSync(dealerId, eventId || null, "record_subscription", subData, { success: true }, "success");
      if (eventId) await markEventSynced(eventId);
    } catch (err: any) {
      await logSync(dealerId, eventId || null, "record_subscription", subData, null, "failed", err.message);
      if (eventId) await markEventFailed(eventId);
    }
  },
};
