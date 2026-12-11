import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseTradeRepublicCsv } from "@/lib/parsers/tr-csv";
import { roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    let csvText = "";
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (file && typeof file === "object" && "text" in file) {
        csvText = await (file as File).text();
      } else if (typeof formData.get("csvText") === "string") {
        csvText = formData.get("csvText") as string;
      }
    } else {
      const body = (await request.json()) as { csvText?: string };
      csvText = body.csvText || "";
    }

    if (!csvText.trim()) {
      return NextResponse.json({ error: "No Trade Republic CSV provided." }, { status: 400 });
    }

    const { transactions, latestCashBalance, errors } = parseTradeRepublicCsv(csvText);
    if (transactions.length === 0) {
      return NextResponse.json(
        { error: errors[0] || "No valid Trade Republic rows found.", errors },
        { status: 400 }
      );
    }

    if (isDemoMode()) {
      const store = getDemoStore();
      const ingAcc = store.accounts.find((a) => a.type === "ING");
      const trCashAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
      const trInvestAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");
      if (!trCashAcc) {
        return NextResponse.json({ error: "Trade Republic Cash account not found." }, { status: 404 });
      }
      const existingHashes = new Set(
        store.transactions.map((t) => t.externalHash).filter(Boolean)
      );
      let importedCount = 0;
      let duplicateCount = 0;
      for (const row of transactions) {
        if (existingHashes.has(row.externalHash)) {
          duplicateCount++;
          continue;
        }
        existingHashes.add(row.externalHash);
        store.transactions.unshift({
          id: `demo_tx_${Date.now()}_${store.transactions.length}`,
          accountId: trCashAcc.id,
          externalId: null,
          externalHash: row.externalHash,
          date: row.date,
          counterparty: row.counterparty,
          description: row.description,
          counterpartyIban: null,
          amount: row.amount,
          type: row.type,
          category: row.category,
          mutationCode: null,
          source: "TR_CSV",
          reconciliationStatus: "settled",
          invoiceId: null,
          createdAt: new Date(),
        });
        importedCount++;
      }
      let snapshot = null;
      if (latestCashBalance !== null) {
        const now = new Date();
        trCashAcc.balance = latestCashBalance;
        trCashAcc.lastSyncedAt = now;
        const ingBal = ingAcc?.balance ?? 0;
        const investBal = trInvestAcc?.balance ?? 0;
        snapshot = {
          id: `demo_snap_${Date.now()}`,
          date: now,
          ingBalance: roundCents(ingBal),
          trCashBalance: roundCents(latestCashBalance),
          trInvestBalance: roundCents(investBal),
          totalNetWorth: roundCents(ingBal + latestCashBalance + investBal),
          source: "CSV",
          positionsJson: null,
          createdAt: now,
        };
        store.snapshots.push(snapshot);
      }
      return NextResponse.json({
        importedCount,
        duplicateCount,
        latestCashBalance,
        snapshot,
        errors,
      });
    }

    const accounts = await prisma.account.findMany();
    const ingAcc = accounts.find((a) => a.type === "ING");
    const trCashAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    const trInvestAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");

    if (!trCashAcc) {
      return NextResponse.json({ error: "Trade Republic Cash account not found." }, { status: 404 });
    }

    const existingHashes = new Set(
      (
        await prisma.transaction.findMany({
          where: { externalHash: { in: transactions.map((t) => t.externalHash) } },
          select: { externalHash: true },
        })
      ).map((r) => r.externalHash)
    );

    let importedCount = 0;
    let duplicateCount = 0;

    for (const row of transactions) {
      if (existingHashes.has(row.externalHash)) {
        duplicateCount++;
        continue;
      }
      existingHashes.add(row.externalHash);
      await prisma.transaction.create({
        data: {
          accountId: trCashAcc.id,
          externalHash: row.externalHash,
          date: row.date,
          counterparty: row.counterparty,
          description: row.description,
          amount: row.amount,
          type: row.type,
          category: row.category,
          source: "TR_CSV",
        },
      });
      importedCount++;
    }

    let snapshot = null;
    if (latestCashBalance !== null) {
      const now = new Date();
      await prisma.account.update({
        where: { id: trCashAcc.id },
        data: { balance: latestCashBalance, lastSyncedAt: now },
      });

      const ingBal = ingAcc?.balance ?? 0;
      const investBal = trInvestAcc?.balance ?? 0;
      snapshot = await prisma.wealthSnapshot.create({
        data: {
          date: now,
          ingBalance: roundCents(ingBal),
          trCashBalance: roundCents(latestCashBalance),
          trInvestBalance: roundCents(investBal),
          totalNetWorth: roundCents(ingBal + latestCashBalance + investBal),
          source: "CSV",
        },
      });
    }

    return NextResponse.json({
      importedCount,
      duplicateCount,
      latestCashBalance,
      snapshot,
      errors,
    });
  } catch (err) {
    console.error("POST /api/wealth/import-tr-csv error:", err);
    return NextResponse.json({ error: "Failed to import Trade Republic CSV" }, { status: 500 });
  }
}
