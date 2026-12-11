import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";

export function enrichPositions<
  T extends {
    id: string;
    isin: string | null;
    ticker: string | null;
    name: string;
    assetType: string;
    quantity: number;
    avgEntryPrice: number;
    currentPrice: number;
    dailyChangePct: number;
    targetWeightPct: number;
    lastQuotedAt: Date | null;
    notes: string | null;
  }
>(rows: T[]) {
  const totalMarketValue = roundCents(
    rows.reduce((sum, p) => sum + p.quantity * (p.currentPrice || p.avgEntryPrice), 0)
  );
  const totalCostBasis = roundCents(
    rows.reduce((sum, p) => sum + p.quantity * p.avgEntryPrice, 0)
  );
  const totalPnl = roundCents(totalMarketValue - totalCostBasis);
  const totalPnlPct =
    totalCostBasis > 0 ? roundCents((totalPnl / totalCostBasis) * 100) : 0;

  const positions = rows.map((p) => {
    const unitLive = p.currentPrice > 0 ? p.currentPrice : p.avgEntryPrice;
    const costBasis = roundCents(p.quantity * p.avgEntryPrice);
    const marketValue = roundCents(p.quantity * unitLive);
    const unrealizedPnl = roundCents(marketValue - costBasis);
    const unrealizedPnlPct =
      costBasis > 0 ? roundCents((unrealizedPnl / costBasis) * 100) : 0;
    const actualWeightPct =
      totalMarketValue > 0 ? roundCents((marketValue / totalMarketValue) * 100) : 0;

    return {
      ...p,
      value: marketValue,
      costBasis,
      marketValue,
      unrealizedPnl,
      unrealizedPnlPct,
      actualWeightPct,
    };
  });

  return {
    positions,
    summary: {
      totalCostBasis,
      totalMarketValue,
      totalPnl,
      totalPnlPct,
    },
  };
}

export async function syncInvestmentsFromPositions() {
  const rows = await prisma.portfolioPosition.findMany({ orderBy: { createdAt: "asc" } });
  const enriched = enrichPositions(rows);
  const totalInvest = enriched.summary.totalMarketValue;

  const accounts = await prisma.account.findMany();
  const ingAcc = accounts.find((a) => a.type === "ING");
  const trCashAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
  const trInvestAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");
  const now = new Date();

  if (trInvestAcc) {
    await prisma.account.update({
      where: { id: trInvestAcc.id },
      data: { balance: totalInvest, lastSyncedAt: now },
    });
  }

  const ingBal = roundCents(ingAcc?.balance ?? 0);
  const trCashBal = roundCents(trCashAcc?.balance ?? 0);

  await prisma.wealthSnapshot.create({
    data: {
      date: now,
      ingBalance: ingBal,
      trCashBalance: trCashBal,
      trInvestBalance: totalInvest,
      totalNetWorth: roundCents(ingBal + trCashBal + totalInvest),
      source: "MANUAL",
      positionsJson: JSON.stringify(
        enriched.positions.map((p) => ({
          isin: p.isin || undefined,
          name: p.name,
          quantity: p.quantity,
          value: p.marketValue,
        }))
      ),
    },
  });

  return enriched;
}
