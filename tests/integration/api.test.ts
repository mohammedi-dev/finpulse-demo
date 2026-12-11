import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";

// Configure isolated test SQLite DB BEFORE importing Prisma or route handlers
const testDbFile = path.join(process.cwd(), "prisma", "test-integration.db");
process.env.DATABASE_URL = "file:./test-integration.db";
process.env.ENCRYPTION_KEY =
  "b1c2d3e4f5a60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00";
process.env.TR_SYNC_SECRET = "tr_test_integration_secret_999";
process.env.LOCAL_SINGLE_USER_MODE = "true";

describe("FinPulse API Integration Tests (Isolated Test SQLite DB)", () => {
  beforeAll(async () => {
    if (fs.existsSync(testDbFile)) {
      fs.unlinkSync(testDbFile);
    }
    execSync("npx prisma db push --skip-generate", {
      env: { ...process.env, DATABASE_URL: "file:./test-integration.db" },
      stdio: "pipe",
    });

    const { prisma } = await import("@/lib/prisma");
    const { seedDatabase } = await import("../../prisma/seed");
    await seedDatabase(prisma);
  });

  afterAll(async () => {
    const { prisma } = await import("@/lib/prisma");
    await prisma.$disconnect();
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {
        // Windows file lock fallback
      }
    }
  });

  it("GET /api/dashboard returns seeded KPIs, accounts, invoices, healthcare & goals", async () => {
    const { GET } = await import("@/app/api/dashboard/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.kpis.grossCash).toBe(1247);
    expect(data.kpis.openBillsTotal).toBe(393.36);
    expect(data.kpis.trueAvailableCash).toBe(853.64);
    expect(data.kpis.totalNetWorth).toBe(2087);
    expect(data.healthcareYears).toHaveLength(2);
    expect(data.goals).toHaveLength(3);
  });

  it("POST /api/transactions/import-ing imports sample CSV and deduplicates on second pass", async () => {
    const { POST } = await import("@/app/api/transactions/import-ing/route");
    const csvText = fs.readFileSync(
      path.join(process.cwd(), "samples", "ing_sample.csv"),
      "utf8"
    );

    const req1 = new NextRequest("http://localhost:3000/api/transactions/import-ing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText, previewOnly: false }),
    });
    const res1 = await POST(req1);
    expect(res1.status).toBe(200);
    const d1 = await res1.json();
    expect(d1.importedCount).toBe(5);
    expect(d1.duplicateCount).toBe(0);

    // Re-importing same CSV skips all 5 rows via SHA-256 hash
    const req2 = new NextRequest("http://localhost:3000/api/transactions/import-ing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText, previewOnly: false }),
    });
    const res2 = await POST(req2);
    const d2 = await res2.json();
    expect(d2.importedCount).toBe(0);
    expect(d2.duplicateCount).toBe(5);
  });

  it("POST /api/invoices/[id]/split and /pay persist installments, balance & deductible updates", async () => {
    const { POST: splitPost } = await import("@/app/api/invoices/[id]/split/route");
    const { POST: payPost } = await import("@/app/api/invoices/[id]/pay/route");
    const { prisma } = await import("@/lib/prisma");

    // Split FBTO invoice into 3 installments
    const splitReq = new NextRequest(
      "http://localhost:3000/api/invoices/inv_fbto_dec2026/split",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installmentsCount: 3 }),
      }
    );
    const splitRes = await splitPost(splitReq, {
      params: Promise.resolve({ id: "inv_fbto_dec2026" }),
    });
    expect(splitRes.status).toBe(200);
    const splitData = await splitRes.json();
    expect(splitData.invoice.status).toBe("PAYMENT_PLAN");
    expect(splitData.invoice.installments).toHaveLength(3);

    // Pay Infomedics invoice from ING Checking
    const payReq = new NextRequest(
      "http://localhost:3000/api/invoices/inv_infomedics_dec2026/pay",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: "acc_ing_checking" }),
      }
    );
    const payRes = await payPost(payReq, {
      params: Promise.resolve({ id: "inv_infomedics_dec2026" }),
    });
    expect(payRes.status).toBe(200);
    const payData = await payRes.json();
    expect(payData.invoice.status).toBe("PAID");
    expect(payData.account.balance).toBe(126); // 250 - 124

    const paidTx = await prisma.transaction.findFirst({
      where: { invoiceId: "inv_infomedics_dec2026" },
    });
    expect(paidTx?.amount).toBe(-124);
  });

  it("POST /api/invoices/parse-email extracts Dutch email metadata and creates invoice", async () => {
    const { POST } = await import("@/app/api/invoices/parse-email/route");
    const { SAMPLE_INVOICE_EMAILS } = await import("@/lib/parsers/gmail-invoice");

    const sample = SAMPLE_INVOICE_EMAILS[1];
    const req = new NextRequest("http://localhost:3000/api/invoices/parse-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: sample.from,
        subject: sample.subject,
        body: sample.body,
        createInvoice: true,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.invoice.vendor).toBe("FBTO Zorgkosten");
    expect(data.invoice.amount).toBe(142.8);
    expect(data.invoice.deductibleYear).toBe(2027);
  });

  it("POST /api/integrations/trade-republic enforces Bearer auth and persists WealthSnapshot", async () => {
    const { POST } = await import("@/app/api/integrations/trade-republic/route");

    // 1. Unauthorized without valid Bearer token
    const badReq = new NextRequest(
      "http://localhost:3000/api/integrations/trade-republic",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong_secret",
        },
        body: JSON.stringify({ cashBalance: 1100, investmentsBalance: 900 }),
      }
    );
    const badRes = await POST(badReq);
    expect(badRes.status).toBe(401);

    // 1b. Authorized dryRun verifies Bearer auth without modifying balances or snapshots
    const dryReq = new NextRequest(
      "http://localhost:3000/api/integrations/trade-republic",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer tr_test_integration_secret_999",
        },
        body: JSON.stringify({ dryRun: true }),
      }
    );
    const dryRes = await POST(dryReq);
    expect(dryRes.status).toBe(200);
    const dryData = await dryRes.json();
    expect(dryData.ok).toBe(true);
    expect(dryData.dryRun).toBe(true);
    expect(dryData.verified).toBe(true);

    // 2. Authorized webhook updates accounts and writes WealthSnapshot
    const okReq = new NextRequest(
      "http://localhost:3000/api/integrations/trade-republic",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer tr_test_integration_secret_999",
        },
        body: JSON.stringify({
          cashBalance: 1120.5,
          investmentsBalance: 915.25,
          positions: [{ name: "Vanguard FTSE All-World", value: 915.25 }],
        }),
      }
    );
    const okRes = await POST(okReq);
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.ok).toBe(true);
    expect(okData.snapshot.trCashBalance).toBe(1120.5);
    expect(okData.snapshot.trInvestBalance).toBe(915.25);
    expect(okData.snapshot.source).toBe("WEBHOOK");
  });

  it("PUT /api/healthcare and PATCH /api/recurring/[id] persist settings changes", async () => {
    const { PUT } = await import("@/app/api/healthcare/route");
    const { PATCH } = await import("@/app/api/recurring/[id]/route");

    const hcReq = new NextRequest("http://localhost:3000/api/healthcare", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year: 2027,
        deductibleLimit: 400,
        deductibleReserved: 66.66,
        dentalLimit: 250,
      }),
    });
    const hcRes = await PUT(hcReq);
    expect(hcRes.status).toBe(200);
    const hcData = await hcRes.json();
    expect(hcData.year.reserved).toBe(66.66);

    const recReq = new NextRequest("http://localhost:3000/api/recurring/rec_exp_fbto", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 168.75 }),
    });
    const recRes = await PATCH(recReq, {
      params: Promise.resolve({ id: "rec_exp_fbto" }),
    });
    expect(recRes.status).toBe(200);
    const recData = await recRes.json();
    expect(recData.item.amount).toBe(168.75);
  });

  it("GET /api/export supports JSON & CSV backups, and POST /api/goals/allocate updates goals", async () => {
    const { GET: exportGet } = await import("@/app/api/export/route");
    const { POST: allocatePost } = await import("@/app/api/goals/allocate/route");
    const { GET: wealthGet } = await import("@/app/api/wealth/route");

    const jsonReq = new NextRequest("http://localhost:3000/api/export?format=json");
    const jsonRes = await exportGet(jsonReq);
    expect(jsonRes.status).toBe(200);
    const backup = await jsonRes.json();
    expect(backup.app).toBe("FinPulse");
    expect(backup.data.accounts.length).toBeGreaterThanOrEqual(3);

    const csvReq = new NextRequest("http://localhost:3000/api/export?format=csv");
    const csvRes = await exportGet(csvReq);
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("Date,Account,Counterparty,Description,Category,Type,Amount_EUR,Source");

    const allocReq = new NextRequest("http://localhost:3000/api/goals/allocate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goalId: "goal_deductible_2027", amount: 33.33 }),
    });
    const allocRes = await allocatePost(allocReq);
    expect(allocRes.status).toBe(200);
    const allocData = await allocRes.json();
    expect(allocData.goal.currentAmount).toBe(33.33);

    const wealthRes = await wealthGet();
    expect(wealthRes.status).toBe(200);
    const wealthData = await wealthRes.json();
    expect(wealthData.chartSnapshots.length).toBeGreaterThanOrEqual(4);
    expect(wealthData.positionsTotal).toBe(915.25); // updated by previous webhook test
  });

  it("POST /api/transfers, /api/healthcare/reserve, /api/rules & /api/export/restore work atomically", async () => {
    const { POST: transferPost } = await import("@/app/api/transfers/route");
    const { POST: reservePost } = await import("@/app/api/healthcare/reserve/route");
    const { POST: rulesPost } = await import("@/app/api/rules/route");
    const { DELETE: ruleDelete } = await import("@/app/api/rules/[id]/route");
    const { GET: exportGet } = await import("@/app/api/export/route");
    const { POST: restorePost } = await import("@/app/api/export/restore/route");

    // 1. Atomic account transfer TR Cash -> ING
    const trReq = new NextRequest("http://localhost:3000/api/transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromAccountId: "acc_tr_cash",
        toAccountId: "acc_ing_checking",
        amount: 100,
        note: "Test buffer transfer",
      }),
    });
    const trRes = await transferPost(trReq);
    expect(trRes.status).toBe(201);
    const trData = await trRes.json();
    expect(trData.outTx.amount).toBe(-100);
    expect(trData.inTx.amount).toBe(100);

    // 2. One-click healthcare reserve deposit syncs goal
    const resvReq = new NextRequest("http://localhost:3000/api/healthcare/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: 2027, amount: 33.33 }),
    });
    const resvRes = await reservePost(resvReq);
    expect(resvRes.status).toBe(200);
    const resvData = await resvRes.json();
    expect(resvData.year.reserved).toBeGreaterThanOrEqual(33.33);
    expect(resvData.syncedGoal).not.toBeNull();

    // 3. Auto-categorization rule create + delete
    const ruleReq = new NextRequest("http://localhost:3000/api/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pattern: "LIDL", category: "Groceries" }),
    });
    const ruleRes = await rulesPost(ruleReq);
    expect(ruleRes.status).toBe(201);
    const ruleData = await ruleRes.json();
    const delRes = await ruleDelete(
      new NextRequest(`http://localhost:3000/api/rules/${ruleData.rule.id}`),
      { params: Promise.resolve({ id: ruleData.rule.id }) }
    );
    expect(delRes.status).toBe(200);

    // 4. Backup export -> restore roundtrip
    const expRes = await exportGet(new NextRequest("http://localhost:3000/api/export?format=json"));
    const backupJson = await expRes.json();
    const restoreReq = new NextRequest("http://localhost:3000/api/export/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(backupJson),
    });
    const restoreRes = await restorePost(restoreReq);
    expect(restoreRes.status).toBe(200);
    const restoreData = await restoreRes.json();
    expect(restoreData.ok).toBe(true);
  });

  it("GET/POST /api/budgets, POST /api/notifications preview & GET /api/cron/daily-digest work cleanly", async () => {
    const { GET: budgetsGet, POST: budgetsPost } = await import("@/app/api/budgets/route");
    const { POST: notifPost } = await import("@/app/api/notifications/route");
    const { GET: cronGet } = await import("@/app/api/cron/daily-digest/route");

    const bRes = await budgetsGet();
    expect(bRes.status).toBe(200);
    const bData = await bRes.json();
    expect(bData.envelopes.length).toBeGreaterThanOrEqual(4);

    const createEnvRes = await budgetsPost(
      new NextRequest("http://localhost:3000/api/budgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "Fitness", monthlyLimit: 30 }),
      })
    );
    expect(createEnvRes.status).toBe(201);

    const previewRes = await notifPost(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview" }),
      })
    );
    expect(previewRes.status).toBe(200);
    const previewData = await previewRes.json();
    expect(previewData.digest.text).toContain("FinPulse Daily Digest");

    const cronRes = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/daily-digest")
    );
    expect(cronRes.status).toBe(200);
    const cronData = await cronRes.json();
    expect(cronData.ok).toBe(true);
  });

  it("POST /api/transactions/import-statement imports pasted rows with SHA-256 deduplication", async () => {
    const { POST } = await import("@/app/api/transactions/import-statement/route");
    const pasted = "2026-12-18\tJumbo Supermarkt\t-31,20\tGroceries";

    const r1 = await POST(
      new NextRequest("http://localhost:3000/api/transactions/import-statement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: pasted, previewOnly: false }),
      })
    );
    expect(r1.status).toBe(200);
    const d1 = await r1.json();
    expect(d1.importedCount).toBe(1);
    expect(d1.format).toBe("PASTE");

    const r2 = await POST(
      new NextRequest("http://localhost:3000/api/transactions/import-statement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: pasted, previewOnly: false }),
      })
    );
    const d2 = await r2.json();
    expect(d2.importedCount).toBe(0);
    expect(d2.duplicateCount).toBe(1);
  });

  it("Portfolio positions CRUD & DCA weighted-average entry price calculation work cleanly", async () => {
    const { POST: posPost } = await import("@/app/api/wealth/positions/route");
    const { PATCH: posPatch, DELETE: posDelete } = await import(
      "@/app/api/wealth/positions/[id]/route"
    );

    const createRes = await posPost(
      new NextRequest("http://localhost:3000/api/wealth/positions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "ASML Holding",
          ticker: "ASML.AS",
          assetType: "STOCK",
          quantity: 1,
          avgEntryPrice: 700,
          currentPrice: 740,
          targetWeightPct: 10,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const id = created.position.id;

    // Log DCA buy: +1 share @ €800 -> new quantity = 2, weighted avg entry = €750
    const buyRes = await posPatch(
      new NextRequest(`http://localhost:3000/api/wealth/positions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log-buy",
          buyQuantity: 1,
          buyPrice: 800,
        }),
      }),
      { params: Promise.resolve({ id }) }
    );
    expect(buyRes.status).toBe(200);
    const bought = await buyRes.json();
    expect(bought.position.quantity).toBe(2);
    expect(bought.position.avgEntryPrice).toBe(750);

    const delRes = await posDelete(
      new NextRequest(`http://localhost:3000/api/wealth/positions/${id}`),
      { params: Promise.resolve({ id }) }
    );
    expect(delRes.status).toBe(200);
  });

  it("Enable Banking config validates & encrypts RSA PEM keys cleanly", async () => {
    const crypto = await import("crypto");
    const { POST: configPost } = await import(
      "@/app/api/integrations/enable-banking/config/route"
    );
    const { GET: settingsGet } = await import("@/app/api/settings/route");

    // 1. Invalid PEM rejected with 400
    const badRes = await configPost(
      new NextRequest("http://localhost:3000/api/integrations/enable-banking/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: "app_invalid_test",
          privateKeyPem: "not-a-pem-key",
        }),
      })
    );
    expect(badRes.status).toBe(400);

    // 2. Valid RSA PEM encrypted & stored
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const okRes = await configPost(
      new NextRequest("http://localhost:3000/api/integrations/enable-banking/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: "app_valid_ing_nl",
          privateKeyPem: privateKey,
        }),
      })
    );
    expect(okRes.status).toBe(200);

    const setRes = await settingsGet(
      new NextRequest("http://localhost:3000/api/settings")
    );
    expect(setRes.status).toBe(200);
    const setData = await setRes.json();
    expect(setData.enableBanking.configured).toBe(true);
    expect(setData.enableBanking.hasPrivateKey).toBe(true);
    expect(setData.enableBanking.callbackUrl).toContain(
      "/api/integrations/enable-banking/callback"
    );
  });

  it("Apple Pay webhook enforces Bearer auth, deduplicates 60s double-fires & reconciles ±4 days with ING settlement", async () => {
    const { POST: webhookPost } = await import(
      "@/app/api/integrations/apple-pay/webhook/route"
    );
    const { POST: secretPost } = await import(
      "@/app/api/integrations/apple-pay/secret/route"
    );
    const { POST: importIngPost } = await import(
      "@/app/api/transactions/import-ing/route"
    );
    const { prisma } = await import("@/lib/prisma");

    // 1. Missing/invalid Bearer token returns 401
    const unauthRes = await webhookPost(
      new NextRequest("http://localhost:3000/api/integrations/apple-pay/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong_apple_pay_token",
        },
        body: JSON.stringify({ merchant: "Albert Heijn", amount: "€14,95" }),
      })
    );
    expect(unauthRes.status).toBe(401);

    // Reveal active encrypted Apple Pay secret
    const secretRes = await secretPost(
      new NextRequest("http://localhost:3000/api/integrations/apple-pay/secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reveal" }),
      })
    );
    expect(secretRes.status).toBe(200);
    const { secret } = await secretRes.json();
    expect(secret).toMatch(/^ap_live_/);

    const ingBefore = await prisma.account.findFirst({ where: { type: "ING" } });
    const startBal = ingBefore!.balance;

    // 2. Valid Apple Pay tap with European currency string ("€18,40")
    const tap1Res = await webhookPost(
      new NextRequest("http://localhost:3000/api/integrations/apple-pay/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          merchant: "Albert Heijn",
          amount: "€18,40",
          card: "ING Betaalpas",
          date: "2026-12-12T14:00:00Z",
        }),
      })
    );
    expect(tap1Res.status).toBe(201);
    const tap1Data = await tap1Res.json();
    expect(tap1Data.deduplicated).toBe(false);
    expect(tap1Data.transaction.amount).toBe(-18.4);
    expect(tap1Data.transaction.source).toBe("apple_pay_shortcut");
    expect(tap1Data.transaction.reconciliationStatus).toBe("pending_settlement");
    expect(tap1Data.transaction.category).toBe("Groceries");
    expect(tap1Data.accountBalance).toBeCloseTo(startBal - 18.4, 2);

    // 3. Immediate double-fire within 60s is deduplicated without double-subtracting balance
    const dupRes = await webhookPost(
      new NextRequest("http://localhost:3000/api/integrations/apple-pay/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          merchant: "Albert Heijn",
          amount: "€18,40",
          card: "ING Betaalpas",
          date: "2026-12-12T14:00:05Z",
        }),
      })
    );
    expect(dupRes.status).toBe(200);
    const dupData = await dupRes.json();
    expect(dupData.deduplicated).toBe(true);
    expect(dupData.accountBalance).toBeCloseTo(startBal - 18.4, 2);

    // 4. Official ING CSV settles 2 days later (within ±4 days) -> merges instead of duplicating!
    const settledCsv = [
      '"Datum","Naam / Omschrijving","Rekening","Tegenrekening","Code","Af Bij","Bedrag (EUR)","Mutatiesoort","Mededelingen"',
      '"20261214","Albert Heijn","NL00DEMO0123456789","","BA","Af","18,40","Betaalautomaat","Pasvolgnr:004 Apple Pay"',
    ].join("\n");

    const csvRes = await importIngPost(
      new NextRequest("http://localhost:3000/api/transactions/import-ing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText: settledCsv, previewOnly: false }),
      })
    );
    expect(csvRes.status).toBe(200);
    const csvData = await csvRes.json();
    expect(csvData.reconciledApplePay).toBe(1);
    expect(csvData.importedCount).toBe(0);

    // Verify strictly 1 transaction exists for -€18.40 and it is now settled
    const matchedRows = await prisma.transaction.findMany({
      where: { amount: -18.4, accountId: ingBefore!.id },
    });
    expect(matchedRows).toHaveLength(1);
    expect(matchedRows[0].id).toBe(tap1Data.transaction.id);
    expect(matchedRows[0].reconciliationStatus).toBe("settled");
    expect(matchedRows[0].source).toBe("ING_CSV");

    // Account balance was never double-subtracted
    const ingAfter = await prisma.account.findUnique({ where: { id: ingBefore!.id } });
    expect(ingAfter!.balance).toBeCloseTo(startBal - 18.4, 2);
  });

  it("Gmail Apps Script webhook enforces Bearer auth, parses invoices & deduplicates repeat messageIds", async () => {
    const { POST: gmailWhPost } = await import(
      "@/app/api/integrations/gmail/webhook/route"
    );
    const { POST: gmailSecretPost } = await import(
      "@/app/api/integrations/gmail/secret/route"
    );

    // 1. Unauthorized without valid Bearer secret
    const badRes = await gmailWhPost(
      new NextRequest("http://localhost:3000/api/integrations/gmail/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong_gm_secret",
        },
        body: JSON.stringify({
          from: "noreply@infomedics.nl",
          subject: "Uw rekening van Infomedics",
          snippet: "Totaalbedrag €49,50 betalingskenmerk 66655544433322",
        }),
      })
    );
    expect(badRes.status).toBe(401);

    // Reveal encrypted Gmail webhook secret
    const secRes = await gmailSecretPost(
      new NextRequest("http://localhost:3000/api/integrations/gmail/secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reveal" }),
      })
    );
    expect(secRes.status).toBe(200);
    const { secret } = await secRes.json();
    expect(secret).toMatch(/^gm_live_/);

    const payload = {
      messageId: "gas_msg_test_001",
      from: "noreply@infomedics.nl",
      subject: "Factuur tandarts Infomedics",
      snippet:
        "Te betalen bedrag: €49,50 voor 28-12-2026. Betalingskenmerk: 66655544433322. Tandarts controle.",
    };

    const okRes = await gmailWhPost(
      new NextRequest("http://localhost:3000/api/integrations/gmail/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify(payload),
      })
    );
    expect(okRes.status).toBe(201);
    const okData = await okRes.json();
    expect(okData.invoice.vendor).toBe("Infomedics");
    expect(okData.invoice.amount).toBe(49.5);
    expect(okData.invoice.paymentReference).toBe("66655544433322");

    // Repeat webhook with identical messageId deduplicates cleanly
    const dupRes = await gmailWhPost(
      new NextRequest("http://localhost:3000/api/integrations/gmail/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify(payload),
      })
    );
    expect(dupRes.status).toBe(200);
    const dupData = await dupRes.json();
    expect(dupData.deduplicated).toBe(true);
  });

  it("Unified autonomous sync orchestrator enforces CRON_SECRET, upserts daily snapshot & logs SyncRun", async () => {
    const prevCron = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "cron_test_secret_abc123";
    try {
      const { GET: cronSyncGet } = await import("@/app/api/cron/sync-all/route");
      const { POST: manualSyncPost } = await import("@/app/api/sync/all/route");
      const { prisma } = await import("@/lib/prisma");

      // 1. Rejects missing/invalid CRON_SECRET with 401
      const unauth = await cronSyncGet(
        new NextRequest("http://localhost:3000/api/cron/sync-all")
      );
      expect(unauth.status).toBe(401);

      // 2. Authorized cron runs cleanly and writes SyncRun
      const okCron = await cronSyncGet(
        new NextRequest("http://localhost:3000/api/cron/sync-all", {
          headers: { Authorization: "Bearer cron_test_secret_abc123" },
        })
      );
      expect(okCron.status).toBe(200);
      const cronData = await okCron.json();
      expect(cronData.ok).toBe(true);
      expect(cronData.runId).toBeTruthy();

      const snapCountBefore = await prisma.wealthSnapshot.count();

      // 3. Manual Sync All re-runs same day without duplicating today's daily WealthSnapshot
      const manualRes = await manualSyncPost();
      expect(manualRes.status).toBe(200);
      const manualData = await manualRes.json();
      expect(manualData.ok).toBe(true);

      const snapCountAfter = await prisma.wealthSnapshot.count();
      expect(snapCountAfter).toBe(snapCountBefore);
    } finally {
      process.env.CRON_SECRET = prevCron;
    }
  });

  it("requireApiAuth() rejects unauthenticated API calls with 401 when LOCAL_SINGLE_USER_MODE=false", async () => {
    const prevMode = process.env.LOCAL_SINGLE_USER_MODE;
    process.env.LOCAL_SINGLE_USER_MODE = "false";
    try {
      const { requireApiAuth } = await import("@/lib/api-auth");
      const res = await requireApiAuth();
      expect(res).not.toBeNull();
      expect(res?.status).toBe(401);
    } finally {
      process.env.LOCAL_SINGLE_USER_MODE = prevMode;
    }
  });

  it("Batch auto-categorization, undo-batch, similar-merchant detection & idempotent seed purge work safely", async () => {
    const { POST: rulesPost } = await import("@/app/api/rules/route");
    const { PATCH: txPatch } = await import("@/app/api/transactions/[id]/route");
    const { purgeSeedTransactions } = await import("@/lib/seed-cleanup");
    const { prisma } = await import("@/lib/prisma");

    const ingAcc = await prisma.account.findFirst({ where: { type: "ING" } });
    expect(ingAcc).not.toBeNull();

    // Create 2 uncategorized Dutch merchant rows + 1 live Enable Banking row
    const campus1 = await prisma.transaction.create({
      data: {
        accountId: ingAcc!.id,
        date: new Date("2026-12-10T12:00:00Z"),
        counterparty: "Campus Foodcourt 1140",
        description: "Betaalautomaat",
        amount: -6.5,
        type: "EXPENSE",
        category: "Uncategorized",
        source: "enable_banking",
        externalId: "eb_live_campus_1",
      },
    });
    const campus2 = await prisma.transaction.create({
      data: {
        accountId: ingAcc!.id,
        date: new Date("2026-12-11T12:00:00Z"),
        counterparty: "Campus Foodcourt 1141",
        description: "Betaalautomaat",
        amount: -4.2,
        type: "EXPENSE",
        category: "Uncategorized",
        source: "enable_banking",
        externalId: "eb_live_campus_2",
      },
    });
    const custom1 = await prisma.transaction.create({
      data: {
        accountId: ingAcc!.id,
        date: new Date("2026-12-11T13:00:00Z"),
        counterparty: "Campus Roastery 01",
        description: "Espresso",
        amount: -3.1,
        type: "EXPENSE",
        category: "Uncategorized",
        source: "MANUAL",
      },
    });
    const custom2 = await prisma.transaction.create({
      data: {
        accountId: ingAcc!.id,
        date: new Date("2026-12-11T14:00:00Z"),
        counterparty: "Campus Roastery 02",
        description: "Cappuccino",
        amount: -3.5,
        type: "EXPENSE",
        category: "Uncategorized",
        source: "MANUAL",
      },
    });

    // 1. Inline PATCH detects similar merchant prefix
    const patchRes = await txPatch(
      new NextRequest(`http://localhost:3000/api/transactions/${custom1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "Dining" }),
      }),
      { params: Promise.resolve({ id: custom1.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.similarCount).toBe(1);
    expect(patchData.suggestedPattern).toBe("Campus Roastery");

    // 2. Batch auto-categorize uncategorized Dutch merchants + undo
    const batchRes = await rulesPost(
      new NextRequest("http://localhost:3000/api/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "auto-categorize-uncategorized" }),
      })
    );
    expect(batchRes.status).toBe(200);
    const batchData = await batchRes.json();
    expect(batchData.updatedIds).toContain(campus1.id);
    expect(batchData.updatedIds).toContain(campus2.id);

    const undoRes = await rulesPost(
      new NextRequest("http://localhost:3000/api/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "undo-batch", updates: batchData.previousStates }),
      })
    );
    expect(undoRes.status).toBe(200);
    const reverted = await prisma.transaction.findUnique({ where: { id: campus1.id } });
    expect(reverted?.category).toBe("Uncategorized");

    // 3. Seed cleanup deletes ONLY seeded ING_CSV rows and preserves enable_banking & MANUAL rows
    const purge1 = await purgeSeedTransactions(prisma, { requireLiveSyncData: true });
    expect(purge1.deletedCount).toBeGreaterThan(0);

    const purge2 = await purgeSeedTransactions(prisma, { requireLiveSyncData: true });
    expect(purge2.matchedCount).toBe(0);
    expect(purge2.deletedCount).toBe(0);

    const preservedLive = await prisma.transaction.findMany({
      where: { id: { in: [campus1.id, campus2.id, custom1.id, custom2.id] } },
    });
    expect(preservedLive).toHaveLength(4);
  });
});
