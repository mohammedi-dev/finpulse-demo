import { formatCompactMonth, formatDayMonth } from "./format";

export interface InvoiceLike {
  amount: number;
  status: string;
  dueDate?: Date | string;
  installments?: Array<{
    amount: number;
    status: string;
    dueDate: Date | string;
  }>;
}

export interface RecurringItemLike {
  kind: string; // INCOME | EXPENSE
  amount: number;
  isVariable: boolean;
  active: boolean;
  activeMonths: string;
  category?: string;
  name?: string;
}

export interface HealthcareYearLike {
  year: number;
  deductibleLimit: number;
  deductibleUsed: number;
  deductiblePending: number;
  deductibleReserved: number;
  monthlyReserveTarget: number;
  dentalLimit: number;
  dentalUsed: number;
  dentalCoveragePct: number;
}

export interface SavingsGoalLike {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: Date | string;
}

export interface EtfPositionLike {
  isin?: string;
  name: string;
  quantity?: number;
  value: number;
  isDrift?: boolean;
}

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates True Available Cash:
 * (ING Checking + Trade Republic Cash) - Unpaid Open Invoices (including unpaid installments).
 */
export function calculateTrueAvailableCash(
  ingBalance: number,
  trCashBalance: number,
  invoices: InvoiceLike[]
) {
  const grossCash = roundCents(ingBalance + trCashBalance);
  let unpaidBillsTotal = 0;

  for (const inv of invoices) {
    if (inv.status === "OPEN") {
      unpaidBillsTotal += inv.amount;
    } else if (inv.status === "PAYMENT_PLAN") {
      if (inv.installments && inv.installments.length > 0) {
        for (const inst of inv.installments) {
          if (inst.status !== "PAID") {
            unpaidBillsTotal += inst.amount;
          }
        }
      } else {
        unpaidBillsTotal += inv.amount;
      }
    }
  }

  unpaidBillsTotal = roundCents(unpaidBillsTotal);
  const trueAvailableCash = roundCents(grossCash - unpaidBillsTotal);

  return {
    grossCash,
    unpaidBillsTotal,
    trueAvailableCash,
  };
}

export function calculateNetWorth(
  ingBalance: number,
  trCashBalance: number,
  trInvestBalance: number,
  previousNetWorth?: number | null
) {
  const totalNetWorth = roundCents(ingBalance + trCashBalance + trInvestBalance);
  const prev = previousNetWorth ?? totalNetWorth;
  const delta = roundCents(totalNetWorth - prev);
  const deltaPct = prev > 0 ? roundCents((delta / prev) * 100) : 0;

  return {
    ingBalance: roundCents(ingBalance),
    trCashBalance: roundCents(trCashBalance),
    trInvestBalance: roundCents(trInvestBalance),
    totalNetWorth,
    delta,
    deltaPct,
  };
}

export function parseActiveMonths(activeMonths: string): Set<number> {
  const set = new Set<number>();
  for (const part of activeMonths.split(",")) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n >= 1 && n <= 12) {
      set.add(n);
    }
  }
  return set;
}

export function calculateMonthlyCashFlow(
  items: RecurringItemLike[],
  deductibleMonthlyReserve = 33.33,
  monthNumber?: number
) {
  let fixedIncome = 0;
  let variableIncome = 0;
  let fixedExpenses = 0;

  for (const item of items) {
    if (!item.active) continue;
    if (monthNumber !== undefined) {
      const months = parseActiveMonths(item.activeMonths);
      if (!months.has(monthNumber)) continue;
    }
    if (item.kind === "INCOME") {
      if (item.isVariable) {
        variableIncome += item.amount;
      } else {
        fixedIncome += item.amount;
      }
    } else if (item.kind === "EXPENSE") {
      fixedExpenses += item.amount;
    }
  }

  fixedIncome = roundCents(fixedIncome);
  variableIncome = roundCents(variableIncome);
  fixedExpenses = roundCents(fixedExpenses);
  const sinkingFunds = roundCents(deductibleMonthlyReserve);
  const totalIncome = roundCents(fixedIncome + variableIncome);
  const freeCashFlow = roundCents(totalIncome - fixedExpenses - sinkingFunds);

  return {
    fixedIncome,
    variableIncome,
    totalIncome,
    fixedExpenses,
    sinkingFunds,
    freeCashFlow,
  };
}

export function calculateDeductibleProgress(config: HealthcareYearLike) {
  const limit = Math.max(0, roundCents(config.deductibleLimit));
  const used = Math.max(0, roundCents(config.deductibleUsed));
  const pending = Math.max(0, roundCents(config.deductiblePending));
  const reserved = Math.max(0, roundCents(config.deductibleReserved));
  const totalCommitted = roundCents(used + pending);
  const remaining = roundCents(Math.max(0, limit - totalCommitted));

  const usedPct = limit > 0 ? Math.min(100, roundCents((used / limit) * 100)) : 0;
  const pendingPct =
    limit > 0 ? Math.min(100 - usedPct, roundCents((pending / limit) * 100)) : 0;
  const totalPct = Math.min(100, roundCents(usedPct + pendingPct));

  const dentalLimit = Math.max(0, roundCents(config.dentalLimit));
  const dentalUsed = Math.max(0, roundCents(config.dentalUsed));
  const dentalRemaining = roundCents(Math.max(0, dentalLimit - dentalUsed));
  const dentalPct =
    dentalLimit > 0 ? Math.min(100, roundCents((dentalUsed / dentalLimit) * 100)) : 0;

  return {
    year: config.year,
    limit,
    used,
    pending,
    reserved,
    totalCommitted,
    remaining,
    usedPct,
    pendingPct,
    totalPct,
    monthlyReserveTarget: roundCents(config.monthlyReserveTarget),
    dentalLimit,
    dentalUsed,
    dentalRemaining,
    dentalPct,
    dentalCoveragePct: config.dentalCoveragePct,
  };
}

export interface InstallmentPlanItem {
  installmentNumber: number;
  amount: number;
  dueDate: Date;
}

/**
 * Splits an invoice amount into N (e.g. 3 or 5) monthly installments with exact cent conservation.
 */
export function splitIntoInstallments(
  totalAmount: number,
  count: number,
  firstDueDate: Date | string
): InstallmentPlanItem[] {
  if (!Number.isInteger(count) || count < 2 || count > 12) {
    throw new Error("Installment count must be an integer between 2 and 12.");
  }
  if (totalAmount <= 0) {
    throw new Error("Total amount must be positive.");
  }

  const start =
    typeof firstDueDate === "string"
      ? new Date(firstDueDate)
      : new Date(firstDueDate.getTime());
  const totalCents = Math.round(totalAmount * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseCents * count;

  const schedule: InstallmentPlanItem[] = [];
  for (let i = 0; i < count; i++) {
    const cents = baseCents + (i < remainderCents ? 1 : 0);
    const due = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, start.getUTCDate())
    );
    schedule.push({
      installmentNumber: i + 1,
      amount: cents / 100,
      dueDate: due,
    });
  }
  return schedule;
}

export type GoalPaceStatus = "FUNDED" | "ON_TRACK" | "BEHIND_PACE" | "NOT_STARTED";

export function calculateGoalMetrics(
  goal: SavingsGoalLike,
  monthlyFreeCashFlow: number,
  referenceDate: Date = new Date()
) {
  const deadline = typeof goal.deadline === "string" ? new Date(goal.deadline) : goal.deadline;
  const remaining = roundCents(Math.max(0, goal.targetAmount - goal.currentAmount));
  const progressPct =
    goal.targetAmount > 0
      ? Math.min(100, roundCents((goal.currentAmount / goal.targetAmount) * 100))
      : 100;

  const msDiff = deadline.getTime() - referenceDate.getTime();
  const daysRemaining = Math.max(0, Math.ceil(msDiff / (1000 * 60 * 60 * 24)));
  const monthsRemaining = Math.max(1, Math.ceil(daysRemaining / 30.4375));
  const requiredPerMonth = remaining > 0 ? roundCents(remaining / monthsRemaining) : 0;

  let status: GoalPaceStatus = "ON_TRACK";
  if (remaining <= 0) {
    status = "FUNDED";
  } else if (goal.currentAmount <= 0) {
    status = "NOT_STARTED";
  } else if (monthlyFreeCashFlow < requiredPerMonth || daysRemaining === 0) {
    status = "BEHIND_PACE";
  }

  return {
    progressPct,
    remaining,
    daysRemaining,
    monthsRemaining,
    requiredPerMonth,
    status,
  };
}

/**
 * Deduplicates WealthSnapshot entries by UTC calendar day (keeping the latest snapshot per day)
 * and produces clean, non-duplicate X-axis tick labels (e.g., "Sep '26", "Oct '26", "09 Dec").
 */
export function deduplicateSnapshotsByDay<
  T extends { date: Date | string; createdAt?: Date | string }
>(snapshots: T[]): Array<T & { chartLabel: string; dayKey: string }> {
  const sorted = [...snapshots].sort((a, b) => {
    const tA = new Date(a.date).getTime();
    const tB = new Date(b.date).getTime();
    if (tA !== tB) return tA - tB;
    const cA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const cB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return cA - cB;
  });

  const byDay = new Map<string, T>();
  for (const snap of sorted) {
    const d = new Date(snap.date);
    if (Number.isNaN(d.getTime())) continue;
    const dayKey = d.toISOString().slice(0, 10);
    byDay.set(dayKey, snap); // latest entry for that calendar day wins
  }

  const deduped = Array.from(byDay.entries()).map(([dayKey, snap]) => ({
    ...snap,
    dayKey,
  }));

  // Count how many points fall in each YYYY-MM month so duplicate months switch to "DD MMM"
  const monthCounts = new Map<string, number>();
  for (const item of deduped) {
    const ym = item.dayKey.slice(0, 7);
    monthCounts.set(ym, (monthCounts.get(ym) ?? 0) + 1);
  }

  return deduped.map((item, idx) => {
    const ym = item.dayKey.slice(0, 7);
    const isLast = idx === deduped.length - 1;
    const multipleInMonth = (monthCounts.get(ym) ?? 0) > 1;
    const d = new Date(item.date);
    const isMonthEnd = d.getUTCDate() >= 28;
    const chartLabel =
      multipleInMonth || (isLast && !isMonthEnd)
        ? formatDayMonth(d)
        : formatCompactMonth(d);
    return { ...item, chartLabel };
  });
}

/**
 * Reconciles tracked ETF positions against Trade Republic Investments balance so their sum
 * always equals investmentsBalance. Adds an "Unallocated / Market Drift" row if there is a gap.
 */
export function reconcileEtfPositions(
  positions: EtfPositionLike[],
  investmentsBalance: number
): { rows: EtfPositionLike[]; total: number; drift: number } {
  const clean = positions.filter((p) => !p.isDrift);
  const trackedSum = roundCents(clean.reduce((s, p) => s + p.value, 0));
  const target = roundCents(investmentsBalance);
  const drift = roundCents(target - trackedSum);

  const rows: EtfPositionLike[] = [...clean];
  if (Math.abs(drift) >= 0.01) {
    rows.push({
      name: "Unallocated / Market Drift",
      value: drift,
      isDrift: true,
    });
  }

  return {
    rows,
    total: target,
    drift,
  };
}

/**
 * Calculates monthly-compounded ETF growth over N years.
 */
export function calculateCompoundGrowth(params: {
  startingBalance: number;
  monthlyContribution: number;
  annualReturnPct: number;
  years: number;
}) {
  const monthlyRate = params.annualReturnPct / 100 / 12;
  let balance = Math.max(0, params.startingBalance);
  let contributed = Math.max(0, params.startingBalance);

  const points: Array<{
    year: number;
    label: string;
    contributed: number;
    growth: number;
    total: number;
  }> = [
    {
      year: 0,
      label: "Now",
      contributed: roundCents(contributed),
      growth: 0,
      total: roundCents(balance),
    },
  ];

  for (let y = 1; y <= params.years; y++) {
    for (let m = 0; m < 12; m++) {
      balance = balance * (1 + monthlyRate) + params.monthlyContribution;
      contributed += params.monthlyContribution;
    }
    const roundedTotal = roundCents(balance);
    const roundedContrib = roundCents(contributed);
    points.push({
      year: y,
      label: `Yr ${y}`,
      contributed: roundedContrib,
      growth: roundCents(Math.max(0, roundedTotal - roundedContrib)),
      total: roundedTotal,
    });
  }

  const finalPoint = points[points.length - 1];
  return {
    points,
    finalValue: finalPoint.total,
    totalContributed: finalPoint.contributed,
    totalGrowth: finalPoint.growth,
  };
}

export interface ForecastSecondEvent {
  enabled: boolean;
  label: string;
  amount: number;
  month: number; // 1..12
}

export interface ForecastInput {
  startingNetCash: number;
  recurringItems: RecurringItemLike[];
  pendingInstallments: Array<{ amount: number; dueDate: Date | string; status: string }>;
  deductibleSinkingFund: number;
  extraVariableIncome: number; // Side income slider (€0–€500/mo)
  discretionarySpending: number; // Monthly discretionary spending (€0–€400/mo)
  excludeSummerTuition: boolean; // Exclude Jul/Aug tuition
  includeVakantiegeld?: boolean; // Dutch 8% holiday pay boost in May
  targetTripBudget: number; // default €2,500
  targetTripMonth: number; // 1-12, default 7 (July 2027)
  secondExpenseEvent?: ForecastSecondEvent;
  year?: number; // default 2027
}

export interface ForecastMonthPoint {
  month: number; // 1..12
  label: string; // "Jan 2027"
  income: number;
  vakantiegeldBonus: number;
  fixedCosts: number; // Non-tuition fixed expenses
  tuitionExpense: number; // HBO tuition
  fixedExpenses: number; // fixedCosts + tuitionExpense
  installmentsDue: number;
  sinkingFund: number;
  discretionary: number;
  netMonthlyFlow: number;
  endingCash: number;
  endingCashAfterTrip: number;
  tripExpenseApplied: number;
  secondEventApplied: number;
  reachedTarget: boolean;
}

/**
 * Estimates Dutch 8% Vakantiegeld (holiday allowance paid in May) from salaried recurring items.
 */
export function calculateVakantiegeldBonus(recurringItems: RecurringItemLike[]): number {
  const salariedMonthly = recurringItems
    .filter(
      (i) =>
        i.active &&
        i.kind === "INCOME" &&
        !i.isVariable &&
        ((i.category?.toLowerCase().includes("salary") ?? false) ||
          (i.name?.toLowerCase().includes("albert heijn") ?? false))
    )
    .reduce((sum, i) => sum + i.amount, 0);

  return roundCents(salariedMonthly * 12 * 0.08);
}

export function build12MonthForecast(input: ForecastInput) {
  const year = input.year ?? 2027;
  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  const vakantiegeldAmount = input.includeVakantiegeld
    ? calculateVakantiegeldBonus(input.recurringItems)
    : 0;

  let runningCash = roundCents(input.startingNetCash);
  let runningCashWithTrip = roundCents(input.startingNetCash);
  let targetReachedMonth: string | null = null;
  let postTripBuffer = runningCash;

  const months: ForecastMonthPoint[] = [];

  for (let m = 1; m <= 12; m++) {
    const label = `${monthNames[m - 1]} ${year}`;

    let income = 0;
    let fixedCosts = 0;
    let tuitionExpense = 0;

    for (const item of input.recurringItems) {
      if (!item.active) continue;
      const activeSet = parseActiveMonths(item.activeMonths);
      const isTuition =
        item.kind === "EXPENSE" &&
        ((item.category?.toLowerCase().includes("education") ?? false) ||
          (item.name?.toLowerCase().includes("collegegeld") ?? false));

      if (isTuition && input.excludeSummerTuition && (m === 7 || m === 8)) {
        continue;
      }
      if (!isTuition && !activeSet.has(m)) {
        continue;
      }

      if (item.kind === "INCOME") {
        if (!item.isVariable) {
          income += item.amount;
        }
      } else if (item.kind === "EXPENSE") {
        if (isTuition) {
          tuitionExpense += item.amount;
        } else {
          fixedCosts += item.amount;
        }
      }
    }

    const vakantiegeldBonus = m === 5 ? vakantiegeldAmount : 0;
    income = roundCents(income + input.extraVariableIncome + vakantiegeldBonus);
    fixedCosts = roundCents(fixedCosts);
    tuitionExpense = roundCents(tuitionExpense);
    const fixedExpenses = roundCents(fixedCosts + tuitionExpense);

    let installmentsDue = 0;
    for (const inst of input.pendingInstallments) {
      if (inst.status === "PAID") continue;
      const d = typeof inst.dueDate === "string" ? new Date(inst.dueDate) : inst.dueDate;
      if (d.getUTCFullYear() === year && d.getUTCMonth() + 1 === m) {
        installmentsDue += inst.amount;
      }
    }
    installmentsDue = roundCents(installmentsDue);

    const sinkingFund = roundCents(input.deductibleSinkingFund);
    const discretionary = roundCents(input.discretionarySpending);
    const netMonthlyFlow = roundCents(
      income - fixedExpenses - installmentsDue - sinkingFund - discretionary
    );

    runningCash = roundCents(runningCash + netMonthlyFlow);
    runningCashWithTrip = roundCents(runningCashWithTrip + netMonthlyFlow);

    const reachedTarget = runningCash >= input.targetTripBudget;
    if (reachedTarget && targetReachedMonth === null) {
      targetReachedMonth = label;
    }

    let tripExpenseApplied = 0;
    if (m === input.targetTripMonth) {
      tripExpenseApplied = roundCents(input.targetTripBudget);
      runningCashWithTrip = roundCents(runningCashWithTrip - tripExpenseApplied);
      postTripBuffer = runningCashWithTrip;
    }

    let secondEventApplied = 0;
    if (
      input.secondExpenseEvent?.enabled &&
      input.secondExpenseEvent.amount > 0 &&
      m === input.secondExpenseEvent.month
    ) {
      secondEventApplied = roundCents(input.secondExpenseEvent.amount);
      runningCashWithTrip = roundCents(runningCashWithTrip - secondEventApplied);
    }

    months.push({
      month: m,
      label,
      income,
      vakantiegeldBonus,
      fixedCosts,
      tuitionExpense,
      fixedExpenses,
      installmentsDue,
      sinkingFund,
      discretionary,
      netMonthlyFlow,
      endingCash: runningCash,
      endingCashAfterTrip: runningCashWithTrip,
      tripExpenseApplied,
      secondEventApplied,
      reachedTarget,
    });
  }

  return {
    year,
    months,
    vakantiegeldAmount,
    targetReachedMonth,
    postTripBuffer: roundCents(postTripBuffer),
    yearEndCashBeforeTrip: runningCash,
    yearEndCashAfterTrip: runningCashWithTrip,
    canAffordByTripMonth:
      (months.find((x) => x.month === input.targetTripMonth)?.endingCash ?? 0) >=
      input.targetTripBudget,
  };
}

export interface RunwayEvent {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  kind: "INCOME" | "RECURRING_EXPENSE" | "INVOICE" | "INSTALLMENT";
  amount: number; // positive for credit, negative for debit
  projectedIngBalance: number;
  urgent?: boolean;
}

/**
 * Projects ING Checking cash flow over the next 30 days by combining typical Dutch recurring
 * paydays/debits (AH 15th, Zorgtoeslag 20th, DUO 24th, Collegegeld 25th, FBTO 1st, etc.)
 * with open invoices & pending installments. Detects exact shortfall to avoid overdraft.
 */
export function buildUpcomingCashflowTimeline(params: {
  ingBalance: number;
  trCashBalance: number;
  recurringItems: Array<RecurringItemLike & { id?: string }>;
  invoices: Array<
    InvoiceLike & {
      id: string;
      vendor: string;
      reminderLevel?: string;
      dueDate: Date | string;
    }
  >;
  referenceDate?: Date;
  horizonDays?: number;
}) {
  const ref = params.referenceDate ?? new Date();
  const horizonDays = params.horizonDays ?? 30;
  const startUtc = new Date(
    Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate())
  );
  const endUtc = new Date(startUtc.getTime() + horizonDays * 24 * 60 * 60 * 1000);

  const rawEvents: Array<Omit<RunwayEvent, "projectedIngBalance">> = [];

  // Map typical Dutch payment day-of-month by name/category
  function inferDayOfMonth(name: string, kind: string): number {
    const n = name.toLowerCase();
    if (n.includes("fbto")) return 1;
    if (n.includes("basic-fit")) return 2;
    if (n.includes("spotify")) return 4;
    if (n.includes("gemini")) return 5;
    if (n.includes("odido")) return 10;
    if (n.includes("albert heijn")) return 15;
    if (n.includes("zorgtoeslag") || n.includes("belastingdienst")) return 20;
    if (n.includes("duo")) return 24;
    if (n.includes("collegegeld") || n.includes("hbo")) return 25;
    return kind === "INCOME" ? 24 : 1;
  }

  // Generate recurring events falling inside [startUtc, endUtc]
  const candidateMonths = [
    { year: startUtc.getUTCFullYear(), month: startUtc.getUTCMonth() + 1 },
    {
      year:
        startUtc.getUTCMonth() === 11
          ? startUtc.getUTCFullYear() + 1
          : startUtc.getUTCFullYear(),
      month: startUtc.getUTCMonth() === 11 ? 1 : startUtc.getUTCMonth() + 2,
    },
  ];

  for (const item of params.recurringItems) {
    if (!item.active || item.isVariable || item.amount <= 0) continue;
    const activeMonths = parseActiveMonths(item.activeMonths);
    const dom = inferDayOfMonth(item.name || "", item.kind);

    for (const cm of candidateMonths) {
      if (!activeMonths.has(cm.month)) continue;
      const evDate = new Date(Date.UTC(cm.year, cm.month - 1, dom));
      if (evDate >= startUtc && evDate <= endUtc) {
        const signed = item.kind === "INCOME" ? item.amount : -item.amount;
        rawEvents.push({
          id: `rec-${item.id || item.name}-${cm.year}-${cm.month}`,
          date: evDate.toISOString().slice(0, 10),
          title: item.name || item.category || "Recurring",
          kind: item.kind === "INCOME" ? "INCOME" : "RECURRING_EXPENSE",
          amount: roundCents(signed),
        });
      }
    }
  }

  // Add open invoices & pending installments within horizon (or already overdue)
  for (const inv of params.invoices) {
    if (inv.status === "OPEN") {
      const due = new Date(inv.dueDate);
      if (due <= endUtc) {
        rawEvents.push({
          id: `inv-${inv.id}`,
          date: due.toISOString().slice(0, 10),
          title: `${inv.vendor} Invoice`,
          kind: "INVOICE",
          amount: -roundCents(inv.amount),
          urgent: inv.reminderLevel !== "NONE" || due <= new Date(startUtc.getTime() + 7 * 86400000),
        });
      }
    } else if (inv.status === "PAYMENT_PLAN" && inv.installments) {
      for (const inst of inv.installments) {
        if (inst.status === "PAID") continue;
        const due = new Date(inst.dueDate);
        if (due <= endUtc) {
          rawEvents.push({
            id: `inst-${inv.id}-${due.toISOString().slice(0, 10)}`,
            date: due.toISOString().slice(0, 10),
            title: `${inv.vendor} Installment`,
            kind: "INSTALLMENT",
            amount: -roundCents(inst.amount),
            urgent: due <= new Date(startUtc.getTime() + 7 * 86400000),
          });
        }
      }
    }
  }

  // Sort chronologically; on same day process INCOME before EXPENSE
  rawEvents.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return b.amount - a.amount;
  });

  let runningIng = roundCents(params.ingBalance);
  let lowestIngBalance = runningIng;
  let lowestDate: string | null = null;

  const events: RunwayEvent[] = rawEvents.map((ev) => {
    runningIng = roundCents(runningIng + ev.amount);
    if (runningIng < lowestIngBalance) {
      lowestIngBalance = runningIng;
      lowestDate = ev.date;
    }
    return {
      ...ev,
      projectedIngBalance: runningIng,
    };
  });

  const recommendedTransferFromTr =
    lowestIngBalance < 0 ? roundCents(Math.ceil(Math.abs(lowestIngBalance) + 25)) : 0;

  return {
    startingIngBalance: roundCents(params.ingBalance),
    endingIngBalance: runningIng,
    lowestIngBalance,
    lowestDate,
    overdraftRisk: lowestIngBalance < 0,
    recommendedTransferFromTr: Math.min(
      recommendedTransferFromTr,
      roundCents(Math.max(0, params.trCashBalance))
    ),
    events,
  };
}

export interface MonthlyInOutPoint {
  monthKey: string; // YYYY-MM
  label: string; // Sep '26
  income: number;
  expenses: number;
  savedTransferred: number;
  net: number;
  savingsRatePct: number;
}

const INTERNAL_TRANSFER_CATEGORIES = new Set([
  "savings transfer",
  "internal transfer",
  "etf investment",
]);

/**
 * Returns true when a transaction represents an internal transfer or investment movement
 * (e.g., ING -> Trade Republic Savings Transfer) rather than real external income or spending.
 * Peer-to-peer Tikkie rows ("Transfers / Tikkie") with EXPENSE/INCOME type are NOT internal transfers.
 */
export function isInternalTransfer(tx: {
  type?: string | null;
  category?: string | null;
}): boolean {
  const txType = (tx.type ?? "").trim().toUpperCase();
  if (txType === "TRANSFER" || txType === "INVESTMENT") return true;
  const cat = (tx.category ?? "").trim().toLowerCase();
  return INTERNAL_TRANSFER_CATEGORIES.has(cat);
}

export interface LedgerCashflowSummary {
  inflow: number;
  spend: number;
  savedTransferred: number;
  netCashflow: number;
}

/**
 * Computes true ledger cashflow excluding internal transfers from In/Spend/Net Cashflow
 * while surfacing internal transfers separately under Saved / Transferred.
 */
export function computeLedgerCashflowSummary(
  transactions: Array<{
    amount: number;
    type?: string | null;
    category?: string | null;
  }>
): LedgerCashflowSummary {
  let inflow = 0;
  let spend = 0;
  let savedTransferred = 0;

  for (const tx of transactions) {
    if (isInternalTransfer(tx)) {
      if (tx.amount < 0) {
        savedTransferred += Math.abs(tx.amount);
      }
      continue;
    }
    if (tx.amount > 0) {
      inflow += tx.amount;
    } else if (tx.amount < 0) {
      spend += Math.abs(tx.amount);
    }
  }

  const roundedIn = roundCents(inflow);
  const roundedSpend = roundCents(spend);
  return {
    inflow: roundedIn,
    spend: roundedSpend,
    savedTransferred: roundCents(savedTransferred),
    netCashflow: roundCents(roundedIn - roundedSpend),
  };
}

export function computeMonthlyInOutSeries(
  transactions: Array<{
    date: Date | string;
    amount: number;
    type: string;
    category?: string | null;
  }>
): MonthlyInOutPoint[] {
  const byMonth = new Map<
    string,
    { income: number; expenses: number; savedTransferred: number }
  >();

  for (const tx of transactions) {
    const d = typeof tx.date === "string" ? new Date(tx.date) : tx.date;
    if (Number.isNaN(d.getTime())) continue;
    const key = d.toISOString().slice(0, 7);
    const bucket = byMonth.get(key) ?? {
      income: 0,
      expenses: 0,
      savedTransferred: 0,
    };
    if (isInternalTransfer(tx)) {
      if (tx.amount < 0) {
        bucket.savedTransferred += Math.abs(tx.amount);
      }
    } else if (tx.type === "INCOME" && tx.amount > 0) {
      bucket.income += tx.amount;
    } else if (tx.type === "EXPENSE" && tx.amount < 0) {
      bucket.expenses += Math.abs(tx.amount);
    }
    byMonth.set(key, bucket);
  }

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, val]) => {
      const income = roundCents(val.income);
      const expenses = roundCents(val.expenses);
      const savedTransferred = roundCents(val.savedTransferred);
      const net = roundCents(income - expenses);
      const savingsRatePct = income > 0 ? roundCents((net / income) * 100) : 0;
      const d = new Date(`${monthKey}-15T00:00:00Z`);
      return {
        monthKey,
        label: formatCompactMonth(d),
        income,
        expenses,
        savedTransferred,
        net,
        savingsRatePct,
      };
    });
}

export interface SafeToSpendDailyResult {
  dailyAmount: number;
  remainingBudget: number;
  spentThisMonth: number;
  daysRemaining: number;
  daysInMonth: number;
  status: "HEALTHY" | "TIGHT" | "OVER_PACE";
}

export function calculateSafeToSpendDaily(params: {
  monthlyDiscretionaryBudget: number;
  spentThisMonth: number;
  referenceDate?: Date;
}): SafeToSpendDailyResult {
  const ref = params.referenceDate ?? new Date();
  const year = ref.getUTCFullYear();
  const monthIdx = ref.getUTCMonth();
  const dayOfMonth = ref.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const daysRemaining = Math.max(1, daysInMonth - dayOfMonth + 1);
  const spentThisMonth = roundCents(Math.max(0, params.spentThisMonth));
  const remainingBudget = roundCents(
    params.monthlyDiscretionaryBudget - spentThisMonth
  );
  const dailyAmount = roundCents(remainingBudget / daysRemaining);

  const status: SafeToSpendDailyResult["status"] =
    remainingBudget < 0 ? "OVER_PACE" : dailyAmount < 10 ? "TIGHT" : "HEALTHY";

  return {
    dailyAmount,
    remainingBudget,
    spentThisMonth,
    daysRemaining,
    daysInMonth,
    status,
  };
}

export interface PeriodSpendComparison {
  deltaAmount: number;
  deltaPct: number;
  currentLabel: string;
  previousShortLabel: string;
}

export function computePeriodSpendComparison(
  monthlySeries: MonthlyInOutPoint[],
  selectedMonthKey?: string
): PeriodSpendComparison | null {
  if (monthlySeries.length < 2) return null;
  const idx = selectedMonthKey
    ? monthlySeries.findIndex((m) => m.monthKey === selectedMonthKey)
    : monthlySeries.length - 1;
  if (idx <= 0) return null;
  const current = monthlySeries[idx];
  const prior = monthlySeries[idx - 1];
  if (!current || !prior || prior.expenses <= 0) return null;

  const deltaAmount = roundCents(current.expenses - prior.expenses);
  const deltaPct = Math.round(((current.expenses - prior.expenses) / prior.expenses) * 100);
  const previousShortLabel = prior.label.split(" ")[0] || prior.label;

  return {
    deltaAmount,
    deltaPct,
    currentLabel: current.label,
    previousShortLabel,
  };
}

export interface FinancialInsight {
  id: string;
  severity: "warning" | "info" | "positive";
  title: string;
  detail: string;
  actionHref?: string;
  actionLabel?: string;
}

export function generateFinancialInsights(params: {
  ingBalance: number;
  trCashBalance: number;
  fixedIncome: number;
  freeCashFlow: number;
  openInvoices: Array<{
    id: string;
    vendor: string;
    amount: number;
    dueDate: Date | string;
    reminderLevel: string;
  }>;
  overdraftRisk: boolean;
  recommendedTransferFromTr: number;
  lowestDate: string | null;
  hc2027Reserved: number;
  hc2027Limit: number;
}): FinancialInsight[] {
  const insights: FinancialInsight[] = [];

  // 1. Reminder / Collection risk
  const reminderBill = params.openInvoices.find((i) => i.reminderLevel !== "NONE");
  if (reminderBill) {
    insights.push({
      id: "insight-reminder",
      severity: "warning",
      title: `${reminderBill.vendor} is on ${
        reminderBill.reminderLevel === "FIRST" ? "1st Reminder" : reminderBill.reminderLevel
      }`,
      detail: `Settle €${reminderBill.amount.toFixed(
        2
      )} or split into a payment plan before the deadline to avoid €40 Dutch statutory incassokosten.`,
      actionHref: "/invoices",
      actionLabel: "Handle bill",
    });
  }

  // 2. ING Overdraft warning
  if (params.overdraftRisk && params.recommendedTransferFromTr > 0) {
    insights.push({
      id: "insight-ing-buffer",
      severity: "warning",
      title: `ING Checking dips below €0 around ${params.lowestDate}`,
      detail: `Transfer €${params.recommendedTransferFromTr.toFixed(
        2
      )} from Trade Republic Cash to keep a safe €25+ buffer for upcoming bills.`,
    });
  }

  // 3. Savings Rate highlight
  if (params.fixedIncome > 0) {
    const rate = Math.round((params.freeCashFlow / params.fixedIncome) * 100);
    if (rate >= 25) {
      insights.push({
        id: "insight-savings-rate",
        severity: "positive",
        title: `Strong ${rate}% baseline savings rate`,
        detail: `Even with €0 variable side income, you free up €${params.freeCashFlow.toFixed(
          2
        )}/mo after fixed expenses & deductible reserves.`,
        actionHref: "/forecast",
        actionLabel: "Optimize 2027",
      });
    }
  }

  // 4. 2027 Eigen Risico readiness
  if (params.hc2027Reserved < 33.33 && params.hc2027Limit > 0) {
    insights.push({
      id: "insight-hc-2027",
      severity: "info",
      title: `2027 Eigen Risico buffer is at €${params.hc2027Reserved.toFixed(2)}`,
      detail: `Log your first €33.33 monthly deposit now to stay ahead of the €${params.hc2027Limit.toFixed(
        0
      )} 2027 deductible.`,
    });
  }

  return insights.slice(0, 3);
}

export interface BudgetEnvelopeLike {
  id: string;
  category: string;
  monthlyLimit: number;
  active: boolean;
}

export interface BudgetEnvelopeStatus {
  id: string;
  category: string;
  monthlyLimit: number;
  spent: number;
  remaining: number;
  pctUsed: number;
  monthElapsedPct: number;
  paceStatus: "ON_PACE" | "WATCH" | "OVER_BUDGET";
  active: boolean;
}

/**
 * Computes current-month spending vs. budget envelope caps with calendar pace awareness.
 */
export function calculateBudgetEnvelopes(
  envelopes: BudgetEnvelopeLike[],
  transactions: Array<{ date: Date | string; amount: number; category: string; type: string }>,
  referenceDate: Date = new Date()
): {
  monthKey: string;
  dayOfMonth: number;
  daysInMonth: number;
  monthElapsedPct: number;
  envelopes: BudgetEnvelopeStatus[];
} {
  const year = referenceDate.getUTCFullYear();
  const monthIndex = referenceDate.getUTCMonth(); // 0..11
  const dayOfMonth = referenceDate.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const monthElapsedPct = roundCents((dayOfMonth / daysInMonth) * 100);
  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

  const spendByCat = new Map<string, number>();
  for (const tx of transactions) {
    if (isInternalTransfer(tx)) continue;
    if (tx.type !== "EXPENSE" || tx.amount >= 0) continue;
    const d = typeof tx.date === "string" ? new Date(tx.date) : tx.date;
    if (Number.isNaN(d.getTime())) continue;
    if (d.toISOString().slice(0, 7) !== monthKey) continue;
    const key = tx.category.toLowerCase();
    spendByCat.set(key, (spendByCat.get(key) ?? 0) + Math.abs(tx.amount));
  }

  const statuses: BudgetEnvelopeStatus[] = envelopes.map((env) => {
    const spent = roundCents(spendByCat.get(env.category.toLowerCase()) ?? 0);
    const limit = Math.max(0.01, roundCents(env.monthlyLimit));
    const remaining = roundCents(limit - spent);
    const pctUsed = roundCents((spent / limit) * 100);

    let paceStatus: BudgetEnvelopeStatus["paceStatus"] = "ON_PACE";
    if (spent > limit) {
      paceStatus = "OVER_BUDGET";
    } else if (pctUsed > monthElapsedPct + 15 || pctUsed >= 85) {
      paceStatus = "WATCH";
    }

    return {
      id: env.id,
      category: env.category,
      monthlyLimit: limit,
      spent,
      remaining,
      pctUsed: Math.min(100, pctUsed),
      monthElapsedPct,
      paceStatus,
      active: env.active,
    };
  });

  return {
    monthKey,
    dayOfMonth,
    daysInMonth,
    monthElapsedPct,
    envelopes: statuses,
  };
}
