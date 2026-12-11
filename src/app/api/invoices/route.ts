import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { syncHealthcareYearStats } from "@/lib/reconcile";
import { getGmailConfig } from "@/lib/integrations/gmail";
import { getGmailWebhookConfig } from "@/lib/integrations/gmail-webhook";
import { isDemoMode } from "@/lib/demo-mode";
import {
  buildDemoInvoicesResponse,
  getDemoStore,
  syncDemoHealthcareYearStats,
} from "@/lib/demo-data";

const createInvoiceSchema = z.object({
  vendor: z.string().min(1).max(120),
  invoiceNumber: z.string().max(80).optional().nullable(),
  paymentReference: z.string().max(80).optional().nullable(),
  amount: z.number().positive(),
  issueDate: z.string().optional().nullable(),
  dueDate: z.string().min(1),
  reminderLevel: z.enum(["NONE", "FIRST", "SECOND", "COLLECTION"]).default("NONE"),
  isDeductible: z.boolean().default(false),
  deductibleYear: z.number().int().min(2020).max(2035).optional().nullable(),
  isDental: z.boolean().default(false),
  notes: z.string().max(500).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    const status = request.nextUrl.searchParams.get("status")?.trim();
    return NextResponse.json(buildDemoInvoicesResponse(status));
  }
  try {
    const status = request.nextUrl.searchParams.get("status")?.trim();
    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") {
      where.status = status;
    }

    const [invoices, accounts, gmailCfg, gmailWh] = await Promise.all([
      prisma.invoice.findMany({
        where,
        include: {
          installments: { orderBy: { installmentNumber: "asc" } },
          paidFromAccount: { select: { id: true, name: true, type: true } },
        },
        orderBy: [{ status: "asc" }, { dueDate: "asc" }],
      }),
      prisma.account.findMany({ orderBy: { createdAt: "asc" } }),
      getGmailConfig(prisma),
      getGmailWebhookConfig(prisma),
    ]);

    const oauthConfigured = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    );
    const connected = Boolean(gmailCfg.creds?.accessToken);
    const webhookConfigured = Boolean(gmailWh.row.enabled && gmailWh.secret);
    const mode =
      connected && oauthConfigured
        ? "oauth"
        : webhookConfigured
        ? "apps_script"
        : "unlinked";

    return NextResponse.json({
      invoices,
      accounts,
      gmailStatus: {
        mode,
        oauthConfigured,
        connected,
        webhookConfigured,
        webhookLastSyncedAt: gmailWh.row.lastSyncedAt?.toISOString() ?? null,
        webhookTotalReceived: gmailWh.meta.totalReceived,
      },
    });
  } catch (err) {
    console.error("GET /api/invoices error:", err);
    return NextResponse.json({ error: "Failed to load invoices" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid invoice payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const invoice = {
        id: `demo_inv_${Date.now()}`,
        vendor: d.vendor.trim(),
        invoiceNumber: d.invoiceNumber?.trim() || null,
        paymentReference: d.paymentReference?.trim() || null,
        amount: roundCents(d.amount),
        issueDate: d.issueDate ? new Date(d.issueDate) : null,
        dueDate: new Date(d.dueDate),
        status: "OPEN" as const,
        reminderLevel: d.reminderLevel,
        isDeductible: d.isDeductible,
        deductibleYear: d.isDeductible
          ? d.deductibleYear ?? new Date(d.dueDate).getUTCFullYear()
          : null,
        isDental: d.isDental,
        gmailMessageId: null,
        notes: d.notes?.trim() || null,
        paidAt: null,
        paidFromAccountId: null,
        installments: [],
      };
      store.invoices.push(invoice);
      if (invoice.isDeductible && invoice.deductibleYear) {
        syncDemoHealthcareYearStats(invoice.deductibleYear);
      }
      return NextResponse.json({ invoice }, { status: 201 });
    }
    const invoice = await prisma.invoice.create({
      data: {
        vendor: d.vendor.trim(),
        invoiceNumber: d.invoiceNumber?.trim() || null,
        paymentReference: d.paymentReference?.trim() || null,
        amount: roundCents(d.amount),
        issueDate: d.issueDate ? new Date(d.issueDate) : null,
        dueDate: new Date(d.dueDate),
        status: "OPEN",
        reminderLevel: d.reminderLevel,
        isDeductible: d.isDeductible,
        deductibleYear: d.isDeductible ? d.deductibleYear ?? new Date(d.dueDate).getUTCFullYear() : null,
        isDental: d.isDental,
        notes: d.notes?.trim() || null,
      },
      include: { installments: true },
    });

    if (invoice.isDeductible && invoice.deductibleYear) {
      await syncHealthcareYearStats(prisma, invoice.deductibleYear);
    }

    return NextResponse.json({ invoice }, { status: 201 });
  } catch (err) {
    console.error("POST /api/invoices error:", err);
    return NextResponse.json({ error: "Failed to create invoice" }, { status: 500 });
  }
}
