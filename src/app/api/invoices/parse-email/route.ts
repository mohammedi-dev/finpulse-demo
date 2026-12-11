import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parseInvoiceEmailWithFallback } from "@/lib/parsers/gmail-invoice";
import { syncHealthcareYearStats } from "@/lib/reconcile";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore, syncDemoHealthcareYearStats } from "@/lib/demo-data";

const parseEmailSchema = z.object({
  subject: z.string().optional().default(""),
  from: z.string().optional().default(""),
  body: z.string().min(5, "Email body is required"),
  createInvoice: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const json = await request.json();
    const parsedInput = parseEmailSchema.safeParse(json);
    if (!parsedInput.success) {
      return NextResponse.json(
        { error: "Invalid email payload", details: parsedInput.error.flatten() },
        { status: 400 }
      );
    }

    // Privacy: raw email body is parsed in-memory and never persisted
    const extracted = await parseInvoiceEmailWithFallback({
      subject: parsedInput.data.subject,
      from: parsedInput.data.from,
      body: parsedInput.data.body,
    });

    let createdInvoice = null;
    if (parsedInput.data.createInvoice) {
      if (!extracted.amount || extracted.amount <= 0) {
        return NextResponse.json(
          {
            error: "Could not extract a positive euro amount from this email.",
            parsed: extracted,
          },
          { status: 422 }
        );
      }

      const dueDate = extracted.dueDate
        ? new Date(`${extracted.dueDate}T00:00:00Z`)
        : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

      if (isDemoMode()) {
        const store = getDemoStore();
        createdInvoice = {
          id: `demo_inv_${Date.now()}`,
          vendor: extracted.vendor,
          invoiceNumber: extracted.invoiceNumber,
          paymentReference: extracted.paymentReference,
          amount: extracted.amount,
          issueDate: extracted.issueDate ? new Date(`${extracted.issueDate}T00:00:00Z`) : null,
          dueDate,
          status: "OPEN" as const,
          reminderLevel: extracted.reminderLevel,
          isDeductible: extracted.isDeductible,
          deductibleYear: extracted.deductibleYear,
          isDental: extracted.isDental,
          gmailMessageId: null,
          notes: extracted.notes,
          paidAt: null,
          paidFromAccountId: null,
          installments: [],
        };
        store.invoices.push(createdInvoice);
        if (createdInvoice.isDeductible && createdInvoice.deductibleYear) {
          syncDemoHealthcareYearStats(createdInvoice.deductibleYear);
        }
        return NextResponse.json({ parsed: extracted, invoice: createdInvoice });
      }

      createdInvoice = await prisma.invoice.create({
        data: {
          vendor: extracted.vendor,
          invoiceNumber: extracted.invoiceNumber,
          paymentReference: extracted.paymentReference,
          amount: extracted.amount,
          issueDate: extracted.issueDate ? new Date(`${extracted.issueDate}T00:00:00Z`) : null,
          dueDate,
          status: "OPEN",
          reminderLevel: extracted.reminderLevel,
          isDeductible: extracted.isDeductible,
          deductibleYear: extracted.deductibleYear,
          isDental: extracted.isDental,
          notes: extracted.notes,
        },
        include: { installments: true },
      });

      if (createdInvoice.isDeductible && createdInvoice.deductibleYear) {
        await syncHealthcareYearStats(prisma, createdInvoice.deductibleYear);
      }
    }

    return NextResponse.json({
      parsed: extracted,
      invoice: createdInvoice,
    });
  } catch (err) {
    console.error("POST /api/invoices/parse-email error:", err);
    return NextResponse.json({ error: "Failed to parse invoice email" }, { status: 500 });
  }
}
