const DIALPAD_API = "https://dialpad.com/api/v2";

function getApiKey(): string {
  const key = process.env.DIALPAD_API_KEY;
  if (!key) throw new Error("DIALPAD_API_KEY not configured");
  return key;
}

async function dialpadFetch(path: string, options: RequestInit = {}): Promise<any> {
  const key = getApiKey();
  const url = `${DIALPAD_API}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Dialpad API error ${res.status}: ${text}`);
    throw new Error(`Dialpad API error: ${res.status}`);
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) return res.json();
  return {};
}

let cachedUsers: { id: string; displayName: string; emails: string[]; phoneNumbers: string[] }[] | null = null;
let usersLastFetched = 0;

export async function getDialpadUsers() {
  if (cachedUsers && Date.now() - usersLastFetched < 300_000) return cachedUsers;
  try {
    const data = await dialpadFetch("/users");
    cachedUsers = (data.items || []).map((u: any) => ({
      id: String(u.id),
      displayName: u.display_name || `${u.first_name || ""} ${u.last_name || ""}`.trim(),
      emails: u.emails || [],
      phoneNumbers: u.phone_numbers || [],
    }));
    usersLastFetched = Date.now();
    return cachedUsers;
  } catch (err) {
    console.error("Failed to fetch Dialpad users:", err);
    return cachedUsers || [];
  }
}

export function findDialpadUserName(userId: string | number, users: any[]): string {
  const u = users.find(u => u.id === String(userId));
  return u?.displayName || "Unknown";
}

export async function fetchHistoricalCalls(userId: number, userName: string, daysAgo: number = 90): Promise<any[]> {
  const requestBody = {
    stat_type: "calls",
    days_ago_start: daysAgo,
    target_id: userId,
    target_type: "user",
    timezone: "America/Toronto",
    export_type: "records",
  };

  const initRes = await dialpadFetch("/stats", {
    method: "POST",
    body: JSON.stringify(requestBody),
  });

  const requestId = initRes.request_id;
  if (!requestId) throw new Error("No request_id returned from stats API");

  let attempts = 0;
  let downloadUrl: string | null = null;

  while (attempts < 30) {
    await new Promise(r => setTimeout(r, 3000));
    attempts++;
    const status = await dialpadFetch(`/stats/${requestId}`);
    if (status.status === "complete" && status.download_url) {
      downloadUrl = status.download_url;
      break;
    }
    if (status.status === "failed") throw new Error("Stats export failed");
  }

  if (!downloadUrl) throw new Error("Stats export timed out");

  const key = getApiKey();
  const csvRes = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${key}` },
    redirect: "follow",
  });
  const csvText = await csvRes.text();
  const lines = csvText.trim().split("\n");
  if (lines.length <= 1) return [];

  const headers = lines[0].split(",");
  const records: any[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const row: any = {};
    headers.forEach((h, idx) => { row[h.trim()] = values[idx] || ""; });

    const direction = row.direction === "inbound" ? "incoming" : "outgoing";
    const dateStarted = row.date_started ? new Date(row.date_started + " EST").getTime() : null;
    const dateConnected = row.date_connected ? new Date(row.date_connected + " EST").getTime() : null;
    const dateEnded = row.date_ended ? new Date(row.date_ended + " EST").getTime() : null;
    const talkDuration = row.talk_duration ? parseFloat(row.talk_duration) * 60 : 0;

    records.push({
      dialpadCallId: row.call_id ? Number(row.call_id) : null,
      direction,
      externalNumber: row.external_number || "",
      internalNumber: row.internal_number || "",
      dialpadUserId: String(userId),
      dialpadUserName: userName,
      callState: row.category || "hangup",
      dateStarted,
      dateConnected,
      dateEnded,
      duration: Math.round(talkDuration),
      recordingUrl: null,
      rawPayload: row,
    });
  }

  return records;
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

// Send outbound SMS through Dialpad. Requires DIALPAD_API_KEY to be set
// and a Dialpad user with SMS permission. Falls back to throwing on missing key.
export async function sendDialpadSms(toNumber: string, text: string, fromUserId?: string): Promise<{ id?: string }> {
  let userId = fromUserId || process.env.DIALPAD_SMS_USER_ID;
  if (!userId) {
    // Pick the first available Dialpad user
    const data = await dialpadFetch("/users");
    const items = data?.items || (Array.isArray(data) ? data : []);
    if (items.length) userId = String(items[0].id);
  }
  if (!userId) throw new Error("No Dialpad user available to send SMS");
  const result = await dialpadFetch("/sms", {
    method: "POST",
    body: JSON.stringify({
      user_id: Number(userId),
      to_numbers: [toNumber],
      text,
    }),
  });
  return { id: result?.id ? String(result.id) : undefined };
}

export async function setupDialpadWebhook(webhookUrl: string): Promise<{ webhookId: string; subscriptionId?: string; smsSubscriptionId?: string }> {
  const existingWebhooks = await dialpadFetch("/webhooks");
  const items = existingWebhooks?.items || (Array.isArray(existingWebhooks) ? existingWebhooks : []);
  const existing = items.find?.((w: any) => w.hook_url === webhookUrl);

  let webhookId: string;

  if (existing) {
    webhookId = String(existing.id);
    console.log(`Dialpad webhook already exists: ${webhookId}`);
  } else {
    const created = await dialpadFetch("/webhooks", {
      method: "POST",
      body: JSON.stringify({ hook_url: webhookUrl }),
    });
    webhookId = String(created.id);
    console.log(`Dialpad webhook created: ${webhookId}`);
  }

  try {
    const sub = await dialpadFetch("/subscriptions/call-event", {
      method: "POST",
      body: JSON.stringify({
        webhook_id: parseInt(webhookId),
        call_states: ["hangup"],
        target_type: "company",
      }),
    });
    console.log(`Dialpad call event subscription created: ${sub.id || "ok"}`);
    let smsSubscriptionId: string | undefined;
    try {
      const smsSub = await dialpadFetch("/subscriptions/sms", {
        method: "POST",
        body: JSON.stringify({
          webhook_id: parseInt(webhookId),
          target_type: "company",
        }),
      });
      console.log(`Dialpad SMS subscription created: ${smsSub.id || "ok"}`);
      smsSubscriptionId = smsSub.id ? String(smsSub.id) : undefined;
    } catch (err: any) {
      if (err.message?.includes("409") || err.message?.includes("already")) {
        console.log("Dialpad SMS subscription may already exist, continuing...");
      } else {
        console.error("Dialpad SMS subscription error:", err);
      }
    }
    return { webhookId, subscriptionId: sub.id ? String(sub.id) : undefined, smsSubscriptionId };
  } catch (err: any) {
    if (err.message?.includes("409") || err.message?.includes("already")) {
      console.log("Dialpad subscription may already exist, continuing...");
    } else {
      console.error("Dialpad subscription error:", err);
    }
    return { webhookId };
  }
}
