import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { parseDutchInvoiceEmail } from "../src/lib/parsers/gmail-invoice";
import {
  GMAIL_WEBHOOK_PROVIDER,
  getGmailWebhookConfig,
} from "../src/lib/integrations/gmail-webhook";
import {
  reconcileInvoicesWithTransactions,
  syncHealthcareYearStats,
} from "../src/lib/reconcile";

if (!process.env.DATABASE_URL) {
  const envPath = path.join(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

const DEFAULT_ACCOUNTS = (process.env.GMAIL_SYNC_ACCOUNTS || "")
  .split(",")
  .map((a) => a.trim())
  .filter(Boolean);

function getArgValue(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const inline = process.argv.find((a) => a.startsWith(`${flag}=`));
  return inline ? inline.slice(flag.length + 1) : null;
}

function runGmailCli(account: string, args: string[]): string {
  const safeArgs =
    process.platform === "win32"
      ? args.map((a) => (/[\s()<>|&]/.test(a) ? `"${a.replace(/"/g, "")}"` : a))
      : args;
  return execFileSync("gmail", safeArgs, {
    env: { ...process.env, AGY_ACCOUNT: account },
    encoding: "utf8",
    shell: process.platform === "win32",
    maxBuffer: 10 * 1024 * 1024,
  });
}

function parseRawGmailMessage(raw: string): {
  from: string;
  subject: string;
  date: string;
  body: string;
} {
  const sepIdx = raw.indexOf("\n---\n");
  const crlfSepIdx = raw.indexOf("\r\n---\r\n");
  let headerBlock = raw;
  let body = "";

  if (crlfSepIdx !== -1) {
    headerBlock = raw.slice(0, crlfSepIdx);
    body = raw.slice(crlfSepIdx + 7);
  } else if (sepIdx !== -1) {
    headerBlock = raw.slice(0, sepIdx);
    body = raw.slice(sepIdx + 5);
  }

  let from = "";
  let subject = "";
  let date = "";
  for (const line of headerBlock.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === "from") from = val;
    else if (key === "subject") subject = val;
    else if (key === "date") date = val;
  }

  return { from, subject, date, body };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const daysRaw = Number(getArgValue("--days") || "45");
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.round(daysRaw) : 45;
  const accountsArg = getArgValue("--accounts");
  const accounts = accountsArg
    ? accountsArg
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean)
    : DEFAULT_ACCOUNTS;

  if (accounts.length === 0) {
    throw new Error("Pass --accounts email1,email2 or set GMAIL_SYNC_ACCOUNTS.");
  }

  const prisma = new PrismaClient();
  const query = `(from:infomedics OR from:fbto OR from:famed OR from:cz.nl OR subject:declaratieoverzicht OR subject:betalingsherinnering OR subject:aanmaning) newer_than:${days}d`;

  try {
    const perAccountSummary: Array<{
      account: string;
      scanned: number;
      created: number;
      enriched: number;
      skipped: number;
      actions: Array<{
        messageId: string;
        action: string;
        vendor?: string;
        amount?: number | null;
        dueDate?: string | null;
        paymentReference?: string | null;
        subject: string;
        detail?: string;
      }>;
    }> = [];

    let totalCreated = 0;
    let totalEnriched = 0;

    for (const account of accounts) {
      const searchOut = runGmailCli(account, [
        "readonly",
        "search",
        query,
        "--max",
        "20",
        "--json",
      ]).trim();

      let messages: Array<{ id: string; threadId?: string }> = [];
      if (searchOut && searchOut !== "null") {
        try {
          const parsedJson = JSON.parse(searchOut);
          if (Array.isArray(parsedJson)) messages = parsedJson;
        } catch {
          messages = [];
        }
      }

      const actions: (typeof perAccountSummary)[number]["actions"] = [];
      let created = 0;
      let enriched = 0;
      let skipped = 0;

      for (const msg of messages) {
        const rawMsg = runGmailCli(account, ["readonly", "get", msg.id]);
        const { from, subject, body } = parseRawGmailMessage(rawMsg);
        const dedupeId = `gmail_${account}_${msg.id}`;

        // Parse strictly in-memory; raw body is never saved
        const parsed = parseDutchInvoiceEmail({ from, subject, body });

        // Detect Infomedics deferment notice ("Uitstel van betaling") without an explicit euro amount
        if (
          parsed.amount === null &&
          parsed.vendor === "Infomedics" &&
          /uitstel\s+van\s+betaling/i.test(`${subject}\n${body}`)
        ) {
          const openInfomedics = await prisma.invoice.findFirst({
            where: {
              vendor: { contains: "Infomedics" },
              status: { in: ["OPEN", "PAYMENT_PLAN"] },
            },
            orderBy: { dueDate: "asc" },
          });
          skipped++;
          actions.push({
            messageId: msg.id,
            action: "deferment_notice_logged",
            vendor: "Infomedics",
            dueDate: parsed.dueDate,
            paymentReference: parsed.paymentReference,
            subject,
            detail: openInfomedics
              ? `Matches open Infomedics invoice ${openInfomedics.id} (€${openInfomedics.amount.toFixed(2)})`
              : "No open Infomedics invoice to link",
          });
          continue;
        }

        if (parsed.amount === null || parsed.amount <= 0) {
          skipped++;
          actions.push({
            messageId: msg.id,
            action: "skipped_no_amount",
            vendor: parsed.vendor,
            subject,
          });
          continue;
        }

        // 1. Dedupe by gmailMessageId (including legacy gas_<id>)
        const existingByMsg = await prisma.invoice.findFirst({
          where: {
            OR: [{ gmailMessageId: dedupeId }, { gmailMessageId: `gas_${msg.id}` }],
          },
        });
        if (existingByMsg) {
          skipped++;
          actions.push({
            messageId: msg.id,
            action: "skipped_existing_msg_id",
            vendor: existingByMsg.vendor,
            amount: existingByMsg.amount,
            subject,
          });
          continue;
        }

        // 2. Dedupe by paymentReference + amount
        if (parsed.paymentReference) {
          const existingByRef = await prisma.invoice.findFirst({
            where: {
              paymentReference: parsed.paymentReference,
              amount: parsed.amount,
            },
          });
          if (existingByRef) {
            skipped++;
            actions.push({
              messageId: msg.id,
              action: "skipped_existing_ref",
              vendor: existingByRef.vendor,
              amount: existingByRef.amount,
              paymentReference: parsed.paymentReference,
              subject,
            });
            continue;
          }
        }

        // 3. Enrich matching open invoice (same vendor + amount ±€0.01 + dueDate within ±21d)
        const parsedDue = parsed.dueDate
          ? new Date(`${parsed.dueDate}T00:00:00Z`)
          : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

        const openCandidates = await prisma.invoice.findMany({
          where: { status: { in: ["OPEN", "PAYMENT_PLAN"] } },
        });
        const matchedOpen = openCandidates.find((inv: {
          id: string;
          vendor: string;
          amount: number;
          dueDate: Date;
          gmailMessageId: string | null;
          paymentReference: string | null;
          invoiceNumber: string | null;
        }) => {
          const sameVendor =
            inv.vendor.trim().toLowerCase() === parsed.vendor.trim().toLowerCase();
          const sameAmt = Math.abs(inv.amount - parsed.amount!) < 0.015;
          const daysDiff = Math.abs(
            (inv.dueDate.getTime() - parsedDue.getTime()) / (1000 * 60 * 60 * 24)
          );
          return sameVendor && sameAmt && daysDiff <= 21;
        });

        if (matchedOpen) {
          if (!dryRun) {
            await prisma.invoice.update({
              where: { id: matchedOpen.id },
              data: {
                gmailMessageId: matchedOpen.gmailMessageId || dedupeId,
                dueDate: parsed.dueDate ? parsedDue : matchedOpen.dueDate,
                paymentReference:
                  matchedOpen.paymentReference || parsed.paymentReference,
                invoiceNumber: matchedOpen.invoiceNumber || parsed.invoiceNumber,
              },
            });
          }
          enriched++;
          totalEnriched++;
          actions.push({
            messageId: msg.id,
            action: dryRun ? "would_enrich_open_invoice" : "enriched_open_invoice",
            vendor: matchedOpen.vendor,
            amount: matchedOpen.amount,
            dueDate: parsed.dueDate,
            subject,
            detail: `Matched ${matchedOpen.id}`,
          });
          continue;
        }

        // 4. Create new OPEN invoice
        if (!dryRun) {
          await prisma.invoice.create({
            data: {
              vendor: parsed.vendor,
              invoiceNumber: parsed.invoiceNumber,
              paymentReference: parsed.paymentReference,
              amount: parsed.amount,
              issueDate: parsed.issueDate
                ? new Date(`${parsed.issueDate}T00:00:00Z`)
                : null,
              dueDate: parsedDue,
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
        }
        created++;
        totalCreated++;
        actions.push({
          messageId: msg.id,
          action: dryRun ? "would_create_invoice" : "created_invoice",
          vendor: parsed.vendor,
          amount: parsed.amount,
          dueDate: parsed.dueDate,
          paymentReference: parsed.paymentReference,
          subject,
        });
      }

      perAccountSummary.push({
        account,
        scanned: messages.length,
        created,
        enriched,
        skipped,
        actions,
      });
    }

    let reconciledCount = 0;
    if (!dryRun) {
      const rec = await reconcileInvoicesWithTransactions(prisma);
      reconciledCount = rec.matchedCount;

      // Update non-secret IntegrationConfig metadata & lastSyncedAt ONLY
      const cfg = await getGmailWebhookConfig(prisma);
      const compactScan = perAccountSummary.map((s) => ({
        account: s.account,
        scanned: s.scanned,
        created: s.created,
        enriched: s.enriched,
        skipped: s.skipped,
      }));
      await prisma.integrationConfig.update({
        where: { provider: GMAIL_WEBHOOK_PROVIDER },
        data: {
          enabled: true,
          status: "CONNECTED",
          lastSyncedAt: new Date(),
          metadataJson: JSON.stringify({
            ...cfg.meta,
            totalReceived:
              cfg.meta.totalReceived + totalCreated + totalEnriched,
            createdCount: cfg.meta.createdCount + totalCreated,
            syncedAccounts: accounts,
            lastAccountScan: compactScan,
          }),
        },
      });
    }

    const existingInvoices = await prisma.invoice.findMany({
      select: {
        id: true,
        vendor: true,
        amount: true,
        dueDate: true,
        status: true,
        paymentReference: true,
        gmailMessageId: true,
      },
      orderBy: { dueDate: "asc" },
    });

    console.log(
      JSON.stringify(
        {
          mode: dryRun ? "dry-run" : "execute",
          days,
          accounts,
          totalCreated,
          totalEnriched,
          reconciledCount,
          perAccountSummary,
          invoicesInDb: existingInvoices.map((i: {
            id: string;
            vendor: string;
            amount: number;
            dueDate: Date;
            status: string;
            paymentReference: string | null;
            gmailMessageId: string | null;
          }) => ({
            ...i,
            dueDate: i.dueDate.toISOString().slice(0, 10),
          })),
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Gmail multi-account sync failed:", err);
  process.exit(1);
});
