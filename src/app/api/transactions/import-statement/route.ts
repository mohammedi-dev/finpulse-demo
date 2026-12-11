import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { parseIngCsv } from "@/lib/parsers/ing-csv";
import {
  parseExcelStatement,
  parsePastedStatement,
  parsePdfBankStatement,
  type UniversalStatementResult,
} from "@/lib/parsers/universal-statement";
import {
  reconcileInvoicesWithTransactions,
  reconcilePendingApplePayTransaction,
} from "@/lib/reconcile";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  try {
    const rules = isDemoMode()
      ? getDemoStore().rules
      : await prisma.categorizationRule.findMany();
    let parsed: UniversalStatementResult;
    let previewOnly = false;
    let accountId: string | null = null;

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      previewOnly = formData.get("previewOnly") === "true";
      accountId = (formData.get("accountId") as string) || null;

      if (!file || typeof file !== "object" || !("arrayBuffer" in file)) {
        return NextResponse.json({ error: "Please attach a statement file." }, { status: 400 });
      }

      const f = file as File;
      const lowerName = f.name.toLowerCase();

      if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
        const buf = new Uint8Array(await f.arrayBuffer());
        parsed = parseExcelStatement(buf, rules);
      } else if (lowerName.endsWith(".pdf")) {
        const buf = new Uint8Array(await f.arrayBuffer());
        parsed = await parsePdfBankStatement(buf, rules);
      } else {
        const text = await f.text();
        const csvRes = parseIngCsv(text, rules);
        if (csvRes.transactions.length > 0) {
          parsed = { format: "CSV", ...csvRes };
        } else {
          parsed = parsePastedStatement(text, rules);
        }
      }
    } else {
      const body = (await request.json()) as {
        text?: string;
        previewOnly?: boolean;
        accountId?: string;
      };
      previewOnly = Boolean(body.previewOnly);
      accountId = body.accountId || null;
      parsed = parsePastedStatement(body.text || "", rules);
    }

    if (parsed.transactions.length === 0) {
      return NextResponse.json(
        {
          error:
            parsed.errors[0] ||
            "No valid bank transactions found. Supported formats: ING CSV, Excel (.xlsx/.xls), Bank PDF, or pasted rows.",
          errors: parsed.errors,
        },
        { status: 400 }
      );
    }

    if (isDemoMode()) {
      const store = getDemoStore();
      const targetAccount = accountId
        ? store.accounts.find((a) => a.id === accountId)
        : store.accounts.find((a) => a.type === "ING");
      if (!targetAccount) {
        return NextResponse.json({ error: "Target bank account not found." }, { status: 404 });
      }
      const existingSet = new Set(
        store.transactions.map((t) => t.externalHash).filter(Boolean)
      );
      const seen = new Set<string>();
      const newTxs = [];
      let duplicateCount = 0;
      for (const tx of parsed.transactions) {
        if (existingSet.has(tx.externalHash) || seen.has(tx.externalHash)) {
          duplicateCount++;
          continue;
        }
        seen.add(tx.externalHash);
        newTxs.push(tx);
      }
      if (previewOnly) {
        return NextResponse.json({
          previewOnly: true,
          format: parsed.format,
          totalRows: parsed.transactions.length,
          newCount: newTxs.length,
          duplicateCount,
          errors: parsed.errors,
          sampleRows: newTxs.slice(0, 12),
        });
      }
      const txSource = parsed.format === "CSV" ? "ING_CSV" : `BANK_${parsed.format}`;
      for (const tx of newTxs) {
        store.transactions.unshift({
          id: `demo_tx_${Date.now()}_${store.transactions.length}`,
          accountId: targetAccount.id,
          externalId: null,
          externalHash: tx.externalHash,
          date: tx.date,
          counterparty: tx.counterparty,
          description: tx.description,
          counterpartyIban: tx.counterpartyIban || null,
          amount: tx.amount,
          type: tx.type,
          category: tx.category,
          mutationCode: tx.mutationCode || null,
          source: txSource,
          reconciliationStatus: "settled",
          invoiceId: null,
          createdAt: new Date(),
        });
      }
      return NextResponse.json({
        previewOnly: false,
        format: parsed.format,
        totalRows: parsed.transactions.length,
        importedCount: newTxs.length,
        reconciledApplePay: 0,
        duplicateCount,
        reconciledInvoices: 0,
        errors: parsed.errors,
      });
    }

    const targetAccount = accountId
      ? await prisma.account.findUnique({ where: { id: accountId } })
      : await prisma.account.findFirst({ where: { type: "ING" } });

    if (!targetAccount) {
      return NextResponse.json({ error: "Target bank account not found." }, { status: 404 });
    }

    const hashes = parsed.transactions.map((t) => t.externalHash);
    const existingRows = await prisma.transaction.findMany({
      where: { externalHash: { in: hashes } },
      select: { externalHash: true },
    });
    const existingSet = new Set(existingRows.map((r) => r.externalHash));

    const seen = new Set<string>();
    const newTxs = [];
    let duplicateCount = 0;

    for (const tx of parsed.transactions) {
      if (existingSet.has(tx.externalHash) || seen.has(tx.externalHash)) {
        duplicateCount++;
        continue;
      }
      seen.add(tx.externalHash);
      newTxs.push(tx);
    }

    if (previewOnly) {
      return NextResponse.json({
        previewOnly: true,
        format: parsed.format,
        totalRows: parsed.transactions.length,
        newCount: newTxs.length,
        duplicateCount,
        errors: parsed.errors,
        sampleRows: newTxs.slice(0, 12),
      });
    }

    let importedCount = 0;
    let reconciledApplePay = 0;
    const txSource = parsed.format === "CSV" ? "ING_CSV" : `BANK_${parsed.format}`;

    for (const tx of newTxs) {
      const merged = await reconcilePendingApplePayTransaction(prisma, {
        accountId: targetAccount.id,
        amount: tx.amount,
        date: tx.date,
        counterparty: tx.counterparty,
        description: tx.description,
        counterpartyIban: tx.counterpartyIban,
        category: tx.category,
        type: tx.type,
        mutationCode: tx.mutationCode,
        externalHash: tx.externalHash,
        source: txSource,
      });
      if (merged.reconciled) {
        reconciledApplePay++;
        continue;
      }

      await prisma.transaction.create({
        data: {
          accountId: targetAccount.id,
          externalHash: tx.externalHash,
          date: tx.date,
          counterparty: tx.counterparty,
          description: tx.description,
          counterpartyIban: tx.counterpartyIban,
          amount: tx.amount,
          type: tx.type,
          category: tx.category,
          mutationCode: tx.mutationCode,
          source: txSource,
          reconciliationStatus: "settled",
        },
      });
      importedCount++;
    }

    await prisma.account.update({
      where: { id: targetAccount.id },
      data: { lastSyncedAt: new Date() },
    });

    const reconciliation = await reconcileInvoicesWithTransactions(prisma);

    return NextResponse.json({
      previewOnly: false,
      format: parsed.format,
      totalRows: parsed.transactions.length,
      importedCount,
      reconciledApplePay,
      duplicateCount,
      reconciledInvoices: reconciliation.matchedCount,
      errors: parsed.errors,
    });
  } catch (err) {
    console.error("POST /api/transactions/import-statement error:", err);
    return NextResponse.json({ error: "Failed to import bank statement" }, { status: 500 });
  }
}
