import { PrismaClient } from "@prisma/client";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { parseInvoiceEmailWithFallback } from "@/lib/parsers/gmail-invoice";
import { syncHealthcareYearStats } from "@/lib/reconcile";

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export interface GmailCredentials {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
}

export interface GmailMetadata {
  query: string;
  email?: string;
}

export async function getGmailConfig(prisma: PrismaClient) {
  const row = await prisma.integrationConfig.findUnique({
    where: { provider: "GMAIL" },
  });
  let creds: GmailCredentials | null = null;
  if (row?.encryptedCredentials) {
    try {
      creds = decryptJson<GmailCredentials>(row.encryptedCredentials);
    } catch {
      creds = null;
    }
  }
  const meta: GmailMetadata = row?.metadataJson
    ? (JSON.parse(row.metadataJson) as GmailMetadata)
    : {
        query: process.env.GMAIL_DEFAULT_QUERY || "label:Finances OR from:(Infomedics OR fbto)",
      };
  return { row, creds, meta };
}

export function buildGmailAuthUrl(redirectUri: string, state: string): string | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_READONLY_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGmailAuthCode(
  prisma: PrismaClient,
  code: string,
  redirectUri: string
) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set in .env.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail OAuth token exchange failed (${res.status}): ${err}`);
  }

  const tokenData = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const creds: GmailCredentials = {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: new Date(Date.now() + tokenData.expires_in * 1000).toISOString(),
  };

  await prisma.integrationConfig.upsert({
    where: { provider: "GMAIL" },
    update: {
      enabled: true,
      status: "CONNECTED",
      encryptedCredentials: encryptJson(creds),
      lastError: null,
    },
    create: {
      provider: "GMAIL",
      enabled: true,
      status: "CONNECTED",
      encryptedCredentials: encryptJson(creds),
      metadataJson: JSON.stringify({
        query: process.env.GMAIL_DEFAULT_QUERY || "label:Finances OR from:(Infomedics OR fbto)",
      }),
    },
  });

  return creds;
}

async function getValidGmailAccessToken(
  prisma: PrismaClient,
  creds: GmailCredentials
): Promise<string> {
  if (creds.expiresAt && new Date(creds.expiresAt).getTime() > Date.now() + 60_000) {
    return creds.accessToken;
  }
  if (!creds.refreshToken) {
    return creds.accessToken;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return creds.accessToken;
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    throw new Error("Gmail refresh token expired. Please reconnect Gmail in Settings.");
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  const updated: GmailCredentials = {
    ...creds,
    accessToken: data.access_token,
    expiresAt: new Date(Date.now() + data.expires_in * 1000).toISOString(),
  };

  await prisma.integrationConfig.update({
    where: { provider: "GMAIL" },
    data: { encryptedCredentials: encryptJson(updated) },
  });

  return updated.accessToken;
}

function decodeBase64Url(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64").toString("utf8");
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

function extractPlainTextFromPayload(payload?: GmailPart): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      const text = extractPlainTextFromPayload(part);
      if (text) return text;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data).replace(/<[^>]+>/g, " ");
  }
  return "";
}

/**
 * Scans Gmail using read-only scope.
 * Privacy guarantee: raw email text is processed strictly in-memory and NEVER persisted.
 */
export async function scanGmailInvoices(prisma: PrismaClient) {
  const { creds, meta } = await getGmailConfig(prisma);
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();

  if (!clientId || !creds?.accessToken) {
    return {
      ok: false,
      needsSetup: true,
      message:
        "Gmail OAuth is not connected yet. Configure GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env and click 'Connect Gmail' in Settings — or use the Test Email Parser drawer right here.",
    };
  }

  const token = await getValidGmailAccessToken(prisma, creds);
  const query = meta.query || "label:Finances OR from:(Infomedics OR fbto)";

  const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=25`;
  const listRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!listRes.ok) {
    const errText = await listRes.text();
    await prisma.integrationConfig.update({
      where: { provider: "GMAIL" },
      data: { status: "ERROR", lastError: `Gmail list failed (${listRes.status})` },
    });
    return { ok: false, needsSetup: false, message: `Gmail API error (${listRes.status}): ${errText}` };
  }

  const listJson = (await listRes.json()) as { messages?: Array<{ id: string }> };
  const messages = listJson.messages ?? [];
  let created = 0;
  let skipped = 0;

  for (const msg of messages) {
    const already = await prisma.invoice.findUnique({
      where: { gmailMessageId: msg.id },
    });
    if (already) {
      skipped++;
      continue;
    }

    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msg.id)}?format=full`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!msgRes.ok) continue;

    const msgJson = (await msgRes.json()) as {
      id: string;
      snippet?: string;
      payload?: GmailPart & { headers?: Array<{ name: string; value: string }> };
    };

    const headers = msgJson.payload?.headers ?? [];
    const getHeader = (name: string) =>
      headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

    const subject = getHeader("Subject");
    const from = getHeader("From");
    const bodyText = extractPlainTextFromPayload(msgJson.payload) || msgJson.snippet || "";

    // Parse in-memory only; raw bodyText is discarded right after parsing
    const parsed = await parseInvoiceEmailWithFallback({ subject, from, body: bodyText });
    if (parsed.amount === null || parsed.amount <= 0) {
      skipped++;
      continue;
    }

    const dueDate = parsed.dueDate
      ? new Date(`${parsed.dueDate}T00:00:00Z`)
      : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    await prisma.invoice.create({
      data: {
        vendor: parsed.vendor,
        invoiceNumber: parsed.invoiceNumber,
        paymentReference: parsed.paymentReference,
        amount: parsed.amount,
        issueDate: parsed.issueDate ? new Date(`${parsed.issueDate}T00:00:00Z`) : null,
        dueDate,
        status: "OPEN",
        reminderLevel: parsed.reminderLevel,
        isDeductible: parsed.isDeductible,
        deductibleYear: parsed.deductibleYear,
        isDental: parsed.isDental,
        gmailMessageId: msg.id,
        notes: parsed.notes,
      },
    });

    if (parsed.isDeductible && parsed.deductibleYear) {
      await syncHealthcareYearStats(prisma, parsed.deductibleYear);
    }

    created++;
  }

  await prisma.integrationConfig.update({
    where: { provider: "GMAIL" },
    data: {
      status: "CONNECTED",
      lastSyncedAt: new Date(),
      lastError: null,
    },
  });

  return {
    ok: true,
    created,
    skipped,
    message: `Scanned ${messages.length} Gmail messages: created ${created} invoices (${skipped} skipped/duplicates).`,
  };
}
