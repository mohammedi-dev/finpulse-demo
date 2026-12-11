import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  buildAppsScriptCode,
  formatAppsScriptSearchQuery,
} from "@/lib/integrations/gmail-webhook";
import { resetDemoStore } from "@/lib/demo-data";

describe("Gmail Apps Script Query Precedence & Code.gs Builder", () => {
  it("wraps OR clauses in parentheses before appending newer_than:30d", () => {
    expect(formatAppsScriptSearchQuery("label:Finances OR from:(Infomedics OR fbto)")).toBe(
      "(label:Finances OR from:(Infomedics OR fbto)) newer_than:30d"
    );
    expect(
      formatAppsScriptSearchQuery("(label:Finances OR from:(Infomedics OR fbto)) newer_than:30d")
    ).toBe("(label:Finances OR from:(Infomedics OR fbto)) newer_than:30d");
  });

  it("embeds parenthesized SEARCH_QUERY into generated Code.gs snippet", () => {
    const code = buildAppsScriptCode({
      webhookUrl: "https://demo.finpulse.app/api/integrations/gmail/webhook",
      secret: "gm_test_placeholder",
      query: "label:Finances OR from:(Infomedics OR fbto)",
    });
    expect(code).toContain(
      'const SEARCH_QUERY = "(label:Finances OR from:(Infomedics OR fbto)) newer_than:30d";'
    );
  });
});

describe("Zero-DB DEMO_MODE=true API & Security Gateways", () => {
  let prevDemo: string | undefined;
  let prevPubDemo: string | undefined;
  let prevDbUrl: string | undefined;

  beforeEach(() => {
    prevDemo = process.env.DEMO_MODE;
    prevPubDemo = process.env.NEXT_PUBLIC_DEMO_MODE;
    prevDbUrl = process.env.DATABASE_URL;
    process.env.DEMO_MODE = "true";
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    delete process.env.DATABASE_URL;
    resetDemoStore();
  });

  afterEach(() => {
    if (prevDemo === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = prevDemo;
    if (prevPubDemo === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE;
    else process.env.NEXT_PUBLIC_DEMO_MODE = prevPubDemo;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  });

  it("serves synthetic zero-DB responses across core GET & sync endpoints without DATABASE_URL", async () => {
    const { GET: dashGet } = await import("@/app/api/dashboard/route");
    const { GET: txGet } = await import("@/app/api/transactions/route");
    const { GET: invGet } = await import("@/app/api/invoices/route");
    const { GET: wealthGet } = await import("@/app/api/wealth/route");
    const { GET: settingsGet } = await import("@/app/api/settings/route");
    const { GET: syncStatusGet } = await import("@/app/api/sync/status/route");
    const { POST: syncAllPost } = await import("@/app/api/sync/all/route");
    const { GET: healthGet } = await import("@/app/api/health/route");
    const { GET: budgetsGet } = await import("@/app/api/budgets/route");
    const { GET: searchGet } = await import("@/app/api/search/route");

    const dashRes = await dashGet();
    expect(dashRes.status).toBe(200);
    const dash = await dashRes.json();
    expect(dash.accounts[0].iban).toBe("NL00DEMO0123456789");
    expect(dash.kpis.totalNetWorth).toBeGreaterThan(0);
    expect(dash.syncHealth.sources.gmail.mode).toBe("apps_script");
    expect(dash.syncHealth.sources.gmail.state).toBe("synced");

    const txRes = await txGet(new NextRequest("http://localhost:3000/api/transactions"));
    expect(txRes.status).toBe(200);
    const txData = await txRes.json();
    expect(txData.transactions.length).toBeGreaterThan(10);

    const invRes = await invGet(new NextRequest("http://localhost:3000/api/invoices"));
    expect(invRes.status).toBe(200);
    const invData = await invRes.json();
    expect(invData.gmailStatus.mode).toBe("apps_script");
    expect(invData.gmailStatus.oauthConfigured).toBe(false);

    const wealthRes = await wealthGet();
    expect(wealthRes.status).toBe(200);
    const wealthData = await wealthRes.json();
    expect(wealthData.portfolioPositions).toHaveLength(2);

    const setRes = await settingsGet(new NextRequest("http://localhost:3000/api/settings"));
    expect(setRes.status).toBe(200);
    const setData = await setRes.json();
    expect(setData.demoMode).toBe(true);
    expect(setData.gmail.mode).toBe("apps_script");
    expect(setData.applePay.maskedSecret).toContain("Hidden in Demo Mode");

    const statusRes = await syncStatusGet();
    expect(statusRes.status).toBe(200);
    const statusData = await statusRes.json();
    expect(statusData.sources.gmail.mode).toBe("apps_script");
    expect(statusData.sources.gmail.state).toBe("synced");

    const syncRes = await syncAllPost();
    expect(syncRes.status).toBe(200);
    const syncData = await syncRes.json();
    expect(syncData.ok).toBe(true);
    expect(syncData.demoMode).toBe(true);

    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);
    const healthData = await healthRes.json();
    expect(healthData.database).toBe("demo-memory");

    const budgetRes = await budgetsGet();
    expect(budgetRes.status).toBe(200);

    const searchRes = await searchGet(new NextRequest("http://localhost:3000/api/search?q=Supermarkt"));
    expect(searchRes.status).toBe(200);
    const searchData = await searchRes.json();
    expect(searchData.transactions.length).toBeGreaterThan(0);
  });

  it("supports interactive Demo Mode mutations in memory & Apps Script push status without OAuth error", async () => {
    const { PATCH: txPatch } = await import("@/app/api/transactions/[id]/route");
    const { POST: invPay } = await import("@/app/api/invoices/[id]/pay/route");
    const { POST: gmailSyncPost } = await import("@/app/api/sync/gmail/route");

    // 1. Gmail sync in Apps Script push mode returns pushMode: true with no OAuth error
    const gmailRes = await gmailSyncPost(
      new NextRequest("http://localhost:3000/api/sync/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync" }),
      })
    );
    expect(gmailRes.status).toBe(200);
    const gmailData = await gmailRes.json();
    expect(gmailData.ok).toBe(true);
    expect(gmailData.pushMode).toBe(true);
    expect(gmailData.mode).toBe("apps_script");

    // 2. Inline transaction category update in Demo Mode
    const { GET: txGet } = await import("@/app/api/transactions/route");
    const txList = await (
      await txGet(new NextRequest("http://localhost:3000/api/transactions"))
    ).json();
    const uncat = txList.transactions.find(
      (t: { category: string }) => t.category === "Uncategorized"
    );
    expect(uncat).toBeTruthy();

    const patchRes = await txPatch(
      new NextRequest(`http://localhost:3000/api/transactions/${uncat.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "Groceries" }),
      }),
      { params: Promise.resolve({ id: uncat.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.transaction.category).toBe("Groceries");

    // 3. Simulated Mark Paid on synthetic invoice
    const payRes = await invPay(
      new NextRequest("http://localhost:3000/api/invoices/demo_inv_dental/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: "demo_acc_ing" }),
      }),
      { params: Promise.resolve({ id: "demo_inv_dental" }) }
    );
    expect(payRes.status).toBe(200);
    const paid = await payRes.json();
    expect(paid.invoice.status).toBe("PAID");
  });

  it("blocks all external side-effect endpoints with HTTP 403 in Demo Mode", async () => {
    const { POST: ebConfig } = await import("@/app/api/integrations/enable-banking/config/route");
    const { POST: ebConnect } = await import("@/app/api/integrations/enable-banking/connect/route");
    const { POST: ebSync } = await import("@/app/api/integrations/enable-banking/sync/route");
    const { PATCH: apConfig } = await import("@/app/api/integrations/apple-pay/config/route");
    const { POST: apSecret } = await import("@/app/api/integrations/apple-pay/secret/route");
    const { POST: apWebhook } = await import("@/app/api/integrations/apple-pay/webhook/route");
    const { POST: gmSecret } = await import("@/app/api/integrations/gmail/secret/route");
    const { POST: gmWebhook } = await import("@/app/api/integrations/gmail/webhook/route");
    const { POST: trWebhook } = await import("@/app/api/integrations/trade-republic/route");
    const { GET: cronDigest } = await import("@/app/api/cron/daily-digest/route");
    const { GET: cronSync } = await import("@/app/api/cron/sync-all/route");
    const { POST: restorePost } = await import("@/app/api/export/restore/route");
    const { POST: gmailPing } = await import("@/app/api/sync/gmail/route");

    const responses = await Promise.all([
      ebConfig(new NextRequest("http://localhost:3000/api/integrations/enable-banking/config", { method: "POST" })),
      ebConnect(new NextRequest("http://localhost:3000/api/integrations/enable-banking/connect", { method: "POST" })),
      ebSync(),
      apConfig(new NextRequest("http://localhost:3000/api/integrations/apple-pay/config", { method: "PATCH" })),
      apSecret(new NextRequest("http://localhost:3000/api/integrations/apple-pay/secret", { method: "POST" })),
      apWebhook(new NextRequest("http://localhost:3000/api/integrations/apple-pay/webhook", { method: "POST" })),
      gmSecret(new NextRequest("http://localhost:3000/api/integrations/gmail/secret", { method: "POST" })),
      gmWebhook(new NextRequest("http://localhost:3000/api/integrations/gmail/webhook", { method: "POST" })),
      trWebhook(new NextRequest("http://localhost:3000/api/integrations/trade-republic", { method: "POST" })),
      cronDigest(new NextRequest("http://localhost:3000/api/cron/daily-digest")),
      cronSync(new NextRequest("http://localhost:3000/api/cron/sync-all")),
      restorePost(new NextRequest("http://localhost:3000/api/export/restore", { method: "POST" })),
      gmailPing(
        new NextRequest("http://localhost:3000/api/sync/gmail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "test-webhook-ping" }),
        })
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.demoMode).toBe(true);
    }
  });
});
