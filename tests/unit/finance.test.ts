import { describe, it, expect } from "vitest";
import {
  calculateTrueAvailableCash,
  calculateNetWorth,
  calculateMonthlyCashFlow,
  calculateDeductibleProgress,
  splitIntoInstallments,
  calculateGoalMetrics,
  build12MonthForecast,
  deduplicateSnapshotsByDay,
  reconcileEtfPositions,
  calculateCompoundGrowth,
  calculateVakantiegeldBonus,
  buildUpcomingCashflowTimeline,
  computeMonthlyInOutSeries,
  computeLedgerCashflowSummary,
  computePeriodSpendComparison,
  calculateSafeToSpendDaily,
  isInternalTransfer,
  generateFinancialInsights,
  calculateBudgetEnvelopes,
} from "@/lib/finance";
import {
  DEFAULT_DUTCH_RULES,
  extractMerchantPrefix,
  computeBatchCategorizationPlan,
} from "@/lib/categorization";
import { calculateZorgtoeslagGuard } from "@/lib/dutch-tax";
import { parseFlexibleNumber, formatTrackedEtfLabel } from "@/lib/format";

describe("Financial Calculations Engine", () => {
  it("computes true available cash after open invoices and unpaid installments", () => {
    const res = calculateTrueAvailableCash(250, 997, [
      { amount: 124.0, status: "OPEN" },
      { amount: 269.36, status: "OPEN" },
      { amount: 50.0, status: "PAID" },
    ]);

    expect(res.grossCash).toBe(1247);
    expect(res.unpaidBillsTotal).toBe(393.36);
    expect(res.trueAvailableCash).toBe(853.64);
  });

  it("handles payment plan invoices by summing only unpaid installments", () => {
    const res = calculateTrueAvailableCash(300, 700, [
      {
        amount: 300,
        status: "PAYMENT_PLAN",
        installments: [
          { amount: 100, status: "PAID", dueDate: "2026-12-01" },
          { amount: 100, status: "PENDING", dueDate: "2027-01-01" },
          { amount: 100, status: "PENDING", dueDate: "2027-02-01" },
        ],
      },
    ]);

    expect(res.grossCash).toBe(1000);
    expect(res.unpaidBillsTotal).toBe(200);
    expect(res.trueAvailableCash).toBe(800);
  });

  it("computes net worth and delta vs previous snapshot", () => {
    const nw = calculateNetWorth(250, 997, 840, 1889.5);
    expect(nw.totalNetWorth).toBe(2087);
    expect(nw.delta).toBe(197.5);
    expect(nw.deltaPct).toBeCloseTo(10.45, 1);
  });

  it("calculates monthly free cash flow separating variable income and sinking funds", () => {
    const cf = calculateMonthlyCashFlow(
      [
        { kind: "INCOME", amount: 535.9, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "INCOME", amount: 130.0, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "INCOME", amount: 500.0, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "INCOME", amount: 0, isVariable: true, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "EXPENSE", amount: 299.33, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,9,10,11,12" },
        { kind: "EXPENSE", amount: 167.75, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "EXPENSE", amount: 25.0, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "EXPENSE", amount: 6.99, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "EXPENSE", amount: 5.0, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "EXPENSE", amount: 4.34, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
      ],
      33.33
    );

    expect(cf.fixedIncome).toBe(1165.9);
    expect(cf.fixedExpenses).toBe(508.41);
    expect(cf.sinkingFunds).toBe(33.33);
    expect(cf.freeCashFlow).toBe(624.16);
  });

  it("computes Dutch FBTO deductible and dental progress accurately", () => {
    const hc2026 = calculateDeductibleProgress({
      year: 2026,
      deductibleLimit: 385,
      deductibleUsed: 115.64,
      deductiblePending: 269.36,
      deductibleReserved: 0,
      monthlyReserveTarget: 32.08,
      dentalLimit: 0,
      dentalUsed: 0,
      dentalCoveragePct: 75,
    });

    expect(hc2026.totalCommitted).toBe(385);
    expect(hc2026.remaining).toBe(0);
    expect(hc2026.totalPct).toBe(100);

    const hc2027 = calculateDeductibleProgress({
      year: 2027,
      deductibleLimit: 400,
      deductibleUsed: 100,
      deductiblePending: 50,
      deductibleReserved: 66.66,
      monthlyReserveTarget: 33.33,
      dentalLimit: 250,
      dentalUsed: 75,
      dentalCoveragePct: 75,
    });

    expect(hc2027.remaining).toBe(250);
    expect(hc2027.usedPct).toBe(25);
    expect(hc2027.pendingPct).toBe(12.5);
    expect(hc2027.dentalRemaining).toBe(175);
    expect(hc2027.dentalPct).toBe(30);
  });

  it("splits invoices into 3 and 5 monthly installments with exact cent conservation", () => {
    const plan3 = splitIntoInstallments(269.36, 3, "2026-12-23T00:00:00Z");
    expect(plan3).toHaveLength(3);
    const sum3 = Math.round(plan3.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    expect(sum3).toBe(269.36);
    expect(plan3[0].dueDate.toISOString().slice(0, 10)).toBe("2026-12-23");
    expect(plan3[1].dueDate.toISOString().slice(0, 10)).toBe("2027-01-23");
    expect(plan3[2].dueDate.toISOString().slice(0, 10)).toBe("2027-02-23");

    const plan5 = splitIntoInstallments(124.0, 5, "2026-12-16T00:00:00Z");
    expect(plan5).toHaveLength(5);
    const sum5 = Math.round(plan5.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    expect(sum5).toBe(124.0);
  });

  it("computes goal metrics and 12-month forecast with summer tuition break", () => {
    const goal = calculateGoalMetrics(
      {
        id: "g1",
        name: "Summer Travel Fund",
        targetAmount: 2500,
        currentAmount: 603.64,
        deadline: "2027-07-01T00:00:00Z",
      },
      624.16,
      new Date("2026-12-09T00:00:00Z")
    );
    expect(goal.remaining).toBe(1896.36);
    expect(goal.status).toBe("ON_TRACK");

    // €0.00 goals must show NOT_STARTED, never ON_TRACK
    const notStarted = calculateGoalMetrics(
      {
        id: "g2",
        name: "2027 Eigen Risico Buffer",
        targetAmount: 400,
        currentAmount: 0,
        deadline: "2027-12-01T00:00:00Z",
      },
      624.16,
      new Date("2026-12-09T00:00:00Z")
    );
    expect(notStarted.status).toBe("NOT_STARTED");

    const behindPace = calculateGoalMetrics(
      {
        id: "g3",
        name: "Urgent Goal",
        targetAmount: 3000,
        currentAmount: 200,
        deadline: "2027-02-01T00:00:00Z",
      },
      400,
      new Date("2026-12-09T00:00:00Z")
    );
    expect(behindPace.status).toBe("BEHIND_PACE");

    const funded = calculateGoalMetrics(
      {
        id: "g4",
        name: "Funded Buffer",
        targetAmount: 400,
        currentAmount: 400,
        deadline: "2027-12-01T00:00:00Z",
      },
      624.16,
      new Date("2026-12-09T00:00:00Z")
    );
    expect(funded.status).toBe("FUNDED");

    const forecast = build12MonthForecast({
      startingNetCash: 853.64,
      recurringItems: [
        { kind: "INCOME", name: "DUO", amount: 535.9, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "INCOME", name: "AH", amount: 630.0, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
        { kind: "EXPENSE", name: "University Tuition (Collegegeld)", category: "Education", amount: 299.33, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,9,10,11,12" },
        { kind: "EXPENSE", name: "FBTO", category: "Healthcare", amount: 168.75, isVariable: false, active: true, activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12" },
      ],
      pendingInstallments: [
        { amount: 89.79, dueDate: "2027-01-23T00:00:00Z", status: "PENDING" },
      ],
      deductibleSinkingFund: 33.33,
      extraVariableIncome: 150,
      discretionarySpending: 100,
      excludeSummerTuition: true,
      targetTripBudget: 2500,
      targetTripMonth: 7,
      year: 2027,
    });

    expect(forecast.months).toHaveLength(12);
    // July should exclude tuition (only FBTO 168.75)
    expect(forecast.months[6].fixedExpenses).toBe(168.75);
    // January should include the pending installment
    expect(forecast.months[0].installmentsDue).toBe(89.79);
    expect(forecast.targetReachedMonth).not.toBeNull();
    expect(forecast.canAffordByTripMonth).toBe(true);
  });

  it("deduplicates same-day WealthSnapshots and produces clean unique chart labels", () => {
    const deduped = deduplicateSnapshotsByDay([
      { id: "1", date: "2026-09-30T20:00:00Z", totalNetWorth: 1433.4 },
      { id: "2", date: "2026-10-31T20:00:00Z", totalNetWorth: 1710.1 },
      { id: "3", date: "2026-12-09T09:00:00Z", totalNetWorth: 2087.0 },
      { id: "4", date: "2026-12-09T14:00:00Z", totalNetWorth: 2150.0 },
    ]);

    expect(deduped).toHaveLength(3);
    expect(deduped[2].id).toBe("4"); // latest on Dec 9 wins
    expect(deduped[0].chartLabel).toBe("Sep '26");
    expect(deduped[2].chartLabel).toBe("09 Dec");
  });

  it("reconciles ETF positions to match Trade Republic Investments and adds Market Drift when needed", () => {
    const exact = reconcileEtfPositions(
      [
        { name: "Vanguard All-World", value: 612 },
        { name: "iShares S&P 500", value: 228 },
      ],
      840
    );
    expect(exact.drift).toBe(0);
    expect(exact.rows).toHaveLength(2);

    const drifted = reconcileEtfPositions(
      [
        { name: "Vanguard All-World", value: 612 },
        { name: "iShares S&P 500", value: 228 },
      ],
      865
    );
    expect(drifted.drift).toBe(25);
    expect(drifted.rows).toHaveLength(3);
    expect(drifted.rows[2].name).toBe("Unallocated / Market Drift");
    expect(drifted.rows[2].value).toBe(25);
  });

  it("computes Dutch 8% Vakantiegeld bonus in May and ETF compound growth", () => {
    const bonus = calculateVakantiegeldBonus([
      {
        kind: "INCOME",
        name: "Albert Heijn B.V.",
        category: "Salary",
        amount: 500,
        isVariable: false,
        active: true,
        activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      },
      {
        kind: "INCOME",
        name: "DUO",
        category: "Student Grant",
        amount: 535.9,
        isVariable: false,
        active: true,
        activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      },
    ]);
    expect(bonus).toBe(480);

    const growth = calculateCompoundGrowth({
      startingBalance: 840,
      monthlyContribution: 150,
      annualReturnPct: 7,
      years: 10,
    });
    expect(growth.totalContributed).toBe(18840);
    expect(growth.finalValue).toBeGreaterThan(27000);
    expect(parseFlexibleNumber("1.025,50")).toBe(1025.5);
    expect(parseFlexibleNumber("168,75")).toBe(168.75);
  });

  it("projects 30-day ING checking runway, overdraft risk & smart insights", () => {
    const runway = buildUpcomingCashflowTimeline({
      ingBalance: 100,
      trCashBalance: 997,
      recurringItems: [
        {
          id: "ah",
          name: "Albert Heijn B.V.",
          kind: "INCOME",
          amount: 500,
          isVariable: false,
          active: true,
          activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
        },
        {
          id: "tuition",
          name: "University Tuition (Collegegeld)",
          kind: "EXPENSE",
          amount: 299.33,
          isVariable: false,
          active: true,
          activeMonths: "1,2,3,4,5,6,9,10,11,12",
        },
      ],
      invoices: [
        {
          id: "inv1",
          vendor: "Infomedics",
          amount: 180,
          status: "OPEN",
          reminderLevel: "FIRST",
          dueDate: "2026-12-12T00:00:00Z",
        },
      ],
      referenceDate: new Date("2026-12-09T00:00:00Z"),
      horizonDays: 30,
    });

    expect(runway.overdraftRisk).toBe(true);
    expect(runway.lowestIngBalance).toBe(-80); // 100 - 180 on Dec 12 before AH lands Dec 15
    expect(runway.recommendedTransferFromTr).toBe(105); // 80 + 25 buffer

    const series = computeMonthlyInOutSeries([
      { date: "2026-10-15T00:00:00Z", amount: 1000, type: "INCOME" },
      { date: "2026-10-20T00:00:00Z", amount: -600, type: "EXPENSE" },
    ]);
    expect(series).toHaveLength(1);
    expect(series[0].savingsRatePct).toBe(40);

    const insights = generateFinancialInsights({
      ingBalance: 100,
      trCashBalance: 997,
      fixedIncome: 1165.9,
      freeCashFlow: 624.16,
      openInvoices: [
        {
          id: "inv1",
          vendor: "Infomedics",
          amount: 124,
          dueDate: "2026-12-16T00:00:00Z",
          reminderLevel: "FIRST",
        },
      ],
      overdraftRisk: true,
      recommendedTransferFromTr: 105,
      lowestDate: "2026-12-12",
      hc2027Reserved: 0,
      hc2027Limit: 400,
    });
    expect(insights.length).toBeGreaterThanOrEqual(2);
    expect(insights[0].severity).toBe("warning");
  });

  it("evaluates Dutch Zorgtoeslag & student tax thresholds and monthly budget envelopes", () => {
    const safe = calculateZorgtoeslagGuard({
      salariedMonthlyIncome: 500,
      extraVariableMonthlyIncome: 150,
      includeVakantiegeld: true,
    });
    expect(safe.taxableToetsingsinkomen).toBe(8280); // 6000 + 480 + 1800
    expect(safe.status).toBe("SAFE_FULL_ALLOWANCE");
    expect(safe.estimatedAnnualClawback).toBe(0);

    const high = calculateZorgtoeslagGuard({
      salariedMonthlyIncome: 2500,
      extraVariableMonthlyIncome: 500,
      includeVakantiegeld: true,
    });
    expect(high.status).toBe("PHASE_OUT_RISK");
    expect(high.estimatedAnnualClawback).toBeGreaterThan(0);

    const budget = calculateBudgetEnvelopes(
      [
        { id: "b1", category: "Groceries", monthlyLimit: 150, active: true },
        { id: "b2", category: "Dining", monthlyLimit: 40, active: true },
      ],
      [
        { date: "2026-12-05T00:00:00Z", amount: -30, category: "Groceries", type: "EXPENSE" },
        { date: "2026-12-07T00:00:00Z", amount: -55, category: "Dining", type: "EXPENSE" },
      ],
      new Date("2026-12-09T00:00:00Z")
    );
    expect(budget.envelopes[0].paceStatus).toBe("ON_PACE");
    expect(budget.envelopes[1].paceStatus).toBe("OVER_BUDGET");
  });

  it("excludes internal transfers from Spend, Net Cashflow & Monthly Expense bars", () => {
    expect(isInternalTransfer({ type: "TRANSFER", category: "Savings Transfer" })).toBe(true);
    expect(isInternalTransfer({ type: "EXPENSE", category: "Savings Transfer" })).toBe(true);
    expect(isInternalTransfer({ type: "EXPENSE", category: "Transfers / Tikkie" })).toBe(false);

    const summary = computeLedgerCashflowSummary([
      { amount: 500, type: "INCOME", category: "Salary" },
      { amount: -606, type: "TRANSFER", category: "Savings Transfer" }, // Trade Republic transfer
      { amount: -45.5, type: "EXPENSE", category: "Groceries" },
      { amount: -15, type: "EXPENSE", category: "Transfers / Tikkie" },
    ]);

    expect(summary.inflow).toBe(500);
    expect(summary.spend).toBe(60.5);
    expect(summary.savedTransferred).toBe(606);
    expect(summary.netCashflow).toBe(439.5);

    const series = computeMonthlyInOutSeries([
      { date: "2026-11-15T00:00:00Z", amount: 1000, type: "INCOME", category: "Salary" },
      { date: "2026-11-20T00:00:00Z", amount: -300, type: "EXPENSE", category: "Groceries" },
      { date: "2026-12-10T00:00:00Z", amount: 1000, type: "INCOME", category: "Salary" },
      { date: "2026-12-11T00:00:00Z", amount: -606, type: "EXPENSE", category: "Savings Transfer" },
      { date: "2026-12-12T00:00:00Z", amount: -150, type: "EXPENSE", category: "Dining" },
    ]);
    expect(series).toHaveLength(2);
    expect(series[1].expenses).toBe(150);
    expect(series[1].savedTransferred).toBe(606);
    expect(series[1].net).toBe(850);

    const delta = computePeriodSpendComparison(series, "2026-12");
    expect(delta?.deltaPct).toBe(-50);
    expect(delta?.previousShortLabel).toBe("Nov");
  });

  it("applies Dutch merchant rules, extracts prefixes & formats ETF singular/plural labels", () => {
    expect(formatTrackedEtfLabel(0)).toBe("0 tracked ETFs");
    expect(formatTrackedEtfLabel(1)).toBe("1 tracked ETF");
    expect(formatTrackedEtfLabel(2)).toBe("2 tracked ETFs");

    expect(extractMerchantPrefix("Campus Foodcourt 1140")).toBe("Campus Foodcourt");
    expect(extractMerchantPrefix("Supermarkt Centrum 120")).toBe("Supermarkt Centrum");
    expect(extractMerchantPrefix("J. Jansen via Tikkie")).toBe("via Tikkie");

    const plan = computeBatchCategorizationPlan(
      [
        { id: "1", counterparty: "J. de Vries via Tikkie", description: "Lunch", amount: -12.5, category: "Uncategorized", type: "EXPENSE" },
        { id: "2", counterparty: "Campus Cafe", description: "Coffee", amount: -3.2, category: "Uncategorized", type: "EXPENSE" },
        { id: "3", counterparty: "MGP*Vinted", description: "Jacket", amount: -28.0, category: "Uncategorized", type: "EXPENSE" },
        { id: "4", counterparty: "Kruidvat 0421", description: "Shampoo", amount: -8.99, category: "Uncategorized", type: "EXPENSE" },
        { id: "5", counterparty: "NS Reizigers", description: "Centrum - Zuid", amount: -4.8, category: "Uncategorized", type: "EXPENSE" },
        { id: "6", counterparty: "Already Done", description: "Note", amount: -10, category: "Dining", type: "EXPENSE" },
      ],
      [],
      { onlyUncategorized: true, includeDefaultDutchRules: true }
    );

    expect(DEFAULT_DUTCH_RULES.length).toBeGreaterThanOrEqual(20);
    expect(plan.matches.map((m) => [m.id, m.nextCategory])).toEqual([
      ["1", "Transfers / Tikkie"],
      ["2", "Dining"],
      ["3", "Shopping"],
      ["4", "Personal Care"],
      ["5", "Transport"],
    ]);
  });

  it("calculates Safe-to-Spend Daily pulse across healthy, tight & over-pace budgets", () => {
    const healthy = calculateSafeToSpendDaily({
      monthlyDiscretionaryBudget: 620,
      spentThisMonth: 120,
      referenceDate: new Date("2026-12-12T10:00:00Z"), // 20 days remaining (Dec 12..31)
    });
    expect(healthy.daysRemaining).toBe(20);
    expect(healthy.remainingBudget).toBe(500);
    expect(healthy.dailyAmount).toBe(25);
    expect(healthy.status).toBe("HEALTHY");

    const overPace = calculateSafeToSpendDaily({
      monthlyDiscretionaryBudget: 200,
      spentThisMonth: 245,
      referenceDate: new Date("2026-12-31T10:00:00Z"),
    });
    expect(overPace.daysRemaining).toBe(1);
    expect(overPace.remainingBudget).toBe(-45);
    expect(overPace.status).toBe("OVER_PACE");
  });
});
