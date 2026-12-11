import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

const transferSchema = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  amount: z.number().positive(),
  note: z.string().max(240).optional(),
  date: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid transfer payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { fromAccountId, toAccountId, note } = parsed.data;
    const amount = roundCents(parsed.data.amount);

    if (fromAccountId === toAccountId) {
      return NextResponse.json(
        { error: "Source and destination accounts must be different." },
        { status: 400 }
      );
    }

    if (isDemoMode()) {
      const store = getDemoStore();
      const fromAcc = store.accounts.find((a) => a.id === fromAccountId);
      const toAcc = store.accounts.find((a) => a.id === toAccountId);
      if (!fromAcc || !toAcc) {
        return NextResponse.json({ error: "Account not found." }, { status: 404 });
      }
      const txDate = parsed.data.date ? new Date(parsed.data.date) : new Date();
      const desc = note?.trim() || `Internal transfer: ${fromAcc.name} → ${toAcc.name}`;
      fromAcc.balance = roundCents(fromAcc.balance - amount);
      fromAcc.lastSyncedAt = txDate;
      toAcc.balance = roundCents(toAcc.balance + amount);
      toAcc.lastSyncedAt = txDate;

      const outTx = {
        id: `demo_tx_out_${Date.now()}`,
        accountId: fromAcc.id,
        externalId: null,
        externalHash: null,
        date: txDate,
        counterparty: toAcc.name,
        description: desc,
        counterpartyIban: null,
        amount: -amount,
        type: (toAcc.type === "TRADE_REPUBLIC_INVEST" ? "INVESTMENT" : "TRANSFER") as
          | "INVESTMENT"
          | "TRANSFER",
        category:
          toAcc.type === "TRADE_REPUBLIC_INVEST" ? "ETF Investment" : "Savings Transfer",
        mutationCode: "GT",
        source: "MANUAL",
        reconciliationStatus: "settled",
        invoiceId: null,
        createdAt: txDate,
      };
      const inTx = {
        id: `demo_tx_in_${Date.now() + 1}`,
        accountId: toAcc.id,
        externalId: null,
        externalHash: null,
        date: txDate,
        counterparty: fromAcc.name,
        description: desc,
        counterpartyIban: null,
        amount,
        type: "TRANSFER" as const,
        category: "Savings Transfer",
        mutationCode: "GT",
        source: "MANUAL",
        reconciliationStatus: "settled",
        invoiceId: null,
        createdAt: txDate,
      };
      store.transactions.unshift(inTx, outTx);

      const ingBal = store.accounts.find((a) => a.type === "ING")?.balance ?? 0;
      const trCashBal =
        store.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH")?.balance ?? 0;
      const trInvestBal =
        store.accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST")?.balance ?? 0;
      const latestSnap = store.snapshots[store.snapshots.length - 1];
      const snapshot = {
        id: `demo_snap_${Date.now()}`,
        date: txDate,
        ingBalance: roundCents(ingBal),
        trCashBalance: roundCents(trCashBal),
        trInvestBalance: roundCents(trInvestBal),
        totalNetWorth: roundCents(ingBal + trCashBal + trInvestBal),
        source: "MANUAL",
        positionsJson: latestSnap?.positionsJson ?? null,
        createdAt: txDate,
      };
      store.snapshots.push(snapshot);

      return NextResponse.json(
        { from: fromAcc, to: toAcc, outTx, inTx, snapshot },
        { status: 201 }
      );
    }

    const [fromAcc, toAcc] = await Promise.all([
      prisma.account.findUnique({ where: { id: fromAccountId } }),
      prisma.account.findUnique({ where: { id: toAccountId } }),
    ]);

    if (!fromAcc || !toAcc) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const txDate = parsed.data.date ? new Date(parsed.data.date) : new Date();
    const desc = note?.trim() || `Internal transfer: ${fromAcc.name} → ${toAcc.name}`;

    const result = await prisma.$transaction(async (client) => {
      const updatedFrom = await client.account.update({
        where: { id: fromAcc.id },
        data: { balance: roundCents(fromAcc.balance - amount), lastSyncedAt: txDate },
      });

      const updatedTo = await client.account.update({
        where: { id: toAcc.id },
        data: { balance: roundCents(toAcc.balance + amount), lastSyncedAt: txDate },
      });

      const outTx = await client.transaction.create({
        data: {
          accountId: fromAcc.id,
          date: txDate,
          counterparty: toAcc.name,
          description: desc,
          amount: -amount,
          type: toAcc.type === "TRADE_REPUBLIC_INVEST" ? "INVESTMENT" : "TRANSFER",
          category:
            toAcc.type === "TRADE_REPUBLIC_INVEST" ? "ETF Investment" : "Savings Transfer",
          source: "MANUAL",
        },
      });

      const inTx = await client.transaction.create({
        data: {
          accountId: toAcc.id,
          date: txDate,
          counterparty: fromAcc.name,
          description: desc,
          amount,
          type: "TRANSFER",
          category: "Savings Transfer",
          source: "MANUAL",
        },
      });

      // Record updated WealthSnapshot so Net Worth & allocation stay in sync
      const allAccs = await client.account.findMany();
      const ingBal = allAccs.find((a) => a.type === "ING")?.balance ?? 0;
      const trCashBal = allAccs.find((a) => a.type === "TRADE_REPUBLIC_CASH")?.balance ?? 0;
      const trInvestBal =
        allAccs.find((a) => a.type === "TRADE_REPUBLIC_INVEST")?.balance ?? 0;
      const latestSnap = await client.wealthSnapshot.findFirst({
        orderBy: { date: "desc" },
      });

      const snapshot = await client.wealthSnapshot.create({
        data: {
          date: txDate,
          ingBalance: roundCents(ingBal),
          trCashBalance: roundCents(trCashBal),
          trInvestBalance: roundCents(trInvestBal),
          totalNetWorth: roundCents(ingBal + trCashBal + trInvestBal),
          source: "MANUAL",
          positionsJson: latestSnap?.positionsJson ?? null,
        },
      });

      return { from: updatedFrom, to: updatedTo, outTx, inTx, snapshot };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error("POST /api/transfers error:", err);
    return NextResponse.json({ error: "Transfer failed" }, { status: 500 });
  }
}
