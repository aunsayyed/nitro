import { db } from "./db";
import { dealerActivityEvents } from "@shared/schema";
import { eq, and, lt, sql } from "drizzle-orm";
import { crmService } from "./crmService";

const MAX_RETRY_ATTEMPTS = 5;
const RETRY_INTERVAL_MS = 5 * 60 * 1000;

let retryTimer: ReturnType<typeof setInterval> | null = null;

async function retryFailedSyncs(): Promise<{ processed: number; succeeded: number; failed: number }> {
  const failedEvents = await db.select()
    .from(dealerActivityEvents)
    .where(
      and(
        eq(dealerActivityEvents.crmSyncStatus, "failed"),
        lt(dealerActivityEvents.crmSyncAttempts, MAX_RETRY_ATTEMPTS)
      )
    )
    .limit(50);

  let succeeded = 0;
  let failed = 0;

  for (const event of failedEvents) {
    try {
      await crmService.createActivityEvent(
        event.dealerId,
        {
          eventType: event.eventType,
          dealerId: event.dealerId,
          metadataJson: event.metadataJson || {},
          createdAt: event.createdAt,
        },
        event.id
      );

      const updated = await db.select()
        .from(dealerActivityEvents)
        .where(eq(dealerActivityEvents.id, event.id));

      if (updated[0]?.crmSyncStatus === "synced") {
        succeeded++;
      } else {
        failed++;
      }
    } catch (err) {
      console.error(`[CRM Retry] Failed to retry event ${event.id}:`, err);
      failed++;
    }
  }

  return { processed: failedEvents.length, succeeded, failed };
}

async function retrySpecificEvent(eventId: string): Promise<boolean> {
  const [event] = await db.select()
    .from(dealerActivityEvents)
    .where(eq(dealerActivityEvents.id, eventId));

  if (!event) return false;

  await db.update(dealerActivityEvents)
    .set({ crmSyncStatus: "pending" })
    .where(eq(dealerActivityEvents.id, eventId));

  await crmService.createActivityEvent(
    event.dealerId,
    {
      eventType: event.eventType,
      dealerId: event.dealerId,
      metadataJson: event.metadataJson || {},
      createdAt: event.createdAt,
    },
    event.id
  );

  const [updated] = await db.select()
    .from(dealerActivityEvents)
    .where(eq(dealerActivityEvents.id, eventId));

  return updated?.crmSyncStatus === "synced";
}

function startRetryLoop() {
  if (retryTimer) return;

  retryTimer = setInterval(async () => {
    try {
      const result = await retryFailedSyncs();
      if (result.processed > 0) {
        console.log(`[CRM Retry] Processed ${result.processed} events: ${result.succeeded} succeeded, ${result.failed} failed`);
      }
    } catch (err) {
      console.error("[CRM Retry] Retry loop error:", err);
    }
  }, RETRY_INTERVAL_MS);

  console.log("[CRM Retry] Retry loop started (every 5 minutes)");
}

function stopRetryLoop() {
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
}

export const crmRetry = {
  startRetryLoop,
  stopRetryLoop,
  retryFailedSyncs,
  retrySpecificEvent,
};
