import { db } from "./db";
import { dealerActivityEvents, dealerLoginSessions, dealers } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import { crmService } from "./crmService";

export type DealerEventType =
  | "dealer_account_created"
  | "dealer_status_changed"
  | "login_success"
  | "login_failed"
  | "logout"
  | "quote_requested"
  | "quote_viewed"
  | "quote_accepted"
  | "order_created"
  | "order_updated"
  | "order_booked"
  | "order_delivered"
  | "payment_initiated"
  | "payment_succeeded"
  | "payment_failed"
  | "payment_refunded"
  | "subscription_created"
  | "subscription_updated"
  | "subscription_canceled"
  | "profile_updated"
  | "marketprice_search"
  | "call_logged"
  | "email_logged"
  | "text_logged";

interface TrackEventParams {
  dealerId: string;
  dealerUserId?: string;
  eventType: DealerEventType;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}

async function updateLastActive(dealerId: string) {
  try {
    await db.execute(
      sql`UPDATE dealers SET last_active_at = NOW() WHERE id = ${dealerId}`
    );
  } catch (err) {
    console.error("[EventTracker] Failed to update last_active_at:", err);
  }
}

export const eventTracker = {
  async track(params: TrackEventParams): Promise<string> {
    const [event] = await db.insert(dealerActivityEvents).values({
      dealerId: params.dealerId,
      dealerUserId: params.dealerUserId || null,
      eventType: params.eventType,
      entityType: params.entityType || null,
      entityId: params.entityId || null,
      metadataJson: params.metadata || {},
      ipAddress: params.ipAddress || null,
      userAgent: params.userAgent || null,
      crmSyncStatus: "pending",
      crmSyncAttempts: 0,
    }).returning();

    await updateLastActive(params.dealerId);

    setImmediate(() => {
      crmService.createActivityEvent(params.dealerId, {
        eventType: params.eventType,
        dealerId: params.dealerId,
        metadataJson: params.metadata || {},
        createdAt: event.createdAt,
      }, event.id).catch(err => {
        console.error("[EventTracker] CRM sync error (will retry):", err);
      });
    });

    return event.id;
  },

  async trackLogin(params: {
    dealerId: string;
    dealerUserId?: string;
    ipAddress?: string;
    userAgent?: string;
    success: boolean;
    failureReason?: string;
  }): Promise<string> {
    const [session] = await db.insert(dealerLoginSessions).values({
      dealerId: params.dealerId,
      dealerUserId: params.dealerUserId || null,
      ipAddress: params.ipAddress || null,
      userAgent: params.userAgent || null,
      success: params.success,
      failureReason: params.failureReason || null,
    }).returning();

    await this.track({
      dealerId: params.dealerId,
      dealerUserId: params.dealerUserId,
      eventType: params.success ? "login_success" : "login_failed",
      entityType: "login_session",
      entityId: session.id,
      metadata: {
        success: params.success,
        failureReason: params.failureReason,
        ipAddress: params.ipAddress,
      },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    return session.id;
  },

  async trackLogout(params: {
    dealerId: string;
    dealerUserId?: string;
    sessionId?: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    if (params.sessionId) {
      await db.update(dealerLoginSessions)
        .set({ loggedOutAt: new Date() })
        .where(eq(dealerLoginSessions.id, params.sessionId));
    }

    await this.track({
      dealerId: params.dealerId,
      dealerUserId: params.dealerUserId,
      eventType: "logout",
      entityType: "login_session",
      entityId: params.sessionId,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  },

  async trackQuoteRequested(params: {
    dealerId: string;
    dealerUserId?: string;
    orderId: string;
    quoteAmount?: string;
    metadata?: Record<string, any>;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      dealerUserId: params.dealerUserId,
      eventType: "quote_requested",
      entityType: "order",
      entityId: params.orderId,
      metadata: { quoteAmount: params.quoteAmount, ...params.metadata },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  },

  async trackOrderCreated(params: {
    dealerId: string;
    dealerUserId?: string;
    orderId: string;
    metadata?: Record<string, any>;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      dealerUserId: params.dealerUserId,
      eventType: "order_created",
      entityType: "order",
      entityId: params.orderId,
      metadata: params.metadata,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  },

  async trackPaymentEvent(params: {
    dealerId: string;
    eventType: "payment_initiated" | "payment_succeeded" | "payment_failed" | "payment_refunded";
    orderId?: string;
    amount?: number;
    currency?: string;
    stripePaymentIntentId?: string;
    metadata?: Record<string, any>;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      eventType: params.eventType,
      entityType: "payment",
      entityId: params.orderId,
      metadata: {
        amount: params.amount,
        currency: params.currency,
        stripePaymentIntentId: params.stripePaymentIntentId,
        ...params.metadata,
      },
    });
  },

  async trackSubscriptionEvent(params: {
    dealerId: string;
    eventType: "subscription_created" | "subscription_updated" | "subscription_canceled";
    subscriptionId?: string;
    metadata?: Record<string, any>;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      eventType: params.eventType,
      entityType: "subscription",
      entityId: params.subscriptionId,
      metadata: params.metadata,
    });
  },

  async trackOrderDelivered(params: {
    dealerId: string;
    orderId: string;
    metadata?: Record<string, any>;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      eventType: "order_delivered",
      entityType: "order",
      entityId: params.orderId,
      metadata: params.metadata,
    });
  },

  async trackDealerStatusChanged(params: {
    dealerId: string;
    fromStatus: string;
    toStatus: string;
    changedBy?: string;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      eventType: "dealer_status_changed",
      entityType: "dealer",
      entityId: params.dealerId,
      metadata: { fromStatus: params.fromStatus, toStatus: params.toStatus, changedBy: params.changedBy },
    });
  },

  async trackMarketpriceSearch(params: {
    dealerId: string;
    searchParams?: Record<string, any>;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      eventType: "marketprice_search",
      entityType: "api_request",
      metadata: params.searchParams,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  },

  async trackCommunication(params: {
    dealerId: string;
    type: "call_logged" | "email_logged" | "text_logged";
    subject?: string;
    notes?: string;
    direction?: string;
    duration?: number;
    staffUserId?: string;
  }): Promise<void> {
    await this.track({
      dealerId: params.dealerId,
      eventType: params.type,
      entityType: "communication",
      metadata: {
        subject: params.subject,
        notes: params.notes,
        direction: params.direction,
        duration: params.duration,
        staffUserId: params.staffUserId,
      },
    });
  },
};
