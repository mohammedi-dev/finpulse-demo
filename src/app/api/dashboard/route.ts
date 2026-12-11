import { requireApiAuth } from "@/lib/api-auth";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildUpcomingCashflowTimeline,
  calculateDeductibleProgress,
  calculateGoalMetrics,
  calculateMonthlyCashFlow,
  calculateNetWorth,
  calculateSafeToSpendDaily,
  calculateTrueAvailableCash,
  deduplicateSnapshotsByDay,
  generateFinancialInsights,
  isInternalTransfer,
  roundCents,
} from "@/lib/finance";
import { enrichPositions } from "@/lib/portfolio";
import { getSyncHealthStatus } from "@/lib/sync-engine";
import { isDemoMode } from "@/lib/demo-mode";
import { buildDemoDashboard } from "@/lib/demo-data";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json(buildDemoDashboard());
  }
  try {
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const startOfNextMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
    );

    const [
      accounts,
      invoices,
      recurringItems,
      healthcareYears,
      goals,
      snapshots,
      positions,
      syncHealth,
      currentMonthTxs,
    ] = await Promise.all([
      prisma.account.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.invoice.findMany({
        include: { installments: { orderBy: { installmentNumber: "asc" } } },
        orderBy: { dueDate: "asc" },
      }),
      prisma.recurringItem.findMany({ orderBy: [{ kind: "asc" }, { amount: "desc" }] }),
      prisma.healthcareYear.findMany({ orderBy: { year: "asc" } }),
      prisma.savingsGoal.findMany({ orderBy: { priority: "asc" } }),
      prisma.wealthSnapshot.findMany({ orderBy: { date: "asc" } }),
      prisma.portfolioPosition.findMany({ orderBy: { createdAt: "asc" } }),
      getSyncHealthStatus(prisma),
      prisma.transaction.findMany({
        where: { date: { gte: startOfMonth, lt: startOfNextMonth } },
        select: { amount: true, type: true, category: true },
      }),
    ]);

    const ingAccount = accounts.find((a) => a.type === "ING");
    const trCashAccount = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    const trInvestAccount = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");

    const ingBalance = ingAccount?.balance ?? 0;
    const trCashBalance = trCashAccount?.balance ?? 0;
    const trInvestBalance = trInvestAccount?.balance ?? 0;

    const cashSummary = calculateTrueAvailableCash(ingBalance, trCashBalance, invoices);

    const dailySnapshots = deduplicateSnapshotsByDay(snapshots);
    const prevSnapshot =
      dailySnapshots.length >= 2
        ? dailySnapshots[dailySnapshots.length - 2]
        : dailySnapshots[0] ?? null;
    const earliestSnapshot = dailySnapshots[0] ?? null;
    const netWorth = calculateNetWorth(
      ingBalance,
      trCashBalance,
      trInvestBalance,
      prevSnapshot?.totalNetWorth ?? null
    );
    const portfolioSummary = enrichPositions(positions).summary;
    const historicalGrowth = calculateNetWorth(
      ingBalance,
      trCashBalance,
      trInvestBalance,
      earliestSnapshot?.totalNetWorth ?? null
    );

    const hc2027 = healthcareYears.find((h) => h.year === 2027);
    const reserveTarget = hc2027?.monthlyReserveTarget ?? 33.33;
    const cashFlow = calculateMonthlyCashFlow(recurringItems, reserveTarget);

    const fixedExpenseCategories = new Set(
      recurringItems
        .filter((r) => r.active && r.kind === "EXPENSE")
        .map((r) => r.category.toLowerCase())
    );
    const spentThisMonth = roundCents(
      currentMonthTxs.reduce((sum, tx) => {
        if (tx.amount >= 0 || isInternalTransfer(tx)) return sum;
        if (fixedExpenseCategories.has(tx.category.toLowerCase())) return sum;
        return sum + Math.abs(tx.amount);
      }, 0)
    );
    const safeToSpend = calculateSafeToSpendDaily({
      monthlyDiscretionaryBudget: cashFlow.freeCashFlow,
      spentThisMonth,
      referenceDate: now,
    });

    const openInvoices = invoices.filter((i) => i.status !== "PAID");
    const mostUrgentInvoice = openInvoices[0] ?? null;

    const healthcareProgress = healthcareYears.map((y) => calculateDeductibleProgress(y));
    const goalSummaries = goals.map((g) => ({
      ...g,
      metrics: calculateGoalMetrics(g, cashFlow.freeCashFlow),
    }));

    const runway = buildUpcomingCashflowTimeline({
      ingBalance,
      trCashBalance,
      recurringItems,
      invoices,
      horizonDays: 30,
    });

    const insights = generateFinancialInsights({
      ingBalance,
      trCashBalance,
      fixedIncome: cashFlow.fixedIncome,
      freeCashFlow: cashFlow.freeCashFlow,
      openInvoices,
      overdraftRisk: runway.overdraftRisk,
      recommendedTransferFromTr: runway.recommendedTransferFromTr,
      lowestDate: runway.lowestDate,
      hc2027Reserved: hc2027?.deductibleReserved ?? 0,
      hc2027Limit: hc2027?.deductibleLimit ?? 400,
    });

    return NextResponse.json({
      accounts,
      kpis: {
        ...cashSummary,
        ...netWorth,
        historicalDelta: historicalGrowth.delta,
        historicalDeltaPct: historicalGrowth.deltaPct,
        portfolioPnl: portfolioSummary.totalPnl,
        portfolioPnlPct: portfolioSummary.totalPnlPct,
        monthlyFreeCashFlow: cashFlow.freeCashFlow,
        openBillsTotal: cashSummary.unpaidBillsTotal,
        openBillsCount: openInvoices.length,
        mostUrgentInvoice,
      },
      cashFlow,
      safeToSpend,
      recurringItems,
      invoices,
      healthcareYears: healthcareProgress,
      goals: goalSummaries,
      snapshots,
      runway,
      insights,
      syncHealth,
    });
  } catch (err) {
    console.error("Dashboard API error:", err);
    return NextResponse.json(
      { error: "Failed to load dashboard data" },
      { status: 500 }
    );
  }
}
