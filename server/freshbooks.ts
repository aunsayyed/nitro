import { Pool } from "pg";
import crypto from "crypto";

const FB_AUTH_URL = "https://auth.freshbooks.com/oauth/authorize";
const FB_TOKEN_URL = "https://api.freshbooks.com/auth/oauth/token";
const FB_API_BASE = "https://api.freshbooks.com";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function getSetting(key: string): Promise<string | null> {
  const r = await pool.query("SELECT value FROM app_settings WHERE key = $1", [key]);
  return r.rows[0]?.value || null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await pool.query(
    "INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()",
    [key, value]
  );
}

export function generateOAuthState(): string {
  const state = crypto.randomBytes(32).toString("hex");
  return state;
}

export function getAuthorizationUrl(redirectUri: string, state: string): string {
  const clientId = process.env.FRESHBOOKS_CLIENT_ID;
  if (!clientId) throw new Error("FRESHBOOKS_CLIENT_ID not configured");
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    state,
  });
  return `${FB_AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string, redirectUri: string): Promise<any> {
  const clientId = process.env.FRESHBOOKS_CLIENT_ID;
  const clientSecret = process.env.FRESHBOOKS_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("FreshBooks credentials not configured");

  const res = await fetch(FB_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("FreshBooks token exchange failed:", text);
    throw new Error(`Token exchange failed: ${res.status}`);
  }

  const data = await res.json();
  await setSetting("freshbooks_access_token", data.access_token);
  await setSetting("freshbooks_refresh_token", data.refresh_token);
  await setSetting("freshbooks_token_expires", String(Date.now() + (data.expires_in || 900) * 1000));
  return data;
}

async function refreshAccessToken(): Promise<string> {
  const clientId = process.env.FRESHBOOKS_CLIENT_ID;
  const clientSecret = process.env.FRESHBOOKS_CLIENT_SECRET;
  const refreshToken = await getSetting("freshbooks_refresh_token");
  if (!clientId || !clientSecret || !refreshToken) throw new Error("FreshBooks not connected");

  const res = await fetch(FB_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("FreshBooks token refresh failed:", text);
    throw new Error("Token refresh failed — please re-connect FreshBooks");
  }

  const data = await res.json();
  await setSetting("freshbooks_access_token", data.access_token);
  await setSetting("freshbooks_refresh_token", data.refresh_token);
  await setSetting("freshbooks_token_expires", String(Date.now() + (data.expires_in || 900) * 1000));
  return data.access_token;
}

async function getAccessToken(): Promise<string> {
  const token = await getSetting("freshbooks_access_token");
  const expires = await getSetting("freshbooks_token_expires");
  if (!token) throw new Error("FreshBooks not connected");
  if (expires && Date.now() > parseInt(expires) - 60000) {
    return refreshAccessToken();
  }
  return token;
}

async function fbFetch(path: string, options: RequestInit = {}): Promise<any> {
  const token = await getAccessToken();
  const url = path.startsWith("http") ? path : `${FB_API_BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`FreshBooks API error ${res.status}:`, text);
    throw new Error(`FreshBooks API error: ${res.status}`);
  }
  return res.json();
}

export async function isConnected(): Promise<boolean> {
  const token = await getSetting("freshbooks_access_token");
  return !!token;
}

export async function disconnect(): Promise<void> {
  await pool.query("DELETE FROM app_settings WHERE key IN ('freshbooks_access_token', 'freshbooks_refresh_token', 'freshbooks_token_expires', 'freshbooks_account_id')");
}

export async function getAccountId(): Promise<string> {
  const cached = await getSetting("freshbooks_account_id");
  if (cached) return cached;

  const data = await fbFetch("/auth/api/v1/users/me");
  const biz = data.response?.business_memberships?.[0];
  const accountId = biz?.business?.account_id;
  if (!accountId) throw new Error("No FreshBooks account found");
  await setSetting("freshbooks_account_id", accountId);
  return accountId;
}

export async function findOrCreateClient(
  accountId: string,
  name: string,
  email: string,
  phone?: string
): Promise<number> {
  const searchRes = await fbFetch(
    `/accounting/account/${accountId}/users/clients?search[email]=${encodeURIComponent(email)}`
  );
  const existing = searchRes.response?.result?.clients?.[0];
  if (existing) return existing.id;

  const nameParts = name.trim().split(/\s+/);
  const fname = nameParts[0] || "";
  const lname = nameParts.slice(1).join(" ") || "";

  const createRes = await fbFetch(`/accounting/account/${accountId}/users/clients`, {
    method: "POST",
    body: JSON.stringify({
      client: {
        fname,
        lname,
        email,
        mob_phone: phone || "",
        organization: "",
      },
    }),
  });
  return createRes.response?.result?.client?.id;
}

export interface InvoiceLineItem {
  name: string;
  description: string;
  amount: string;
  qty: string;
  taxName?: string;
  taxPercent?: string;
}

export async function createInvoice(
  accountId: string,
  clientId: number,
  invoiceNumber: string,
  dueDate: string,
  lines: InvoiceLineItem[],
  notes?: string,
  currency?: string
): Promise<any> {
  const cur = currency || "CAD";
  const mappedLines = lines.map((l) => ({
    type: 0,
    name: l.name,
    description: l.description.replace(/[—–]/g, "-"),
    qty: 1,
    unit_cost: {
      amount: String(parseFloat(l.amount).toFixed(2)),
      code: cur,
    },
  }));

  const createPayload: any = {
    invoice: {
      customerid: clientId,
      create_date: dueDate,
      due_offset_days: 0,
      currency_code: cur,
      language: "en",
      invoice_number: invoiceNumber,
      notes: notes || "",
      lines: mappedLines,
    },
  };

  console.log("FB create payload:", JSON.stringify(createPayload));
  const createRes = await fbFetch(`/accounting/account/${accountId}/invoices/invoices`, {
    method: "POST",
    body: JSON.stringify(createPayload),
  });
  const invoice = createRes.response?.result?.invoice;
  const invId = invoice?.invoiceid || invoice?.id;
  console.log("FB created invoice:", invId, "amount:", JSON.stringify(invoice?.amount), "lines:", invoice?.lines?.length);

  if (invId) {
    try {
      const markSentPayload = {
        invoice: {
          action_mark_as_sent: true,
        },
      };
      await fbFetch(`/accounting/account/${accountId}/invoices/invoices/${invId}`, {
        method: "PUT",
        body: JSON.stringify(markSentPayload),
      });
      console.log("FB invoice marked as sent:", invId);
    } catch (sentErr) {
      console.error("FB mark as sent failed:", sentErr);
    }
  }

  return invoice;
}

export async function getInvoice(accountId: string, invoiceId: number): Promise<any> {
  const res = await fbFetch(`/accounting/account/${accountId}/invoices/invoices/${invoiceId}?include[]=lines&include[]=links`);
  return res.response?.result?.invoice;
}

export async function listInvoicesByNumber(accountId: string, invoiceNumber: string): Promise<any[]> {
  const res = await fbFetch(
    `/accounting/account/${accountId}/invoices/invoices?search[invoice_number]=${encodeURIComponent(invoiceNumber)}&include[]=lines`
  );
  return res.response?.result?.invoices || [];
}

export async function getInvoicePdf(accountId: string, invoiceId: number): Promise<Buffer> {
  const token = await getAccessToken();
  const url = `${FB_API_BASE}/accounting/account/${accountId}/invoices/invoices/${invoiceId}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Api-Version": "alpha",
      Accept: "application/pdf",
    },
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`FreshBooks PDF error ${res.status}:`, text);
    throw new Error(`FreshBooks PDF error: ${res.status}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function getInvoicePublicUrl(accountId: string, invoiceId: number): Promise<string | null> {
  const inv = await getInvoice(accountId, invoiceId);
  return inv?.links?.client_view || inv?.links?.edit || null;
}

export async function deleteInvoice(accountId: string, invoiceId: number): Promise<void> {
  await fbFetch(`/accounting/account/${accountId}/invoices/invoices/${invoiceId}`, {
    method: "PUT",
    body: JSON.stringify({
      invoice: { vis_state: 1 },
    }),
  });
}

export async function sendInvoiceByEmail(accountId: string, invoiceId: number, customerEmail?: string): Promise<void> {
  const payload: any = {
    invoice: {
      action_email: true,
    },
  };
  if (customerEmail) {
    payload.invoice.email_recipients = [customerEmail];
  }
  console.log("FB sending invoice", invoiceId, "to", customerEmail);
  await fbFetch(`/accounting/account/${accountId}/invoices/invoices/${invoiceId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  console.log("FB invoice sent successfully:", invoiceId);
}
