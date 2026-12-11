import { PrismaClient } from "@prisma/client";
import crypto from "crypto";

const prisma = new PrismaClient();

function txHash(seedKey: string): string {
  return crypto.createHash("sha256").update(`finpulse-seed:${seedKey}`).digest("hex");
}

export async function seedDatabase(client: PrismaClient = prisma) {
  // 1. Accounts (idempotent upsert via deterministic IDs)
  const ingAccount = await client.account.upsert({
    where: { id: "acc_ing_checking" },
    update: {},
    create: {
      id: "acc_ing_checking",
      name: "ING Betaalrekening",
      type: "ING",
      iban: "NL00DEMO0123456789",
      currency: "EUR",
      balance: 250.0,
      apy: 0,
      lastSyncedAt: new Date("2026-12-09T09:15:00Z"),
    },
  });

  const trCashAccount = await client.account.upsert({
    where: { id: "acc_tr_cash" },
    update: {},
    create: {
      id: "acc_tr_cash",
      name: "Trade Republic Cash",
      type: "TRADE_REPUBLIC_CASH",
      iban: "DE00DEMO0000123456",
      currency: "EUR",
      balance: 997.0,
      apy: 2.5,
      lastSyncedAt: new Date("2026-12-08T18:30:00Z"),
    },
  });

  await client.account.upsert({
    where: { id: "acc_tr_invest" },
    update: {},
    create: {
      id: "acc_tr_invest",
      name: "Trade Republic Investments",
      type: "TRADE_REPUBLIC_INVEST",
      currency: "EUR",
      balance: 840.0,
      apy: 0,
      lastSyncedAt: new Date("2026-12-08T18:30:00Z"),
    },
  });

  // 2. Open Invoices
  await client.invoice.upsert({
    where: { id: "inv_infomedics_dec2026" },
    update: {},
    create: {
      id: "inv_infomedics_dec2026",
      vendor: "Infomedics",
      invoiceNumber: "IM-2026-88412",
      paymentReference: "66612345678071",
      amount: 124.0,
      issueDate: new Date("2026-11-18T00:00:00Z"),
      dueDate: new Date("2026-12-16T00:00:00Z"),
      status: "OPEN",
      reminderLevel: "FIRST",
      isDeductible: false,
      deductibleYear: null,
      isDental: true,
      notes: "Tandartsbehandeling (halfjaarlijkse controle + gebitsreiniging)",
    },
  });

  await client.invoice.upsert({
    where: { id: "inv_fbto_dec2026" },
    update: {},
    create: {
      id: "inv_fbto_dec2026",
      vendor: "FBTO Zorgkosten",
      invoiceNumber: "FBTO-2026-00010002",
      paymentReference: "99000000100002",
      amount: 269.36,
      issueDate: new Date("2026-12-09T00:00:00Z"),
      dueDate: new Date("2026-12-23T00:00:00Z"),
      status: "OPEN",
      reminderLevel: "NONE",
      isDeductible: true,
      deductibleYear: 2026,
      isDental: false,
      notes: "Ziekenhuis/Specialistische hulp (28 jul 2026 - 25 okt 2026)",
    },
  });

  // 3. Recurring Items (Income & Expenses)
  const recurringItems = [
    {
      id: "rec_inc_duo",
      name: "DUO Studiefinanciering",
      kind: "INCOME",
      amount: 535.9,
      frequency: "MONTHLY",
      category: "Student Grant",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Basisbeurs + aanvullende beurs",
    },
    {
      id: "rec_inc_zorgtoeslag",
      name: "Belastingdienst Zorgtoeslag",
      kind: "INCOME",
      amount: 130.0,
      frequency: "MONTHLY",
      category: "Allowance",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Monthly Dutch healthcare allowance (20th of month)",
    },
    {
      id: "rec_inc_ah",
      name: "Albert Heijn B.V.",
      kind: "INCOME",
      amount: 500.0,
      frequency: "MONTHLY",
      category: "Salary",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Expected monthly average part-time salary",
    },
    {
      id: "rec_inc_side_tutoring",
      name: "Freelance Tech Tutoring",
      kind: "INCOME",
      amount: 0.0,
      frequency: "VARIABLE",
      category: "Side Income",
      isVariable: true,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Variable IT tutoring income — modeled via forecast slider",
    },
    {
      id: "rec_exp_tuition",
      name: "University Tuition (Collegegeld)",
      kind: "EXPENSE",
      amount: 299.33,
      frequency: "MONTHLY",
      category: "Education",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,9,10,11,12",
      notes: "10-term statutory tuition (active Sep–Jun)",
    },
    {
      id: "rec_exp_fbto",
      name: "FBTO Zorgverzekering",
      kind: "EXPENSE",
      amount: 167.75,
      frequency: "MONTHLY",
      category: "Healthcare",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Editable to €168.75 for 2027 policy year",
    },
    {
      id: "rec_exp_basicfit",
      name: "Basic-Fit",
      kind: "EXPENSE",
      amount: 25.0,
      frequency: "MONTHLY",
      category: "Fitness",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Gym membership",
    },
    {
      id: "rec_exp_spotify",
      name: "Spotify",
      kind: "EXPENSE",
      amount: 6.99,
      frequency: "MONTHLY",
      category: "Subscriptions",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Spotify Student",
    },
    {
      id: "rec_exp_gemini",
      name: "Google Gemini",
      kind: "EXPENSE",
      amount: 5.0,
      frequency: "MONTHLY",
      category: "Subscriptions",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "AI workspace tools",
    },
    {
      id: "rec_exp_odido",
      name: "Odido",
      kind: "EXPENSE",
      amount: 4.34,
      frequency: "ANNUAL",
      category: "Telecom",
      isVariable: false,
      activeMonths: "1,2,3,4,5,6,7,8,9,10,11,12",
      notes: "Annualized from €52.04/yr mobile plan",
    },
  ];

  for (const item of recurringItems) {
    await client.recurringItem.upsert({
      where: { id: item.id },
      update: {},
      create: item,
    });
  }

  // 4. Healthcare Years (FBTO Eigen Risico & Dental)
  await client.healthcareYear.upsert({
    where: { year: 2026 },
    update: {},
    create: {
      year: 2026,
      deductibleLimit: 385.0,
      deductibleUsed: 115.64,
      deductiblePending: 269.36,
      deductibleReserved: 0.0,
      monthlyReserveTarget: 32.08,
      dentalLimit: 0.0,
      dentalUsed: 0.0,
      dentalCoveragePct: 75,
    },
  });

  await client.healthcareYear.upsert({
    where: { year: 2027 },
    update: {},
    create: {
      year: 2027,
      deductibleLimit: 400.0,
      deductibleUsed: 0.0,
      deductiblePending: 0.0,
      deductibleReserved: 0.0,
      monthlyReserveTarget: 33.33,
      dentalLimit: 250.0,
      dentalUsed: 0.0,
      dentalCoveragePct: 75,
    },
  });

  // 5. Savings Goals
  const goals = [
    {
      id: "goal_summer_travel",
      name: "Summer Travel Fund (14–16 Days)",
      targetAmount: 2500.0,
      currentAmount: 603.64,
      deadline: new Date("2027-07-01T00:00:00Z"),
      priority: 1,
      notes: "Flights, rail pass, hostels & food — July 2027 target",
    },
    {
      id: "goal_deductible_2027",
      name: "2027 Eigen Risico Buffer",
      targetAmount: 400.0,
      currentAmount: 0.0,
      deadline: new Date("2027-12-01T00:00:00Z"),
      priority: 2,
      notes: "€33.33/mo sinking fund for 2027 mandatory deductible",
    },
    {
      id: "goal_emergency_car",
      name: "Emergency & First Car Fund",
      targetAmount: 1500.0,
      currentAmount: 0.0,
      deadline: new Date("2027-12-31T00:00:00Z"),
      priority: 3,
      notes: "Liquidity cushion + driving & first hatchback reserve",
    },
  ];

  for (const goal of goals) {
    await client.savingsGoal.upsert({
      where: { id: goal.id },
      update: {},
      create: goal,
    });
  }

  // 6. Auto-Categorization Rules
  const rules = [
    { pattern: "DUO", category: "Student Grant", type: "INCOME" },
    { pattern: "BELASTINGDIENST", category: "Allowance", type: "INCOME" },
    { pattern: "ALBERT HEIJN B.V.", category: "Salary", type: "INCOME" },
    { pattern: "FREELANCE TECH", category: "Side Income", type: "INCOME" },
    { pattern: "UNIVERSITY TUITION", category: "Education", type: "EXPENSE" },
    { pattern: "FBTO", category: "Healthcare", type: "EXPENSE" },
    { pattern: "INFOMEDICS", category: "Healthcare", type: "EXPENSE" },
    { pattern: "BASIC-FIT", category: "Fitness", type: "EXPENSE" },
    { pattern: "SPOTIFY", category: "Subscriptions", type: "EXPENSE" },
    { pattern: "GOOGLE GEMINI", category: "Subscriptions", type: "EXPENSE" },
    { pattern: "ODIDO", category: "Telecom", type: "EXPENSE" },
    { pattern: "VIA TIKKIE", category: "Transfers / Tikkie", type: null },
    { pattern: "CAMPUS CAFE", category: "Dining", type: "EXPENSE" },
    { pattern: "CAMPUS FOODCOURT", category: "Dining", type: "EXPENSE" },
    { pattern: "MGP*VINTED", category: "Shopping", type: "EXPENSE" },
    { pattern: "VINTED", category: "Shopping", type: "EXPENSE" },
    { pattern: "KRUIDVAT", category: "Personal Care", type: "EXPENSE" },
    { pattern: "ETOS", category: "Personal Care", type: "EXPENSE" },
    { pattern: "ALBERT HEIJN", category: "Groceries", type: "EXPENSE" },
    { pattern: "JUMBO", category: "Groceries", type: "EXPENSE" },
    { pattern: "LIDL", category: "Groceries", type: "EXPENSE" },
    { pattern: "DIRK", category: "Groceries", type: "EXPENSE" },
    { pattern: "NS REIZIGERS", category: "Transport", type: "EXPENSE" },
    { pattern: "NS GROEP", category: "Transport", type: "EXPENSE" },
    { pattern: "OVPAY", category: "Transport", type: "EXPENSE" },
    { pattern: "TRADE REPUBLIC", category: "Savings Transfer", type: "TRANSFER" },
  ];

  for (const rule of rules) {
    await client.categorizationRule.upsert({
      where: { pattern: rule.pattern },
      update: {},
      create: rule,
    });
  }

  // 7. Four Months of Realistic Historical Transactions (Sep–Dec 2026)
  const months = [
    { year: 2026, month: 9, ahSalary: 486.4, groceries: [41.2, 34.85], dining: 19.5, trTransfer: 250.0, sideIncome: 85.0 },
    { year: 2026, month: 10, ahSalary: 518.75, groceries: [38.9, 44.15], dining: 24.0, trTransfer: 300.0, sideIncome: 120.0 },
    { year: 2026, month: 11, ahSalary: 495.2, groceries: [46.3, 29.75], dining: 16.8, trTransfer: 275.0, sideIncome: 0 },
    { year: 2026, month: 12, ahSalary: 504.1, groceries: [31.6], dining: 14.5, trTransfer: 150.0, sideIncome: 0 },
  ];

  const txSeeds: Array<{
    key: string;
    accountId: string;
    date: Date;
    counterparty: string;
    description: string;
    amount: number;
    type: string;
    category: string;
    mutationCode: string;
  }> = [];

  for (const m of months) {
    const mm = String(m.month).padStart(2, "0");
    // Fixed monthly expenses & income
    txSeeds.push(
      {
        key: `${m.year}-${mm}-fbto`,
        accountId: ingAccount.id,
        date: new Date(`${m.year}-${mm}-01T08:00:00Z`),
        counterparty: "FBTO Zorgverzekering",
        description: `Premie basisverzekering ${mm}/${m.year}`,
        amount: -167.75,
        type: "EXPENSE",
        category: "Healthcare",
        mutationCode: "IC",
      },
      {
        key: `${m.year}-${mm}-basicfit`,
        accountId: ingAccount.id,
        date: new Date(`${m.year}-${mm}-02T08:00:00Z`),
        counterparty: "Basic-Fit Nederland",
        description: "Contributie fitness abonnement",
        amount: -25.0,
        type: "EXPENSE",
        category: "Fitness",
        mutationCode: "IC",
      },
      {
        key: `${m.year}-${mm}-spotify`,
        accountId: ingAccount.id,
        date: new Date(`${m.year}-${mm}-04T08:00:00Z`),
        counterparty: "Spotify AB",
        description: "Spotify Premium Student",
        amount: -6.99,
        type: "EXPENSE",
        category: "Subscriptions",
        mutationCode: "IC",
      },
      {
        key: `${m.year}-${mm}-gemini`,
        accountId: ingAccount.id,
        date: new Date(`${m.year}-${mm}-05T08:00:00Z`),
        counterparty: "Google Gemini",
        description: "Google One / Gemini subscription",
        amount: -5.0,
        type: "EXPENSE",
        category: "Subscriptions",
        mutationCode: "BA",
      },
      {
        key: `${m.year}-${mm}-groc-1`,
        accountId: ingAccount.id,
        date: new Date(`${m.year}-${mm}-06T17:15:00Z`),
        counterparty: "Supermarkt Centrum",
        description: "Boodschappen week",
        amount: -m.groceries[0],
        type: "EXPENSE",
        category: "Groceries",
        mutationCode: "BA",
      },
      {
        key: `${m.year}-${mm}-dining`,
        accountId: ingAccount.id,
        date: new Date(`${m.year}-${mm}-08T19:30:00Z`),
        counterparty: "KFC / Campus Cafe",
        description: "Avondeten met studiegenoten",
        amount: -m.dining,
        type: "EXPENSE",
        category: "Dining",
        mutationCode: "BA",
      }
    );

    if (m.month < 12) {
      txSeeds.push(
        {
          key: `${m.year}-${mm}-ah-salary`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-15T09:00:00Z`),
          counterparty: "Albert Heijn B.V.",
          description: `Salaris periode ${mm} ${m.year}`,
          amount: m.ahSalary,
          type: "INCOME",
          category: "Salary",
          mutationCode: "OV",
        },
        {
          key: `${m.year}-${mm}-zorgtoeslag`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-20T09:00:00Z`),
          counterparty: "Belastingdienst Toeslagen",
          description: `Zorgtoeslag ${mm}-${m.year}`,
          amount: 130.0,
          type: "INCOME",
          category: "Allowance",
          mutationCode: "OV",
        },
        {
          key: `${m.year}-${mm}-duo`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-24T09:00:00Z`),
          counterparty: "DUO Studiefinanciering",
          description: `Studiefinanciering ${mm}/${m.year}`,
          amount: 535.9,
          type: "INCOME",
          category: "Student Grant",
          mutationCode: "OV",
        },
        {
          key: `${m.year}-${mm}-tuition`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-25T08:00:00Z`),
          counterparty: "University Tuition",
          description: `Collegegeld termijn ${mm}/${m.year}`,
          amount: -299.33,
          type: "EXPENSE",
          category: "Education",
          mutationCode: "IC",
        },
        {
          key: `${m.year}-${mm}-groc-2`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-22T18:10:00Z`),
          counterparty: "Jumbo Supermarkten",
          description: "Weekboodschappen",
          amount: -(m.groceries[1] ?? 32.5),
          type: "EXPENSE",
          category: "Groceries",
          mutationCode: "BA",
        },
        {
          key: `${m.year}-${mm}-tr-transfer`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-26T10:00:00Z`),
          counterparty: "Trade Republic Bank GmbH",
          description: "Maandelijkse spaaroverboeking",
          amount: -m.trTransfer,
          type: "TRANSFER",
          category: "Savings Transfer",
          mutationCode: "GT",
        }
      );

      if (m.sideIncome > 0) {
        txSeeds.push({
          key: `${m.year}-${mm}-side-income`,
          accountId: ingAccount.id,
          date: new Date(`${m.year}-${mm}-18T11:00:00Z`),
          counterparty: "Freelance Tech Tutoring",
          description: `Uitbetaling IT-hulp uren ${mm}/${m.year}`,
          amount: m.sideIncome,
          type: "INCOME",
          category: "Side Income",
          mutationCode: "OV",
        });
      }
    }
  }

  // Prior 2026 deductible payment (€115.64 already paid to FBTO in Oct 2026)
  txSeeds.push({
    key: "2026-10-fbto-eigen-risico-1",
    accountId: ingAccount.id,
    date: new Date("2026-10-14T08:30:00Z"),
    counterparty: "FBTO Zorgkosten",
    description: "Eigen risico 2026 — laboratoriumonderzoek (factuur voldaan)",
    amount: -115.64,
    type: "EXPENSE",
    category: "Healthcare",
    mutationCode: "OV",
  });

  // Trade Republic monthly interest credit
  txSeeds.push({
    key: "2026-12-tr-interest",
    accountId: trCashAccount.id,
    date: new Date("2026-12-01T07:00:00Z"),
    counterparty: "Trade Republic Interest",
    description: "Monthly cash interest payout (2.50% APY)",
    amount: 2.24,
    type: "INCOME",
    category: "Interest",
    mutationCode: "OV",
  });

  for (const tx of txSeeds) {
    const hash = txHash(tx.key);
    await client.transaction.upsert({
      where: { externalHash: hash },
      update: {},
      create: {
        accountId: tx.accountId,
        externalHash: hash,
        date: tx.date,
        counterparty: tx.counterparty,
        description: tx.description,
        amount: tx.amount,
        type: tx.type,
        category: tx.category,
        mutationCode: tx.mutationCode,
        source: "ING_CSV",
      },
    });
  }

  // 8. Four Monthly Wealth Snapshots (Sep–Dec 2026)
  const defaultPositions = JSON.stringify([
    {
      isin: "IE00BK5BQT80",
      name: "Vanguard FTSE All-World UCITS ETF",
      quantity: 4.82,
      value: 612.0,
    },
    {
      isin: "IE00B5BMR087",
      name: "iShares Core S&P 500 UCITS ETF",
      quantity: 0.41,
      value: 228.0,
    },
  ]);

  const snapshots = [
    {
      id: "snap_2026_09",
      date: new Date("2026-09-30T20:00:00Z"),
      ingBalance: 218.4,
      trCashBalance: 540.0,
      trInvestBalance: 675.0,
      totalNetWorth: 1433.4,
      source: "SEED",
      positionsJson: defaultPositions,
    },
    {
      id: "snap_2026_10",
      date: new Date("2026-10-31T20:00:00Z"),
      ingBalance: 265.1,
      trCashBalance: 715.0,
      trInvestBalance: 730.0,
      totalNetWorth: 1710.1,
      source: "SEED",
      positionsJson: defaultPositions,
    },
    {
      id: "snap_2026_11",
      date: new Date("2026-11-30T20:00:00Z"),
      ingBalance: 234.5,
      trCashBalance: 860.0,
      trInvestBalance: 795.0,
      totalNetWorth: 1889.5,
      source: "SEED",
      positionsJson: defaultPositions,
    },
    {
      id: "snap_2026_12",
      date: new Date("2026-12-09T09:00:00Z"),
      ingBalance: 250.0,
      trCashBalance: 997.0,
      trInvestBalance: 840.0,
      totalNetWorth: 2087.0,
      source: "SEED",
      positionsJson: defaultPositions,
    },
  ];

  // Ensure clean snapshot history without duplicate same-day seed artifacts
  const seedSnapIds = ["snap_2026_09", "snap_2026_10", "snap_2026_11", "snap_2026_12"];
  await client.wealthSnapshot.deleteMany({
    where: {
      source: { in: ["SEED", "WEBHOOK", "MANUAL"] },
      id: { notIn: seedSnapIds },
    },
  });

  for (const snap of snapshots) {
    await client.wealthSnapshot.upsert({
      where: { id: snap.id },
      update: {
        ingBalance: snap.ingBalance,
        trCashBalance: snap.trCashBalance,
        trInvestBalance: snap.trInvestBalance,
        totalNetWorth: snap.totalNetWorth,
        positionsJson: snap.positionsJson,
      },
      create: snap,
    });
  }

  // 9. Integration Config Defaults
  await client.integrationConfig.upsert({
    where: { provider: "ENABLE_BANKING_ING" },
    update: {},
    create: {
      provider: "ENABLE_BANKING_ING",
      enabled: false,
      status: "DISCONNECTED",
      metadataJson: JSON.stringify({
        aspspName: "ING",
        aspspCountry: "NL",
      }),
    },
  });

  await client.integrationConfig.upsert({
    where: { provider: "APPLE_PAY_SHORTCUT" },
    update: {},
    create: {
      provider: "APPLE_PAY_SHORTCUT",
      enabled: true,
      status: "CONNECTED",
      metadataJson: JSON.stringify({
        totalTaps: 0,
        reconciledTaps: 0,
      }),
    },
  });

  await client.integrationConfig.upsert({
    where: { provider: "GMAIL" },
    update: {},
    create: {
      provider: "GMAIL",
      enabled: false,
      status: "DISCONNECTED",
      metadataJson: JSON.stringify({
        query: process.env.GMAIL_DEFAULT_QUERY || "label:Finances OR from:(Infomedics OR fbto)",
      }),
    },
  });

  await client.integrationConfig.upsert({
    where: { provider: "TRADE_REPUBLIC" },
    update: {},
    create: {
      provider: "TRADE_REPUBLIC",
      enabled: true,
      status: "CONNECTED",
      lastSyncedAt: new Date("2026-12-08T18:30:00Z"),
      metadataJson: JSON.stringify({
        syncMode: "WEBHOOK",
      }),
    },
  });

  await client.integrationConfig.upsert({
    where: { provider: "NOTIFICATIONS" },
    update: {},
    create: {
      provider: "NOTIFICATIONS",
      enabled: false,
      status: "DISCONNECTED",
      metadataJson: JSON.stringify({
        channel: "DISCORD",
        remindDaysBefore: 3,
      }),
    },
  });

  // 10. Monthly Budget Envelopes (Variable spending caps)
  const envelopes = [
    { category: "Groceries", monthlyLimit: 150.0 },
    { category: "Dining", monthlyLimit: 60.0 },
    { category: "Transport", monthlyLimit: 40.0 },
    { category: "Subscriptions", monthlyLimit: 20.0 },
  ];

  for (const env of envelopes) {
    await client.budgetEnvelope.upsert({
      where: { category: env.category },
      update: {},
      create: env,
    });
  }

  // 11. Trade Republic Portfolio Positions (entry price, volume/shares, live price, target weights)
  const positions = [
    {
      id: "pos_vwce",
      isin: "IE00BK5BQT80",
      ticker: "VWCE.DE",
      name: "Vanguard FTSE All-World UCITS ETF",
      assetType: "ETF",
      quantity: 4.82,
      avgEntryPrice: 118.45,
      currentPrice: 126.97, // 4.82 * 126.97 ≈ €612.00
      dailyChangePct: 0.42,
      targetWeightPct: 75,
      lastQuotedAt: new Date("2026-12-09T09:00:00Z"),
      notes: "Core global equity ETF monthly savings plan",
    },
    {
      id: "pos_sxr8",
      isin: "IE00B5BMR087",
      ticker: "SXR8.DE",
      name: "iShares Core S&P 500 UCITS ETF",
      assetType: "ETF",
      quantity: 0.41,
      avgEntryPrice: 512.2,
      currentPrice: 556.1, // 0.41 * 556.10 ≈ €228.00
      dailyChangePct: 0.68,
      targetWeightPct: 25,
      lastQuotedAt: new Date("2026-12-09T09:00:00Z"),
      notes: "US large-cap growth tilt",
    },
  ];

  for (const pos of positions) {
    await client.portfolioPosition.upsert({
      where: { id: pos.id },
      update: {},
      create: pos,
    });
  }

  return { seeded: true };
}

if (require.main === module) {
  const ifEmpty = process.argv.includes("--if-empty");
  (async () => {
    if (ifEmpty) {
      const existingCount = await prisma.account.count();
      if (existingCount > 0) {
        console.log(
          `FinPulse database already initialized (${existingCount} accounts) — skipping seed to preserve live data.`
        );
        return;
      }
    }
    await seedDatabase();
    console.log("FinPulse database seeded successfully.");
  })()
    .catch((err) => {
      console.error("Failed to seed FinPulse database:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
