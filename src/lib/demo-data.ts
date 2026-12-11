import crypto from "crypto";
import {
  buildUpcomingCashflowTimeline,
  calculateBudgetEnvelopes,
  calculateDeductibleProgress,
  calculateGoalMetrics,
  calculateMonthlyCashFlow,
  calculateNetWorth,
  calculateSafeToSpendDaily,
  calculateTrueAvailableCash,
  computeMonthlyInOutSeries,
  deduplicateSnapshotsByDay,
  generateFinancialInsights,
  isInternalTransfer,
  roundCents,
} from "@/lib/finance";
import { enrichPositions } from "@/lib/portfolio";
import { formatMonthYear } from "@/lib/format";
import { DEFAULT_GMAIL_QUERY } from "@/lib/integrations/gmail-webhook";

export interface DemoAccount {
  id: string;
  name: string;
  type: "ING" | "TRADE_REPUBLIC_CASH" | "TRADE_REPUBLIC_INVEST";
  iban: string | null;
  currency: string;
  balance: number;
  apy: number;
  lastSyncedAt: Date;
  createdAt: Date;
}

export interface DemoTransaction {
  id: string;
  accountId: string;
  externalId: string | null;
  externalHash: string | null;
  date: Date;
  counterparty: string;
  description: string;
  counterpartyIban: string | null;
  amount: number;
  type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT";
  category: string;
  mutationCode: string | null;
  source: string;
  reconciliationStatus: string;
  invoiceId: string | null;
  createdAt: Date;
}

export interface DemoInstallment {
  id: string;
  invoiceId: string;
  installmentNumber: number;
  amount: number;
  dueDate: Date;
  status: "PENDING" | "PAID";
  paidAt: Date | null;
}

export interface DemoInvoice {
  id: string;
  vendor: string;
  invoiceNumber: string | null;
  paymentReference: string | null;
  amount: number;
  issueDate: Date | null;
  dueDate: Date;
  status: "OPEN" | "PAYMENT_PLAN" | "PAID";
  reminderLevel: "NONE" | "FIRST" | "SECOND" | "COLLECTION";
  isDeductible: boolean;
  deductibleYear: number | null;
  isDental: boolean;
  gmailMessageId: string | null;
  notes: string | null;
  paidAt: Date | null;
  paidFromAccountId: string | null;
  installments: DemoInstallment[];
}

export interface DemoRecurringItem {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  amount: number;
  frequency: "MONTHLY" | "ANNUAL" | "VARIABLE";
  category: string;
  isVariable: boolean;
  activeMonths: string;
  notes: string | null;
  active: boolean;
}

export interface DemoHealthcareYear {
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

export interface DemoSavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: Date;
  priority: number;
  notes: string | null;
}

export interface DemoWealthSnapshot {
  id: string;
  date: Date;
  ingBalance: number;
  trCashBalance: number;
  trInvestBalance: number;
  totalNetWorth: number;
  source: string;
  positionsJson: string | null;
  createdAt: Date;
}

export interface DemoPortfolioPosition {
  id: string;
  isin: string | null;
  ticker: string | null;
  name: string;
  assetType: "ETF" | "STOCK" | "CRYPTO" | "BOND";
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  dailyChangePct: number;
  targetWeightPct: number;
  lastQuotedAt: Date | null;
  notes: string | null;
  createdAt: Date;
}

export interface DemoRule {
  id: string;
  pattern: string;
  category: string;
  type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT" | null;
}

export interface DemoBudgetEnvelope {
  id: string;
  category: string;
  monthlyLimit: number;
  active: boolean;
}

export interface DemoStore {
  accounts: DemoAccount[];
  transactions: DemoTransaction[];
  invoices: DemoInvoice[];
  recurringItems: DemoRecurringItem[];
  healthcareYears: DemoHealthcareYear[];
  goals: DemoSavingsGoal[];
  snapshots: DemoWealthSnapshot[];
  positions: DemoPortfolioPosition[];
  rules: DemoRule[];
  envelopes: DemoBudgetEnvelope[];
  gmailQuery: string;
  gmailWebhookLastSyncedAt: Date;
  gmailWebhookTotalReceived: number;
  trLastSyncedAt: Date;
  ingLastSyncedAt: Date;
  ingConsentExpiresAt: Date;
  applePayLastTapAt: Date;
  lastSyncRun: {
    id: string;
    trigger: string;
    status: string;
    summary: string;
    finishedAt: Date;
  };
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

function monthDate(base: Date, monthOffset: number, day: number, hour = 10): Date {
  const target = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + monthOffset, 1, hour, 0, 0)
  );
  const daysInMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  target.setUTCDate(Math.min(day, daysInMonth));
  return target;
}

function createInitialDemoStore(): DemoStore {
  const now = new Date();
  const ingSynced = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const trSynced = new Date(now.getTime() - 18 * 60 * 60 * 1000);
  const gmailSynced = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  const tapAt = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  const consentExp = addDays(now, 74);

  const accounts: DemoAccount[] = [
    {
      id: "demo_acc_ing",
      name: "ING Betaalrekening",
      type: "ING",
      iban: "NL00DEMO0123456789",
      currency: "EUR",
      balance: 485.4,
      apy: 0,
      lastSyncedAt: ingSynced,
      createdAt: monthDate(now, -5, 1),
    },
    {
      id: "demo_acc_tr_cash",
      name: "Trade Republic Cash",
      type: "TRADE_REPUBLIC_CASH",
      iban: "DE00DEMO0000123456",
      currency: "EUR",
      balance: 1420.0,
      apy: 2.5,
      lastSyncedAt: trSynced,
      createdAt: monthDate(now, -5, 1),
    },
    {
      id: "demo_acc_tr_invest",
      name: "Trade Republic Investments",
      type: "TRADE_REPUBLIC_INVEST",
      iban: null,
      currency: "EUR",
      balance: 1685.2,
      apy: 0,
      lastSyncedAt: trSynced,
      createdAt: monthDate(now, -5, 1),
    },
  ];

  const positions: DemoPortfolioPosition[] = [
    {
      id: "demo_pos_vwce",
      isin: "IE00BK5BQT80",
      ticker: "VWCE.DE",
      name: "Vanguard FTSE All-World UCITS ETF",
      assetType: "ETF",
      quantity: 8.4,
      avgEntryPrice: 119.5,
      currentPrice: 131.4,
      dailyChangePct: 0.46,
      targetWeightPct: 65,
      lastQuotedAt: trSynced,
      notes: "Core global equity monthly savings plan",
      createdAt: monthDate(now, -5, 2),
    },
    {
      id: "demo_pos_sxr8",
      isin: "IE00B5BMR087",
      ticker: "SXR8.DE",
      name: "iShares Core S&P 500 UCITS ETF",
      assetType: "ETF",
      quantity: 1.02,
      avgEntryPrice: 518.0,
      currentPrice: 570.04,
      dailyChangePct: 0.72,
      targetWeightPct: 35,
      lastQuotedAt: trSynced,
      notes: "US large-cap growth allocation",
      createdAt: monthDate(now, -4, 2),
    },
  ];

  const positionsJson = JSON.stringify(
    positions.map((p) => ({
      isin: p.isin ?? undefined,
      name: p.name,
      quantity: p.quantity,
      value: roundCents(p.quantity * p.currentPrice),
    }))
  );

  const snapshots: DemoWealthSnapshot[] = [
    {
      id: "demo_snap_m5",
      date: monthDate(now, -5, 28, 20),
      ingBalance: 290.0,
      trCashBalance: 720.0,
      trInvestBalance: 1140.0,
      totalNetWorth: 2150.0,
      source: "DEMO",
      positionsJson,
      createdAt: monthDate(now, -5, 28, 20),
    },
    {
      id: "demo_snap_m4",
      date: monthDate(now, -4, 28, 20),
      ingBalance: 345.2,
      trCashBalance: 890.0,
      trInvestBalance: 1265.0,
      totalNetWorth: 2500.2,
      source: "DEMO",
      positionsJson,
      createdAt: monthDate(now, -4, 28, 20),
    },
    {
      id: "demo_snap_m3",
      date: monthDate(now, -3, 28, 20),
      ingBalance: 412.8,
      trCashBalance: 1050.0,
      trInvestBalance: 1380.0,
      totalNetWorth: 2842.8,
      source: "DEMO",
      positionsJson,
      createdAt: monthDate(now, -3, 28, 20),
    },
    {
      id: "demo_snap_m2",
      date: monthDate(now, -2, 28, 20),
      ingBalance: 388.5,
      trCashBalance: 1210.0,
      trInvestBalance: 1510.0,
      totalNetWorth: 3108.5,
      source: "DEMO",
      positionsJson,
      createdAt: monthDate(now, -2, 28, 20),
    },
    {
      id: "demo_snap_m1",
      date: monthDate(now, -1, 28, 20),
      ingBalance: 452.1,
      trCashBalance: 1340.0,
      trInvestBalance: 1625.0,
      totalNetWorth: 3417.1,
      source: "DEMO",
      positionsJson,
      createdAt: monthDate(now, -1, 28, 20),
    },
    {
      id: "demo_snap_m0",
      date: ingSynced,
      ingBalance: 485.4,
      trCashBalance: 1420.0,
      trInvestBalance: 1685.2,
      totalNetWorth: 3590.6,
      source: "DEMO",
      positionsJson,
      createdAt: ingSynced,
    },
  ];

  const invoices: DemoInvoice[] = [
    {
      id: "demo_inv_dental",
      vendor: "Infomedics Dental",
      invoiceNumber: "IM-DEMO-2026-412",
      paymentReference: "99000012345001",
      amount: 112.5,
      issueDate: addDays(now, -12),
      dueDate: addDays(now, 5),
      status: "OPEN",
      reminderLevel: "FIRST",
      isDeductible: false,
      deductibleYear: null,
      isDental: true,
      gmailMessageId: "gas_demo_001",
      notes: "Semi-annual dental checkup & hygiene",
      paidAt: null,
      paidFromAccountId: null,
      installments: [],
    },
    {
      id: "demo_inv_health",
      vendor: "Zorgverzekeraar NL",
      invoiceNumber: "ZN-DEMO-2026-884",
      paymentReference: "99000012345002",
      amount: 186.0,
      issueDate: addDays(now, -4),
      dueDate: addDays(now, 14),
      status: "OPEN",
      reminderLevel: "NONE",
      isDeductible: true,
      deductibleYear: 2026,
      isDental: false,
      gmailMessageId: "gas_demo_002",
      notes: "Specialist outpatient consultation (Eigen Risico 2026)",
      paidAt: null,
      paidFromAccountId: null,
      installments: [],
    },
    {
      id: "demo_inv_paid",
      vendor: "Zorgverzekeraar NL",
      invoiceNumber: "ZN-DEMO-2026-501",
      paymentReference: "99000012345003",
      amount: 124.0,
      issueDate: addDays(now, -42),
      dueDate: addDays(now, -18),
      status: "PAID",
      reminderLevel: "NONE",
      isDeductible: true,
      deductibleYear: 2026,
      isDental: false,
      gmailMessageId: "gas_demo_003",
      notes: "Lab diagnostics — settled via ING Checking",
      paidAt: addDays(now, -19),
      paidFromAccountId: "demo_acc_ing",
      installments: [],
    },
  ];

  const recurringItems: DemoRecurringItem[] = [
    {
      id: "demo_rec_duo",
      name: "DUO Studiefinanciering",
      kind: "INCOME",
      amount: 535.9,
      frequency: "MONTHLY",
      category: "Student Grant",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Dutch monthly student grant",
      active: true,
    },
    {
      id: "demo_rec_zorgtoeslag",
      name: "Belastingdienst Zorgtoeslag",
      kind: "INCOME",
      amount: 130.0,
      frequency: "MONTHLY",
      category: "Allowance",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Monthly Dutch healthcare allowance",
      active: true,
    },
    {
      id: "demo_rec_job",
      name: "Part-Time Tech Job",
      kind: "INCOME",
      amount: 720.0,
      frequency: "MONTHLY",
      category: "Salary",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Part-time software support contract",
      active: true,
    },
    {
      id: "demo_rec_side",
      name: "Freelance Side Projects",
      kind: "INCOME",
      amount: 0.0,
      frequency: "VARIABLE",
      category: "Side Income",
      isVariable: true,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Variable tutoring & freelance hours",
      active: true,
    },
    {
      id: "demo_rec_tuition",
      name: "University Tuition (Collegegeld)",
      kind: "EXPENSE",
      amount: 260.0,
      frequency: "MONTHLY",
      category: "Education",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,9,10,11,12",
      notes: "10-term statutory tuition (Sep–Jun)",
      active: true,
    },
    {
      id: "demo_rec_health",
      name: "Zorgverzekeraar NL",
      kind: "EXPENSE",
      amount: 164.5,
      frequency: "MONTHLY",
      category: "Healthcare",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Dutch basisverzekering premium",
      active: true,
    },
    {
      id: "demo_rec_gym",
      name: "CityFit Gym",
      kind: "EXPENSE",
      amount: 24.95,
      frequency: "MONTHLY",
      category: "Fitness",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Monthly gym membership",
      active: true,
    },
    {
      id: "demo_rec_music",
      name: "StreamMusic Student",
      kind: "EXPENSE",
      amount: 6.99,
      frequency: "MONTHLY",
      category: "Subscriptions",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Student streaming plan",
      active: true,
    },
    {
      id: "demo_rec_cloud",
      name: "Cloud Workspace Plan",
      kind: "EXPENSE",
      amount: 5.0,
      frequency: "MONTHLY",
      category: "Subscriptions",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Cloud productivity tools",
      active: true,
    },
    {
      id: "demo_rec_telecom",
      name: "Mobile NL Telecom",
      kind: "EXPENSE",
      amount: 12.5,
      frequency: "MONTHLY",
      category: "Telecom",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "SIM-only mobile plan",
      active: true,
    },
  ];

  const healthcareYears: DemoHealthcareYear[] = [
    {
      year: 2026,
      deductibleLimit: 385.0,
      deductibleUsed: 124.0,
      deductiblePending: 186.0,
      deductibleReserved: 75.0,
      monthlyReserveTarget: 32.08,
      dentalLimit: 0,
      dentalUsed: 0,
      dentalCoveragePct: 75,
    },
    {
      year: 2027,
      deductibleLimit: 400.0,
      deductibleUsed: 0,
      deductiblePending: 0,
      deductibleReserved: 66.66,
      monthlyReserveTarget: 33.33,
      dentalLimit: 250.0,
      dentalUsed: 0,
      dentalCoveragePct: 75,
    },
  ];

  const goals: DemoSavingsGoal[] = [
    {
      id: "demo_goal_travel",
      name: "Summer Travel Fund",
      targetAmount: 2400.0,
      currentAmount: 920.0,
      deadline: new Date("2027-07-01T00:00:00Z"),
      priority: 1,
      notes: "Flights, rail pass & accommodation — July 2027",
    },
    {
      id: "demo_goal_deductible_2027",
      name: "2027 Eigen Risico Buffer",
      targetAmount: 400.0,
      currentAmount: 66.66,
      deadline: new Date("2027-12-01T00:00:00Z"),
      priority: 2,
      notes: "€33.33/mo sinking fund for 2027 mandatory deductible",
    },
    {
      id: "demo_goal_car",
      name: "First Car Reserve",
      targetAmount: 2000.0,
      currentAmount: 450.0,
      deadline: new Date("2027-12-31T00:00:00Z"),
      priority: 3,
      notes: "Emergency cushion + first compact car savings",
    },
  ];

  const rules: DemoRule[] = [
    { id: "demo_rule_1", pattern: "SUPERMARKT CENTRUM", category: "Groceries", type: "EXPENSE" },
    { id: "demo_rule_2", pattern: "CAMPUS CAFE", category: "Dining", type: "EXPENSE" },
    { id: "demo_rule_3", pattern: "OV-CHIPKAART", category: "Transport", type: "EXPENSE" },
    { id: "demo_rule_4", pattern: "PART-TIME TECH JOB", category: "Salary", type: "INCOME" },
    { id: "demo_rule_5", pattern: "DUO", category: "Student Grant", type: "INCOME" },
    { id: "demo_rule_6", pattern: "BELASTINGDIENST", category: "Allowance", type: "INCOME" },
    { id: "demo_rule_7", pattern: "ZORGVERZEKERAAR", category: "Healthcare", type: "EXPENSE" },
    { id: "demo_rule_8", pattern: "INFOMEDICS", category: "Healthcare", type: "EXPENSE" },
    { id: "demo_rule_9", pattern: "TRADE REPUBLIC", category: "Savings Transfer", type: "TRANSFER" },
    { id: "demo_rule_10", pattern: "CITYFIT", category: "Fitness", type: "EXPENSE" },
    { id: "demo_rule_11", pattern: "STREAMMUSIC", category: "Subscriptions", type: "EXPENSE" },
  ];

  const envelopes: DemoBudgetEnvelope[] = [
    { id: "demo_env_groceries", category: "Groceries", monthlyLimit: 180.0, active: true },
    { id: "demo_env_dining", category: "Dining", monthlyLimit: 75.0, active: true },
    { id: "demo_env_transport", category: "Transport", monthlyLimit: 55.0, active: true },
    { id: "demo_env_subs", category: "Subscriptions", monthlyLimit: 25.0, active: true },
  ];

  const transactions: DemoTransaction[] = [];
  let txCounter = 1;
  const pushTx = (tx: Omit<DemoTransaction, "id" | "createdAt" | "externalHash">) => {
    const id = `demo_tx_${String(txCounter++).padStart(3, "0")}`;
    const externalHash = crypto
      .createHash("sha256")
      .update(`demo:${id}:${tx.counterparty}:${tx.amount}`)
      .digest("hex");
    transactions.push({
      ...tx,
      id,
      externalHash,
      createdAt: tx.date,
    });
  };

  // Build 4 months of synthetic history (-3, -2, -1, 0)
  for (const offset of [-3, -2, -1, 0]) {
    const isCurrentMonth = offset === 0;
    const maxDay = isCurrentMonth ? Math.max(1, now.getUTCDate()) : 28;
    const clampDay = (d: number) => Math.min(d, maxDay);

    pushTx({
      accountId: "demo_acc_ing",
      externalId: null,
      date: monthDate(now, offset, clampDay(1), 8),
      counterparty: "Zorgverzekeraar NL",
      description: "Premie basisverzekering",
      counterpartyIban: "NL00DEMO0099887766",
      amount: -164.5,
      type: "EXPENSE",
      category: "Healthcare",
      mutationCode: "IC",
      source: "enable_banking",
      reconciliationStatus: "settled",
      invoiceId: null,
    });

    pushTx({
      accountId: "demo_acc_ing",
      externalId: null,
      date: monthDate(now, offset, clampDay(2), 9),
      counterparty: "CityFit Gym",
      description: "Maandcontributie fitness",
      counterpartyIban: null,
      amount: -24.95,
      type: "EXPENSE",
      category: "Fitness",
      mutationCode: "IC",
      source: "enable_banking",
      reconciliationStatus: "settled",
      invoiceId: null,
    });

    pushTx({
      accountId: "demo_acc_ing",
      externalId: null,
      date: monthDate(now, offset, clampDay(3), 17),
      counterparty: "Supermarkt Centrum",
      description: "Wekelijkse boodschappen",
      counterpartyIban: null,
      amount: offset === 0 ? -42.8 : -(38.5 + Math.abs(offset) * 3.1),
      type: "EXPENSE",
      category: "Groceries",
      mutationCode: "BA",
      source: "enable_banking",
      reconciliationStatus: "settled",
      invoiceId: null,
    });

    pushTx({
      accountId: "demo_acc_ing",
      externalId: null,
      date: monthDate(now, offset, clampDay(4), 12),
      counterparty: "OV-Chipkaart",
      description: "Reiskosten trein & metro",
      counterpartyIban: null,
      amount: offset === 0 ? -18.4 : -(16.2 + Math.abs(offset) * 1.5),
      type: "EXPENSE",
      category: "Transport",
      mutationCode: "BA",
      source: "enable_banking",
      reconciliationStatus: "settled",
      invoiceId: null,
    });

    pushTx({
      accountId: "demo_acc_ing",
      externalId: null,
      date: monthDate(now, offset, clampDay(5), 8),
      counterparty: "StreamMusic Student",
      description: "Monthly student subscription",
      counterpartyIban: null,
      amount: -6.99,
      type: "EXPENSE",
      category: "Subscriptions",
      mutationCode: "IC",
      source: "enable_banking",
      reconciliationStatus: "settled",
      invoiceId: null,
    });

    pushTx({
      accountId: "demo_acc_ing",
      externalId: null,
      date: monthDate(now, offset, clampDay(6), 13),
      counterparty: "Campus Cafe",
      description: "Lunch & koffie op campus",
      counterpartyIban: null,
      amount: offset === 0 ? -11.8 : -(14.5 + Math.abs(offset)),
      type: "EXPENSE",
      category: "Dining",
      mutationCode: "BA",
      source: "enable_banking",
      reconciliationStatus: "settled",
      invoiceId: null,
    });

    if (!isCurrentMonth || now.getUTCDate() >= 8) {
      pushTx({
        accountId: "demo_acc_ing",
        externalId: null,
        date: monthDate(now, offset, clampDay(8), 18),
        counterparty: "Bakkerij Noord",
        description: "Vers brood & ontbijt",
        counterpartyIban: null,
        amount: -9.6,
        type: "EXPENSE",
        category: "Groceries",
        mutationCode: "BA",
        source: "enable_banking",
        reconciliationStatus: "settled",
        invoiceId: null,
      });
    }

    if (!isCurrentMonth) {
      pushTx({
        accountId: "demo_acc_ing",
        externalId: null,
        date: monthDate(now, offset, 15, 9),
        counterparty: "Part-Time Tech Job",
        description: "Salaris parttime support",
        counterpartyIban: "NL00DEMO0055443322",
        amount: 720.0,
        type: "INCOME",
        category: "Salary",
        mutationCode: "OV",
        source: "enable_banking",
        reconciliationStatus: "settled",
        invoiceId: null,
      });

      pushTx({
        accountId: "demo_acc_ing",
        externalId: null,
        date: monthDate(now, offset, 20, 9),
        counterparty: "Belastingdienst Zorgtoeslag",
        description: "Zorgtoeslag voorschot",
        counterpartyIban: "NL00DEMO0011223344",
        amount: 130.0,
        type: "INCOME",
        category: "Allowance",
        mutationCode: "OV",
        source: "enable_banking",
        reconciliationStatus: "settled",
        invoiceId: null,
      });

      pushTx({
        accountId: "demo_acc_ing",
        externalId: null,
        date: monthDate(now, offset, 24, 9),
        counterparty: "DUO Studiefinanciering",
        description: "Maandelijkse studiefinanciering",
        counterpartyIban: "NL00DEMO0011998877",
        amount: 535.9,
        type: "INCOME",
        category: "Student Grant",
        mutationCode: "OV",
        source: "enable_banking",
        reconciliationStatus: "settled",
        invoiceId: null,
      });

      pushTx({
        accountId: "demo_acc_ing",
        externalId: null,
        date: monthDate(now, offset, 25, 8),
        counterparty: "University Tuition",
        description: "Collegegeld termijn",
        counterpartyIban: "NL00DEMO0044332211",
        amount: -260.0,
        type: "EXPENSE",
        category: "Education",
        mutationCode: "IC",
        source: "enable_banking",
        reconciliationStatus: "settled",
        invoiceId: null,
      });

      pushTx({
        accountId: "demo_acc_ing",
        externalId: null,
        date: monthDate(now, offset, 26, 10),
        counterparty: "Trade Republic Savings Transfer",
        description: "Maandelijkse spaaroverboeking",
        counterpartyIban: "DE00DEMO0000123456",
        amount: -250.0,
        type: "TRANSFER",
        category: "Savings Transfer",
        mutationCode: "GT",
        source: "enable_banking",
        reconciliationStatus: "settled",
        invoiceId: null,
      });
    }
  }

  // Current month extra transactions: Apple Pay Pending + Uncategorized + TR Interest + Paid Healthcare
  pushTx({
    accountId: "demo_acc_ing",
    externalId: null,
    date: tapAt,
    counterparty: "Campus Cafe",
    description: "Apple Pay tap (ING Betaalpas)",
    counterpartyIban: null,
    amount: -4.25,
    type: "EXPENSE",
    category: "Dining",
    mutationCode: "BA",
    source: "apple_pay_shortcut",
    reconciliationStatus: "pending_settlement",
    invoiceId: null,
  });

  pushTx({
    accountId: "demo_acc_ing",
    externalId: null,
    date: addDays(now, -2),
    counterparty: "Supermarkt Centrum Express",
    description: "Betaalautomaat avondsnack",
    counterpartyIban: null,
    amount: -14.3,
    type: "EXPENSE",
    category: "Uncategorized",
    mutationCode: "BA",
    source: "enable_banking",
    reconciliationStatus: "settled",
    invoiceId: null,
  });

  pushTx({
    accountId: "demo_acc_ing",
    externalId: null,
    date: addDays(now, -3),
    counterparty: "OV-Chipkaart Reload",
    description: "Automatisch opladen saldo",
    counterpartyIban: null,
    amount: -20.0,
    type: "EXPENSE",
    category: "Uncategorized",
    mutationCode: "IC",
    source: "enable_banking",
    reconciliationStatus: "settled",
    invoiceId: null,
  });

  pushTx({
    accountId: "demo_acc_ing",
    externalId: null,
    date: addDays(now, -19),
    counterparty: "Zorgverzekeraar NL",
    description: "Eigen risico 2026 — factuur voldaan",
    counterpartyIban: "NL00DEMO0099887766",
    amount: -124.0,
    type: "EXPENSE",
    category: "Healthcare",
    mutationCode: "OV",
    source: "INVOICE_PAYMENT",
    reconciliationStatus: "settled",
    invoiceId: "demo_inv_paid",
  });

  pushTx({
    accountId: "demo_acc_tr_cash",
    externalId: null,
    date: monthDate(now, 0, 1, 7),
    counterparty: "Trade Republic Interest",
    description: "Monthly cash interest payout (2.50% APY)",
    counterpartyIban: null,
    amount: 2.95,
    type: "INCOME",
    category: "Interest",
    mutationCode: "OV",
    source: "TR_SYNC",
    reconciliationStatus: "settled",
    invoiceId: null,
  });

  return {
    accounts,
    transactions,
    invoices,
    recurringItems,
    healthcareYears,
    goals,
    snapshots,
    positions,
    rules,
    envelopes,
    gmailQuery: DEFAULT_GMAIL_QUERY,
    gmailWebhookLastSyncedAt: gmailSynced,
    gmailWebhookTotalReceived: 3,
    trLastSyncedAt: trSynced,
    ingLastSyncedAt: ingSynced,
    ingConsentExpiresAt: consentExp,
    applePayLastTapAt: tapAt,
    lastSyncRun: {
      id: "demo_sync_run_1",
      trigger: "CRON",
      status: "SUCCESS",
      summary: "Synced ING (3 new), 2 ETF prices, Gmail (Apps Script Push)",
      finishedAt: ingSynced,
    },
  };
}

const globalForDemo = globalThis as unknown as {
  finpulseDemoStore?: DemoStore;
};

export function getDemoStore(): DemoStore {
  if (!globalForDemo.finpulseDemoStore) {
    globalForDemo.finpulseDemoStore = createInitialDemoStore();
  }
  return globalForDemo.finpulseDemoStore;
}

export function resetDemoStore(): DemoStore {
  globalForDemo.finpulseDemoStore = createInitialDemoStore();
  return globalForDemo.finpulseDemoStore;
}

export function getDemoAccountSummary(acc: DemoAccount) {
  return { id: acc.id, name: acc.name, type: acc.type };
}

export function buildDemoSyncHealth() {
  const store = getDemoStore();
  const ingDaysLeft = Math.max(
    1,
    Math.ceil((store.ingConsentExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  );
  const trDaysSince = Math.max(
    0,
    Math.floor((Date.now() - store.trLastSyncedAt.getTime()) / (1000 * 60 * 60 * 24))
  );
  const latestQuoted = store.positions
    .map((p) => p.lastQuotedAt)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime())[0];

  const lastSyncedAt =
    [
      store.lastSyncRun.finishedAt,
      store.ingLastSyncedAt,
      latestQuoted,
      store.trLastSyncedAt,
      store.applePayLastTapAt,
      store.gmailWebhookLastSyncedAt,
    ]
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? new Date();

  return {
    lastSyncedAt: lastSyncedAt.toISOString(),
    latestRun: {
      id: store.lastSyncRun.id,
      trigger: store.lastSyncRun.trigger,
      status: store.lastSyncRun.status,
      summary: store.lastSyncRun.summary,
      finishedAt: store.lastSyncRun.finishedAt.toISOString(),
    },
    sources: {
      ing: {
        state: "synced",
        daysUntilExpiry: ingDaysLeft,
        lastSyncedAt: store.ingLastSyncedAt.toISOString(),
      },
      etfs: {
        state: store.positions.length > 0 ? "synced" : "unlinked",
        count: store.positions.length,
        lastQuotedAt: latestQuoted?.toISOString() ?? null,
      },
      gmail: {
        state: "synced",
        mode: "apps_script" as const,
        oauthConfigured: false,
        webhookConfigured: true,
        webhookLastSyncedAt: store.gmailWebhookLastSyncedAt.toISOString(),
        webhookTotalReceived: store.gmailWebhookTotalReceived,
        accounts: ["demo@finpulse.app"],
        lastSyncedAt: store.gmailWebhookLastSyncedAt.toISOString(),
      },
      tradeRepublic: {
        state: "synced",
        daysSinceSync: trDaysSince,
        lastSyncedAt: store.trLastSyncedAt.toISOString(),
      },
      applePay: {
        state: "active",
        lastTapAt: store.applePayLastTapAt.toISOString(),
      },
    },
  };
}

export function buildDemoGmailStatus() {
  const store = getDemoStore();
  return {
    provider: "GMAIL",
    mode: "apps_script" as const,
    oauthConfigured: false,
    connected: false,
    webhookConfigured: true,
    status: "CONNECTED",
    query: store.gmailQuery,
    authUrl: null,
    lastSyncedAt: store.gmailWebhookLastSyncedAt.toISOString(),
    webhookLastSyncedAt: store.gmailWebhookLastSyncedAt.toISOString(),
    webhookTotalReceived: store.gmailWebhookTotalReceived,
    lastError: null,
  };
}

export function syncDemoHealthcareYearStats(year: number) {
  const store = getDemoStore();
  const hc = store.healthcareYears.find((y) => y.year === year);
  if (!hc) return;

  const yearInvoices = store.invoices.filter(
    (inv) => inv.isDeductible && inv.deductibleYear === year
  );
  let used = 0;
  let pending = 0;
  for (const inv of yearInvoices) {
    if (inv.status === "PAID") {
      used += inv.amount;
    } else if (inv.status === "PAYMENT_PLAN" && inv.installments.length > 0) {
      for (const inst of inv.installments) {
        if (inst.status === "PAID") used += inst.amount;
        else pending += inst.amount;
      }
    } else {
      pending += inv.amount;
    }
  }
  hc.deductibleUsed = roundCents(Math.min(hc.deductibleLimit, used));
  hc.deductiblePending = roundCents(
    Math.min(Math.max(0, hc.deductibleLimit - hc.deductibleUsed), pending)
  );
}

export function buildDemoDashboard() {
  const store = getDemoStore();
  const now = new Date();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const startOfNextMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );

  const ingAccount = store.accounts.find((a) => a.type === "ING");
  const trCashAccount = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
  const trInvestAccount = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");

  const ingBalance = ingAccount?.balance ?? 0;
  const trCashBalance = trCashAccount?.balance ?? 0;
  const trInvestBalance = trInvestAccount?.balance ?? 0;

  const cashSummary = calculateTrueAvailableCash(
    ingBalance,
    trCashBalance,
    store.invoices
  );

  const dailySnapshots = deduplicateSnapshotsByDay(store.snapshots);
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
  const portfolioSummary = enrichPositions(store.positions).summary;
  const historicalGrowth = calculateNetWorth(
    ingBalance,
    trCashBalance,
    trInvestBalance,
    earliestSnapshot?.totalNetWorth ?? null
  );

  const hc2027 = store.healthcareYears.find((h) => h.year === 2027);
  const reserveTarget = hc2027?.monthlyReserveTarget ?? 33.33;
  const cashFlow = calculateMonthlyCashFlow(store.recurringItems, reserveTarget);

  const fixedExpenseCategories = new Set(
    store.recurringItems
      .filter((r) => r.active && r.kind === "EXPENSE")
      .map((r) => r.category.toLowerCase())
  );
  const currentMonthTxs = store.transactions.filter(
    (t) => t.date >= startOfMonth && t.date < startOfNextMonth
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

  const sortedInvoices = [...store.invoices].sort(
    (a, b) => a.dueDate.getTime() - b.dueDate.getTime()
  );
  const openInvoices = sortedInvoices.filter((i) => i.status !== "PAID");
  const mostUrgentInvoice = openInvoices[0] ?? null;

  const healthcareProgress = store.healthcareYears
    .slice()
    .sort((a, b) => a.year - b.year)
    .map((y) => calculateDeductibleProgress(y));

  const goalSummaries = store.goals
    .slice()
    .sort((a, b) => a.priority - b.priority)
    .map((g) => ({
      ...g,
      metrics: calculateGoalMetrics(g, cashFlow.freeCashFlow),
    }));

  const runway = buildUpcomingCashflowTimeline({
    ingBalance,
    trCashBalance,
    recurringItems: store.recurringItems,
    invoices: sortedInvoices,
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

  return {
    accounts: store.accounts,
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
    recurringItems: store.recurringItems,
    invoices: sortedInvoices,
    healthcareYears: healthcareProgress,
    goals: goalSummaries,
    snapshots: store.snapshots,
    runway,
    insights,
    syncHealth: buildDemoSyncHealth(),
  };
}

export function buildDemoTransactionsResponse(params: {
  q?: string;
  accountId?: string;
  category?: string;
  type?: string;
  month?: string;
}) {
  const store = getDemoStore();
  const accountMap = new Map(store.accounts.map((a) => [a.id, a]));

  const filtered = store.transactions
    .filter((tx) => {
      if (params.accountId && params.accountId !== "ALL" && tx.accountId !== params.accountId) {
        return false;
      }
      if (params.category && params.category !== "ALL" && tx.category !== params.category) {
        return false;
      }
      if (params.type && params.type !== "ALL" && tx.type !== params.type) {
        return false;
      }
      if (params.month && /^\d{4}-\d{2}$/.test(params.month)) {
        const key = tx.date.toISOString().slice(0, 7);
        if (key !== params.month) return false;
      }
      if (params.q) {
        const needle = params.q.toLowerCase();
        const hit =
          tx.counterparty.toLowerCase().includes(needle) ||
          tx.description.toLowerCase().includes(needle) ||
          tx.category.toLowerCase().includes(needle);
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 300)
    .map((tx) => {
      const acc = accountMap.get(tx.accountId);
      return {
        ...tx,
        account: acc
          ? { id: acc.id, name: acc.name, type: acc.type }
          : { id: tx.accountId, name: "ING Betaalrekening", type: "ING" },
      };
    });

  const monthlySeries = computeMonthlyInOutSeries(store.transactions);
  const monthSet = new Set<string>(monthlySeries.map((m) => m.monthKey));
  monthSet.add(new Date().toISOString().slice(0, 7));
  const availableMonths = Array.from(monthSet)
    .sort()
    .map((key) => ({
      key,
      label: formatMonthYear(`${key}-15T00:00:00Z`),
    }));

  const categories = Array.from(
    new Set([
      "Salary",
      "Student Grant",
      "Allowance",
      "Side Income",
      "Interest",
      "Education",
      "Healthcare",
      "Groceries",
      "Dining",
      "Fitness",
      "Subscriptions",
      "Telecom",
      "Transport",
      "Shopping",
      "Personal Care",
      "Transfers / Tikkie",
      "Savings Transfer",
      "ETF Investment",
      "Uncategorized",
      ...filtered.map((t) => t.category),
    ])
  ).sort();

  return {
    transactions: filtered,
    accounts: store.accounts,
    rules: store.rules.slice().sort((a, b) => a.pattern.localeCompare(b.pattern)),
    categories,
    availableMonths,
    monthlySeries,
  };
}

export function buildDemoInvoicesResponse(statusFilter?: string) {
  const store = getDemoStore();
  const accountMap = new Map(store.accounts.map((a) => [a.id, a]));
  const invoices = store.invoices
    .filter((inv) => !statusFilter || statusFilter === "ALL" || inv.status === statusFilter)
    .slice()
    .sort((a, b) => {
      if (a.status !== b.status) return a.status.localeCompare(b.status);
      return a.dueDate.getTime() - b.dueDate.getTime();
    })
    .map((inv) => ({
      ...inv,
      paidFromAccount: inv.paidFromAccountId
        ? (() => {
            const acc = accountMap.get(inv.paidFromAccountId);
            return acc ? getDemoAccountSummary(acc) : null;
          })()
        : null,
    }));

  return {
    invoices,
    accounts: store.accounts,
    gmailStatus: buildDemoGmailStatus(),
  };
}

export function buildDemoWealthResponse() {
  const store = getDemoStore();
  const trInvestAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");
  const enrichedPortfolio = enrichPositions(store.positions);
  const rawPositions = enrichedPortfolio.positions.map((p) => ({
    isin: p.isin || undefined,
    name: p.name,
    quantity: p.quantity,
    value: p.marketValue,
  }));

  const chartSnapshots = deduplicateSnapshotsByDay(store.snapshots);

  return {
    accounts: store.accounts,
    snapshots: store.snapshots,
    chartSnapshots,
    positions: rawPositions,
    portfolioPositions: enrichedPortfolio.positions,
    portfolioSummary: enrichedPortfolio.summary,
    positionsTotal: enrichedPortfolio.summary.totalMarketValue,
    positionsDrift: roundCents(
      (trInvestAcc?.balance ?? 0) - enrichedPortfolio.summary.totalMarketValue
    ),
    trIntegration: {
      status: "CONNECTED",
      lastSyncedAt: store.trLastSyncedAt.toISOString(),
    },
  };
}

export function syncDemoInvestmentsFromPositions() {
  const store = getDemoStore();
  const enriched = enrichPositions(store.positions);
  const totalInvest = enriched.summary.totalMarketValue;
  const now = new Date();
  const ingAcc = store.accounts.find((a) => a.type === "ING");
  const trCashAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
  const trInvestAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");
  if (trInvestAcc) {
    trInvestAcc.balance = totalInvest;
    trInvestAcc.lastSyncedAt = now;
  }
  const ingBal = roundCents(ingAcc?.balance ?? 0);
  const trCashBal = roundCents(trCashAcc?.balance ?? 0);
  store.snapshots.push({
    id: `demo_snap_${Date.now()}`,
    date: now,
    ingBalance: ingBal,
    trCashBalance: trCashBal,
    trInvestBalance: totalInvest,
    totalNetWorth: roundCents(ingBal + trCashBal + totalInvest),
    source: "DEMO",
    positionsJson: JSON.stringify(
      enriched.positions.map((p) => ({
        isin: p.isin || undefined,
        name: p.name,
        quantity: p.quantity,
        value: p.marketValue,
      }))
    ),
    createdAt: now,
  });
  return enriched;
}

export function buildDemoSettingsResponse(origin: string) {
  const store = getDemoStore();
  const safeOrigin = origin || "https://demo.finpulse.app";
  const ingDaysLeft = Math.max(
    1,
    Math.ceil((store.ingConsentExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  );

  return {
    demoMode: true,
    localSingleUserMode: true,
    allowedUserEmail: "demo@finpulse.app",
    runtime: {
      storageEngine: "demo" as const,
      storageLabel: "Synthetic Demo Store",
      storageBadge: "Demo · Synthetic Data",
      encryptionLabel: "Simulated Demo Mode (Zero DB)",
      isProduction: process.env.NODE_ENV === "production",
      localSingleUserMode: true,
      demoMode: true,
    },
    enableBanking: {
      configured: true,
      hasPrivateKey: true,
      applicationIdPreview: "demo-••••-app",
      connected: true,
      status: "CONNECTED" as const,
      aspspName: "ING",
      aspspCountry: "NL",
      maskedIban: "NL00 DEMO •••• •••• 6789",
      accountUid: "demo_ing_account",
      consentValidUntil: store.ingConsentExpiresAt.toISOString(),
      daysUntilExpiry: ingDaysLeft,
      callbackUrl: `${safeOrigin}/api/integrations/enable-banking/callback`,
      lastSyncedAt: store.ingLastSyncedAt.toISOString(),
      lastError: null,
    },
    applePay: {
      enabled: true,
      status: "ACTIVE" as const,
      webhookUrl: `${safeOrigin}/api/integrations/apple-pay/webhook`,
      maskedSecret: "•••••• (Hidden in Demo Mode)",
      lastTapAt: store.applePayLastTapAt.toISOString(),
      totalTaps: 4,
    },
    gmail: {
      mode: "apps_script" as const,
      oauthConfigured: false,
      connected: false,
      webhookConfigured: true,
      status: "CONNECTED",
      query: store.gmailQuery,
      authUrl: null,
      lastSyncedAt: store.gmailWebhookLastSyncedAt.toISOString(),
      lastError: null,
      webhookUrl: `${safeOrigin}/api/integrations/gmail/webhook`,
      maskedWebhookSecret: "•••••• (Hidden in Demo Mode)",
      webhookLastSyncedAt: store.gmailWebhookLastSyncedAt.toISOString(),
      webhookTotalReceived: store.gmailWebhookTotalReceived,
    },
    syncHealth: buildDemoSyncHealth(),
    tradeRepublic: {
      webhookUrl: `${safeOrigin}/api/integrations/trade-republic`,
      maskedSecret: "•••••• (Hidden in Demo Mode)",
      status: "CONNECTED",
      lastSyncedAt: store.trLastSyncedAt.toISOString(),
    },
    recurringItems: store.recurringItems,
    healthcareYears: store.healthcareYears
      .slice()
      .sort((a, b) => a.year - b.year)
      .map((y) => calculateDeductibleProgress(y)),
  };
}

export function buildDemoBudgetsResponse() {
  const store = getDemoStore();
  return calculateBudgetEnvelopes(store.envelopes, store.transactions);
}
