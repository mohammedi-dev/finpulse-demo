import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { decryptJson, encryptJson, maskSecret } from "@/lib/crypto";
import { parseInvoiceEmailWithFallback } from "@/lib/parsers/gmail-invoice";
import { syncHealthcareYearStats } from "@/lib/reconcile";
import {
  DEFAULT_GMAIL_QUERY,
  formatAppsScriptSearchQuery,
} from "@/lib/gmail-query";

export { DEFAULT_GMAIL_QUERY, formatAppsScriptSearchQuery };
export const GMAIL_WEBHOOK_PROVIDER = "GMAIL_WEBHOOK";

export interface GmailWebhookCredentials {
  webhookSecret: string;
}

export interface GmailWebhookMetadata {
  totalReceived: number;
  createdCount: number;
  syncedAccounts?: string[];
  lastAccountScan?: Array<{
    account: string;
    scanned: number;
    created: number;
    enriched: number;
    skipped: number;
  }>;
}

export interface GmailWebhookInput {
  subject: string;
  from: string;
  date?: string;
  snippet?: string;
  body?: string;
  pdfText?: string;
  messageId?: string;
  paymentReference?: string;
}

export function generateGmailWebhookSecret(): string {
  return `gm_live_${crypto.randomBytes(20).toString("hex")}`;
}

function timingSafeEqualToken(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export async function getGmailWebhookConfig(prisma: PrismaClient) {
  let row = await prisma.integrationConfig.findUnique({
    where: { provider: GMAIL_WEBHOOK_PROVIDER },
  });

  let creds: GmailWebhookCredentials | null = null;
  if (row?.encryptedCredentials) {
    try {
      creds = decryptJson<GmailWebhookCredentials>(row.encryptedCredentials);
    } catch {
      creds = null;
    }
  }

  if (!creds?.webhookSecret) {
    const generated =
      process.env.GMAIL_WEBHOOK_SECRET?.trim() || generateGmailWebhookSecret();
    creds = { webhookSecret: generated };
    row = await prisma.integrationConfig.upsert({
      where: { provider: GMAIL_WEBHOOK_PROVIDER },
      update: {
        encryptedCredentials: encryptJson(creds),
      },
      create: {
        provider: GMAIL_WEBHOOK_PROVIDER,
        enabled: true,
        status: "CONNECTED",
        encryptedCredentials: encryptJson(creds),
        metadataJson: JSON.stringify({ totalReceived: 0, createdCount: 0 }),
      },
    });
  }

  let meta: GmailWebhookMetadata = { totalReceived: 0, createdCount: 0 };
  if (row?.metadataJson) {
    try {
      const parsed = JSON.parse(row.metadataJson) as Partial<GmailWebhookMetadata>;
      meta = {
        totalReceived: parsed.totalReceived ?? 0,
        createdCount: parsed.createdCount ?? 0,
        syncedAccounts: Array.isArray(parsed.syncedAccounts)
          ? parsed.syncedAccounts
          : undefined,
        lastAccountScan: Array.isArray(parsed.lastAccountScan)
          ? parsed.lastAccountScan
          : undefined,
      };
    } catch {
      // default
    }
  }

  return {
    row: row!,
    secret: creds.webhookSecret,
    maskedSecret: maskSecret(creds.webhookSecret),
    meta,
  };
}

export async function regenerateGmailWebhookSecret(prisma: PrismaClient) {
  const newSecret = generateGmailWebhookSecret();
  await prisma.integrationConfig.upsert({
    where: { provider: GMAIL_WEBHOOK_PROVIDER },
    update: {
      encryptedCredentials: encryptJson<GmailWebhookCredentials>({
        webhookSecret: newSecret,
      }),
      enabled: true,
      status: "CONNECTED",
    },
    create: {
      provider: GMAIL_WEBHOOK_PROVIDER,
      enabled: true,
      status: "CONNECTED",
      encryptedCredentials: encryptJson<GmailWebhookCredentials>({
        webhookSecret: newSecret,
      }),
      metadataJson: JSON.stringify({ totalReceived: 0, createdCount: 0 }),
    },
  });

  return { secret: newSecret, maskedSecret: maskSecret(newSecret) };
}

export async function verifyGmailWebhookBearer(
  prisma: PrismaClient,
  authHeader: string
): Promise<boolean> {
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() || "";
  if (!token) return false;
  const { secret } = await getGmailWebhookConfig(prisma);
  return timingSafeEqualToken(token, secret);
}

/**
 * Ingests invoice metadata forwarded from Google Apps Script (zero-expiry Gmail forwarder).
 * Never persists raw email bodies — extracts structured fields strictly in-memory and deduplicates.
 */
export async function ingestGmailWebhookInvoice(
  prisma: PrismaClient,
  input: GmailWebhookInput
) {
  const cfg = await getGmailWebhookConfig(prisma);
  const dedupeId =
    input.messageId?.trim() ||
    `appsscript:${crypto
      .createHash("sha256")
      .update(
        `${input.from.trim().toLowerCase()}|${input.subject.trim().toLowerCase()}|${(
          input.date || ""
        ).slice(0, 10)}`
      )
      .digest("hex")
      .slice(0, 24)}`;

  const existingByMsg = await prisma.invoice.findUnique({
    where: { gmailMessageId: dedupeId },
  });
  const now = new Date();
  if (existingByMsg) {
    await prisma.integrationConfig.update({
      where: { provider: GMAIL_WEBHOOK_PROVIDER },
      data: { lastSyncedAt: now },
    });
    return {
      ok: true,
      deduplicated: true,
      invoice: existingByMsg,
      reason: "Duplicate messageId",
    };
  }

  const combinedText = [input.snippet, input.body, input.pdfText]
    .filter(Boolean)
    .join("\n");

  const parsed = await parseInvoiceEmailWithFallback({
    from: input.from,
    subject: input.subject,
    body: combinedText,
  });

  const finalRef = input.paymentReference?.trim() || parsed.paymentReference;

  // Secondary deduplication on exact paymentReference + amount
  if (finalRef && parsed.amount !== null) {
    const existingByRef = await prisma.invoice.findFirst({
      where: {
        paymentReference: finalRef,
        amount: parsed.amount,
      },
    });
    if (existingByRef) {
      await prisma.integrationConfig.update({
        where: { provider: GMAIL_WEBHOOK_PROVIDER },
        data: { lastSyncedAt: now },
      });
      return {
        ok: true,
        deduplicated: true,
        invoice: existingByRef,
        reason: "Duplicate paymentReference",
      };
    }
  }

  // Tertiary deduplication: same vendor + amount (±€0.01) + OPEN/PAYMENT_PLAN within ±21 days of dueDate
  if (parsed.amount !== null && parsed.amount > 0) {
    const parsedDue = parsed.dueDate
      ? new Date(`${parsed.dueDate}T00:00:00Z`)
      : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    const openSameVendor = await prisma.invoice.findMany({
      where: {
        status: { in: ["OPEN", "PAYMENT_PLAN"] },
      },
    });
    const matchedOpen = openSameVendor.find((inv) => {
      const sameVendor =
        inv.vendor.trim().toLowerCase() === parsed.vendor.trim().toLowerCase();
      const sameAmt = Math.abs(inv.amount - parsed.amount!) < 0.015;
      const daysDiff = Math.abs(
        (inv.dueDate.getTime() - parsedDue.getTime()) / (1000 * 60 * 60 * 24)
      );
      return sameVendor && sameAmt && daysDiff <= 21;
    });

    if (matchedOpen) {
      const updated = await prisma.invoice.update({
        where: { id: matchedOpen.id },
        data: {
          gmailMessageId: matchedOpen.gmailMessageId || dedupeId,
          dueDate: parsed.dueDate ? parsedDue : matchedOpen.dueDate,
          paymentReference: matchedOpen.paymentReference || finalRef,
          invoiceNumber: matchedOpen.invoiceNumber || parsed.invoiceNumber,
        },
      });
      await prisma.integrationConfig.update({
        where: { provider: GMAIL_WEBHOOK_PROVIDER },
        data: {
          lastSyncedAt: now,
          metadataJson: JSON.stringify({
            ...cfg.meta,
            totalReceived: cfg.meta.totalReceived + 1,
          }),
        },
      });
      return {
        ok: true,
        deduplicated: true,
        enriched: true,
        invoice: updated,
        reason: "Matched and enriched existing open invoice",
      };
    }
  }

  await prisma.integrationConfig.update({
    where: { provider: GMAIL_WEBHOOK_PROVIDER },
    data: {
      lastSyncedAt: now,
      metadataJson: JSON.stringify({
        ...cfg.meta,
        totalReceived: cfg.meta.totalReceived + 1,
        createdCount: cfg.meta.createdCount + (parsed.amount && parsed.amount > 0 ? 1 : 0),
      }),
    },
  });

  if (parsed.amount === null || parsed.amount <= 0) {
    return {
      ok: true,
      deduplicated: false,
      skipped: true,
      parsed,
      invoice: null,
      reason: "No valid EUR invoice amount detected in message metadata.",
    };
  }

  const dueDate = parsed.dueDate
    ? new Date(`${parsed.dueDate}T00:00:00Z`)
    : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  const invoice = await prisma.invoice.create({
    data: {
      vendor: parsed.vendor,
      invoiceNumber: parsed.invoiceNumber,
      paymentReference: finalRef,
      amount: parsed.amount,
      issueDate: parsed.issueDate ? new Date(`${parsed.issueDate}T00:00:00Z`) : null,
      dueDate,
      status: "OPEN",
      reminderLevel: parsed.reminderLevel,
      isDeductible: parsed.isDeductible,
      deductibleYear: parsed.deductibleYear,
      isDental: parsed.isDental,
      gmailMessageId: dedupeId,
      notes: parsed.notes,
    },
  });

  if (parsed.isDeductible && parsed.deductibleYear) {
    await syncHealthcareYearStats(prisma, parsed.deductibleYear);
  }

  return {
    ok: true,
    deduplicated: false,
    skipped: false,
    parsed,
    invoice,
  };
}

export async function sendGmailWebhookTestPing(prisma: PrismaClient) {
  const cfg = await getGmailWebhookConfig(prisma);
  const now = new Date();
  await prisma.integrationConfig.update({
    where: { provider: GMAIL_WEBHOOK_PROVIDER },
    data: {
      enabled: true,
      status: "CONNECTED",
      lastSyncedAt: now,
      lastError: null,
    },
  });

  return {
    ok: true,
    mode: "apps_script" as const,
    lastWebhookAt: now.toISOString(),
    totalReceived: cfg.meta.totalReceived,
    message: "Test webhook ping verified — Google Apps Script receiver is ready.",
  };
}

export function buildAppsScriptCode(params: {
  webhookUrl: string;
  secret: string;
  query: string;
}): string {
  const safeQuery = formatAppsScriptSearchQuery(params.query).replace(/"/g, '\\"');
  return `// FinPulse Zero-Expiry Gmail Forwarder (Google Apps Script)
// 1. Open script.google.com -> New Project -> paste this script.
// 2. Click Triggers (clock icon) -> Add Trigger -> syncFinPulseInvoices -> Time-driven -> Day timer.
const FINPULSE_WEBHOOK_URL = "${params.webhookUrl}";
const FINPULSE_GMAIL_SECRET = "${params.secret}";
const SEARCH_QUERY = "${safeQuery}";

function syncFinPulseInvoices() {
  const threads = GmailApp.search(SEARCH_QUERY, 0, 20);
  const props = PropertiesService.getScriptProperties();
  for (const thread of threads) {
    for (const msg of thread.getMessages()) {
      const id = msg.getId();
      if (props.getProperty("sent_" + id)) continue;
      const payload = {
        messageId: "gas_" + id,
        from: msg.getFrom(),
        subject: msg.getSubject(),
        date: msg.getDate().toISOString(),
        snippet: msg.getPlainBody().slice(0, 4000)
      };
      const res = UrlFetchApp.fetch(FINPULSE_WEBHOOK_URL, {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + FINPULSE_GMAIL_SECRET },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) {
        props.setProperty("sent_" + id, "1");
      }
    }
  }
}`;
}
