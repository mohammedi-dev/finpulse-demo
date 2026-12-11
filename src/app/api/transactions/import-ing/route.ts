import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseIngCsv } from "@/lib/parsers/ing-csv";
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
    let csvText = "";
    let previewOnly = false;
    let accountId: string | null = null;

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      previewOnly = formData.get("previewOnly") === "true";
      accountId = (formData.get("accountId") as string) || null;
      if (file && typeof file === "object" && "text" in file) {
        csvText = await (file as File).text();
      } else if (typeof formData.get("csvText") === "string") {
        csvText = formData.get("csvText") as string;
      }
    } else {
      const body = (await request.json()) as {
        csvText?: string;
        previewOnly?: boolean;
        accountId?: string;
      };
      csvText = body.csvText || "";
      previewOnly = Boolean(body.previewOnly);
      accountId = body.accountId || null;
    }

    if (!csvText.trim()) {
      return NextResponse.json({ error: "No CSV content provided." }, { status: 400 });
    }

    if (isDemoMode()) {
      const store = getDemoStore();
      const { transactions, errors } = parseIngCsv(csvText, store.rules);
      if (transactions.length === 0) {
        return NextResponse.json(
          { error: errors[0] || "No valid ING rows found in CSV.", errors },
          { status: 400 }
        );
      }
      const targetAccount = accountId
        ? store.accounts.find((a) => a.id === accountId)
        : store.accounts.find((a) => a.type === "ING");
      if (!targetAccount) {
        return NextResponse.json({ error: "ING checking account not found." }, { status: 404 });
      }
      const existingSet = new Set(
        store.transactions.map((t) => t.externalHash).filter(Boolean)
      );
      const seenInFile = new Set<string>();
      const newTxs = [];
      let duplicateCount = 0;
      for (const tx of transactions) {
        if (existingSet.has(tx.externalHash) || seenInFile.has(tx.externalHash)) {
          duplicateCount++;
          continue;
        }
        seenInFile.add(tx.externalHash);
        newTxs.push(tx);
      }
      if (previewOnly) {
        return NextResponse.json({
          previewOnly: true,
          totalRows: transactions.length,
          newCount: newTxs.length,
          duplicateCount,
          errors,
          sampleRows: newTxs.slice(0, 10),
        });
      }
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
          source: "ING_CSV",
          reconciliationStatus: "settled",
          invoiceId: null,
          createdAt: new Date(),
        });
      }
      return NextResponse.json({
        previewOnly: false,
        totalRows: transactions.length,
        importedCount: newTxs.length,
        reconciledApplePay: 0,
        duplicateCount,
        reconciledInvoices: 0,
        errors,
      });
    }

    const rules = await prisma.categorizationRule.findMany();
    const { transactions, errors } = parseIngCsv(csvText, rules);

    if (transactions.length === 0) {
      return NextResponse.json(
        { error: errors[0] || "No valid ING rows found in CSV.", errors },
        { status: 400 }
      );
    }

    const targetAccount = accountId
      ? await prisma.account.findUnique({ where: { id: accountId } })
      : await prisma.account.findFirst({ where: { type: "ING" } });

    if (!targetAccount) {
      return NextResponse.json({ error: "ING checking account not found." }, { status: 404 });
    }

    const hashes = transactions.map((t) => t.externalHash);
    const existingRows = await prisma.transaction.findMany({
      where: { externalHash: { in: hashes } },
      select: { externalHash: true },
    });
    const existingSet = new Set(existingRows.map((r) => r.externalHash));

    // Also deduplicate within the CSV itself
    const seenInFile = new Set<string>();
    const newTxs = [];
    let duplicateCount = 0;

    for (const tx of transactions) {
      if (existingSet.has(tx.externalHash) || seenInFile.has(tx.externalHash)) {
        duplicateCount++;
        continue;
      }
      seenInFile.add(tx.externalHash);
      newTxs.push(tx);
    }

    if (previewOnly) {
      return NextResponse.json({
        previewOnly: true,
        totalRows: transactions.length,
        newCount: newTxs.length,
        duplicateCount,
        errors,
        sampleRows: newTxs.slice(0, 10),
      });
    }

    let importedCount = 0;
    let reconciledApplePay = 0;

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
        source: "ING_CSV",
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
          source: "ING_CSV",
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
      totalRows: transactions.length,
      importedCount,
      reconciledApplePay,
      duplicateCount,
      reconciledInvoices: reconciliation.matchedCount,
      errors,
    });
  } catch (err) {
    console.error("POST /api/transactions/import-ing error:", err);
    return NextResponse.json({ error: "Failed to import ING CSV" }, { status: 500 });
  }
}
