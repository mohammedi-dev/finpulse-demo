import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parsePdfInvoiceBuffer } from "@/lib/parsers/pdf-invoice";
import { syncHealthcareYearStats } from "@/lib/reconcile";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore, syncDemoHealthcareYearStats } from "@/lib/demo-data";

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const createInvoice = formData.get("createInvoice") === "true";

    if (!file || typeof file !== "object" || !("arrayBuffer" in file)) {
      return NextResponse.json({ error: "Please attach a PDF file." }, { status: 400 });
    }

    const pdfFile = file as File;
    const arrBuf = await pdfFile.arrayBuffer();
    const uint8 = new Uint8Array(arrBuf);

    if (uint8.byteLength === 0 || uint8.byteLength > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: "PDF must be between 1 byte and 10 MB." },
        { status: 400 }
      );
    }

    const { parsed, pageCount } = await parsePdfInvoiceBuffer(uint8, pdfFile.name);

    let createdInvoice = null;
    if (createInvoice) {
      if (!parsed.amount || parsed.amount <= 0) {
        return NextResponse.json(
          { error: "Could not extract a positive euro amount from this PDF.", parsed },
          { status: 422 }
        );
      }
      const dueDate = parsed.dueDate
        ? new Date(`${parsed.dueDate}T00:00:00Z`)
        : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

      if (isDemoMode()) {
        const store = getDemoStore();
        createdInvoice = {
          id: `demo_inv_${Date.now()}`,
          vendor: parsed.vendor,
          invoiceNumber: parsed.invoiceNumber,
          paymentReference: parsed.paymentReference,
          amount: parsed.amount,
          issueDate: parsed.issueDate ? new Date(`${parsed.issueDate}T00:00:00Z`) : null,
          dueDate,
          status: "OPEN" as const,
          reminderLevel: parsed.reminderLevel,
          isDeductible: parsed.isDeductible,
          deductibleYear: parsed.deductibleYear,
          isDental: parsed.isDental,
          gmailMessageId: null,
          notes: parsed.notes || `Extracted from PDF (${pageCount}p)`,
          paidAt: null,
          paidFromAccountId: null,
          installments: [],
        };
        store.invoices.push(createdInvoice);
        if (createdInvoice.isDeductible && createdInvoice.deductibleYear) {
          syncDemoHealthcareYearStats(createdInvoice.deductibleYear);
        }
        return NextResponse.json({ parsed, pageCount, invoice: createdInvoice });
      }

      createdInvoice = await prisma.invoice.create({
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
          notes: parsed.notes || `Extracted from PDF (${pageCount}p)`,
        },
        include: { installments: true },
      });

      if (createdInvoice.isDeductible && createdInvoice.deductibleYear) {
        await syncHealthcareYearStats(prisma, createdInvoice.deductibleYear);
      }
    }

    return NextResponse.json({
      parsed,
      pageCount,
      invoice: createdInvoice,
    });
  } catch (err) {
    console.error("POST /api/invoices/parse-pdf error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to parse PDF invoice" },
      { status: 422 }
    );
  }
}
