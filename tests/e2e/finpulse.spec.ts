import { test, expect, type Page } from "@playwright/test";
import path from "path";
import fs from "fs";

const SCREENSHOT_DIR = path.join(process.cwd(), "screenshots");

function attachErrorCollectors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const badResponses: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("response", (res) => {
    const status = res.status();
    if (status === 404 || status >= 500) {
      badResponses.push(`${status} ${res.url()}`);
    }
  });

  return {
    assertClean: () => {
      expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
      expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
      expect(badResponses, `404/5xx responses: ${badResponses.join("; ")}`).toEqual([]);
    },
  };
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `Horizontal overflow detected: ${overflow}px`).toBeLessThanOrEqual(2);
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("FinPulse Phase 2 Full-Stack E2E & Visual Verification", () => {
  test("1. All 6 pages load cleanly on Desktop (1440x900) & Mobile (390x844) with zero errors or overflow", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const tracker = attachErrorCollectors(page);
    const routes = [
      { path: "/", name: "dashboard", heading: "Financial Command Center" },
      { path: "/transactions", name: "transactions", heading: "Transactions Ledger" },
      { path: "/invoices", name: "invoices", heading: "Invoices & Gmail Scanner" },
      { path: "/wealth", name: "wealth", heading: "Wealth & Trade Republic" },
      { path: "/forecast", name: "forecast", heading: "2027 Forecast & Goal Simulator" },
      { path: "/settings", name: "settings", heading: "Settings & Integration Setup" },
    ];

    // Desktop pass (1440x900)
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const r of routes) {
      await page.goto(r.path, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { name: r.heading })).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `desktop-${r.name}.png`),
        fullPage: true,
      });
    }

    // Mobile pass (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    for (const r of routes) {
      await page.goto(r.path, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { name: r.heading })).toBeVisible();
      await assertNoHorizontalOverflow(page);
      if (r.path === "/") {
        const mobileAxisCheck = await page.evaluate(() => {
          const container = document.querySelector('[data-testid="ing-runway-timeline"]');
          if (!container) return { found: false, overlaps: false };
          const texts = Array.from(container.querySelectorAll("svg text"));
          const todayEl = texts.find((t) => t.textContent?.trim() === "Today");
          const yTicks = texts.filter((t) => (t.textContent ?? "").includes("€"));
          if (!todayEl || yTicks.length === 0) return { found: false, overlaps: false };
          const todayRect = todayEl.getBoundingClientRect();
          const overlaps = yTicks.some((y) => {
            const yr = y.getBoundingClientRect();
            return !(
              yr.right < todayRect.left ||
              yr.left > todayRect.right ||
              yr.bottom < todayRect.top ||
              yr.top > todayRect.bottom
            );
          });
          return { found: true, overlaps };
        });
        expect(mobileAxisCheck.found).toBe(true);
        expect(mobileAxisCheck.overlaps).toBe(false);
      }
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `mobile-${r.name}.png`),
        fullPage: true,
      });
    }

    tracker.assertClean();
  });

  test("2. Global Privacy Mode (H & Shift+P + reload persistence) & Command Palette (Ctrl+K)", async ({
    page,
  }) => {
    const tracker = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Trigger Privacy Mode via H shortcut & verify persistence across reload + chart tooltip masking
    await page.keyboard.press("h");
    await expect(page.getByTestId("privacy-mode-badge")).toBeVisible();
    await expect(page.getByTestId("kpi-true-available-cash")).toHaveAttribute(
      "data-privacy-blurred",
      "true"
    );

    // Hover over Runway chart to trigger GlassChartTooltip & verify strict Privacy Mode masking
    const runwayBox = await page
      .locator('[data-testid="ing-runway-timeline"] svg')
      .first()
      .boundingBox();
    if (runwayBox) {
      await page.mouse.move(
        runwayBox.x + runwayBox.width * 0.5,
        runwayBox.y + runwayBox.height * 0.5
      );
      const tooltip = page.getByTestId("glass-chart-tooltip");
      if (await tooltip.isVisible().catch(() => false)) {
        await expect(tooltip).toHaveAttribute("data-privacy-blurred", "true");
        await expect(tooltip).toContainText("€••••");
      }
    }

    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("privacy-mode-badge")).toBeVisible();
    await expect(page.getByTestId("kpi-true-available-cash")).toHaveAttribute(
      "data-privacy-blurred",
      "true"
    );

    // Unblur cleanly via Shift+P
    await page.keyboard.press("Shift+P");
    await expect(page.getByTestId("privacy-mode-badge")).toBeHidden();
    await expect(page.getByTestId("kpi-true-available-cash")).toHaveAttribute(
      "data-privacy-blurred",
      "false"
    );

    // Open Command Palette via Ctrl+K, capture visual state, search & navigate to Forecast
    await page.keyboard.press("Control+k");
    await expect(page.getByTestId("command-palette")).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-cmdk.png"),
      fullPage: false,
    });
    await page.getByTestId("command-palette-input").fill("Forecast");
    await page.getByText("2027 Forecast & Goal Simulator").click();
    await expect(page).toHaveURL(/\/forecast/);
    await expect(
      page.getByRole("heading", { name: "2027 Forecast & Goal Simulator" })
    ).toBeVisible();

    tracker.assertClean();
  });

  test("3. Dashboard: accurate goal pace badges, maxed-year healthcare, runway chart & invoice actions", async ({
    page,
  }) => {
    const tracker = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    await expect(page.getByTestId("kpi-true-available-cash")).toContainText("€853.64");
    await expect(page.getByTestId("kpi-net-worth")).toContainText("€2,087.00");

    // €0.00 goals display "Not Started" instead of "On Track"
    await expect(page.getByTestId("goal-card-goal_deductible_2027")).toContainText(
      "Not Started"
    );
    await expect(page.getByTestId("goal-card-goal_summer_travel")).toContainText("On Track");

    // 2026 deductible is 100% committed — must NOT prompt reserve logging for 2026
    await expect(page.getByTestId("hc-maxed-notice-2026")).toBeVisible();
    await expect(page.getByTestId("log-reserve-2026")).toHaveCount(0);

    // Toggle Healthcare year 2027 & log €33.33 monthly reserve in 1 click
    await page.getByRole("button", { name: "2027", exact: true }).click();
    await expect(page.getByText("2027 Mandatory Deductible")).toBeVisible();
    await expect(page.getByText("€0.00 / €250.00")).toBeVisible();
    await page.getByTestId("log-reserve-2027").click();
    await expect(page.getByTestId("hc-reserved-2027")).toContainText("€33.33");

    // Verify 30-day ING Checking Runway chart, Safe-to-Spend Daily pulse, Sync Health popover & Runway Inspector
    await expect(page.getByTestId("financial-insights-strip")).toBeVisible();
    await expect(page.getByTestId("ing-runway-timeline")).toBeVisible();
    await expect(page.getByTestId("kpi-safe-to-spend")).toBeVisible();
    await expect(page.getByTestId("dashboard-sync-all-btn")).toBeVisible();

    // Verify Runway X-axis "Today" and Y-axis "€0" (or lowest tick) do not overlap
    const axisCheck = await page.evaluate(() => {
      const container = document.querySelector('[data-testid="ing-runway-timeline"]');
      if (!container) return { found: false, overlaps: false };
      const texts = Array.from(container.querySelectorAll("svg text"));
      const todayEl = texts.find((t) => t.textContent?.trim() === "Today");
      const yTicks = texts.filter((t) => (t.textContent ?? "").includes("€"));
      if (!todayEl || yTicks.length === 0) return { found: false, overlaps: false };
      const todayRect = todayEl.getBoundingClientRect();
      const overlaps = yTicks.some((y) => {
        const yr = y.getBoundingClientRect();
        return !(
          yr.right < todayRect.left ||
          yr.left > todayRect.right ||
          yr.bottom < todayRect.top ||
          yr.top > todayRect.bottom
        );
      });
      return { found: true, overlaps };
    });
    expect(axisCheck.found).toBe(true);
    expect(axisCheck.overlaps).toBe(false);

    // Open & close Runway schedule event Inspector Drawer with Esc
    await page.getByTestId("toggle-runway-schedule-btn").click();
    await page.getByTestId("runway-event-0").click();
    await expect(page.getByTestId("inspector-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("inspector-drawer")).toBeHidden();

    // Open Live Sync Health Popover & verify Gmail deep link
    await page.getByTestId("sync-health-popover-trigger").click();
    await expect(page.getByTestId("sync-health-popover")).toBeVisible();
    await page.getByRole("link", { name: /Gmail Invoice Scanner/i }).click();
    await expect(page).toHaveURL(/focus=gmail-apps-script/);
    await expect(page.getByTestId("gmail-webhook-url")).toBeVisible();
    await page.goto("/", { waitUntil: "networkidle" });

    // Quick account transfer TR Cash -> ING Checking (€100) keeps Net Worth invariant
    await page.getByTestId("dashboard-transfer-btn").click();
    await page.getByTestId("transfer-amount-input").fill("100.00");
    await page.getByTestId("confirm-transfer-btn").click();
    await expect(page.getByText(/Transferred €100.00/i).first()).toBeVisible();
    await expect(page.getByTestId("kpi-net-worth")).toContainText("€2,087.00");

    // Split FBTO invoice into 3 installments
    const fbtoRow = page.getByTestId("dashboard-invoice-inv_fbto_dec2026");
    await fbtoRow.getByRole("button", { name: /Plan/i }).click();
    await expect(page.getByText("Create Payment Plan")).toBeVisible();
    await page.getByRole("button", { name: /Activate 3x Payment Plan/i }).click();
    await expect(page.getByText(/Created 3-month payment plan/i).first()).toBeVisible();

    // Mark Infomedics paid from ING Checking
    const infoRow = page.getByTestId("dashboard-invoice-inv_infomedics_dec2026");
    await infoRow.getByRole("button", { name: "Mark Paid" }).click();
    await expect(page.getByText("Mark Invoice Paid")).toBeVisible();
    await page.getByRole("button", { name: "Confirm Payment" }).click();
    await expect(page.getByText(/Marked Infomedics/i).first()).toBeVisible();

    // Pending bills count drops from 2 to 1; Net Worth drops by €124 (2087 -> 1963)
    await expect(page.getByTestId("kpi-pending-bills")).toContainText("(1 open)");
    await expect(page.getByTestId("kpi-net-worth")).toContainText("€1,963.00");

    tracker.assertClean();
  });

  test("4. Transactions: custom month switcher, ING CSV import & SHA-256 deduplication", async ({
    page,
  }) => {
    const tracker = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/transactions", { waitUntil: "networkidle" });

    // Custom Month Switcher + Summary Ribbon + Ledger/Insights tabs + Inspector Drawer + Auto-Rules Manager Drawer
    await expect(page.getByTestId("month-switcher")).toBeVisible();
    await expect(page.getByTestId("tx-summary-spend")).toBeVisible();
    await expect(page.getByTestId("tx-summary-net")).toBeVisible();

    // Click first transaction row to open Slide-Over Inspector Drawer, capture visual state, close with Esc
    await page.locator('[data-testid^="tx-row-"]').first().click();
    await expect(page.getByTestId("inspector-drawer")).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-transactions-inspector.png"),
      fullPage: false,
    });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("inspector-drawer")).toBeHidden();

    // Inline category change triggers "Apply to Similar + Save Rule" floating pill
    const firstSelect = page.locator('[data-testid^="tx-row-"] select').first();
    const initialCat = await firstSelect.inputValue();
    const nextCat = initialCat === "Shopping" ? "Dining" : "Shopping";
    await firstSelect.selectOption(nextCat);
    const similarToast = page.getByTestId("similar-rule-toast");
    if (await similarToast.isVisible({ timeout: 2500 }).catch(() => false)) {
      await page.getByTestId("dismiss-similar-rule-btn").click();
      await expect(similarToast).toBeHidden();
    }
    await firstSelect.selectOption(initialCat);
    const revertToast = page.getByTestId("similar-rule-toast");
    if (await revertToast.isVisible({ timeout: 1500 }).catch(() => false)) {
      await page.getByTestId("dismiss-similar-rule-btn").click();
    }

    await page.getByTestId("tx-tab-insights").click();
    await expect(page.getByTestId("budget-envelopes-grid")).toBeVisible();
    await expect(page.getByTestId("period-comparison-delta")).toBeVisible();
    await page.getByTestId("tx-tab-ledger").click();
    await page.getByRole("button", { name: "Oct 2026", exact: true }).click();
    await page.getByRole("button", { name: "All Time", exact: true }).click();

    await page.getByTestId("manage-rules-btn").click();
    await expect(
      page.getByRole("heading", { name: "Auto-Categorization Rules" })
    ).toBeVisible();
    await page.getByRole("button", { name: "Close drawer" }).click();

    const sampleCsv = path.join(process.cwd(), "samples", "ing_sample.csv");
    const sampleXlsx = path.join(process.cwd(), "samples", "ing_sample.xlsx");

    // First import (CSV): 5 new rows, 0 duplicates
    await page.getByTestId("import-statement-btn").click();
    await page.getByTestId("ing-csv-input").setInputFiles(sampleCsv);
    await expect(page.getByTestId("ing-csv-preview")).toContainText("5");
    await page.getByRole("button", { name: /Import 5 Transactions/i }).click();
    await expect(page.getByText(/Imported 5 transactions from CSV/i).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Import Bank Statement" })
    ).toBeHidden();

    // Second import (same CSV): 0 new, 5 duplicates skipped
    await page.getByTestId("import-statement-btn").click();
    await expect(
      page.getByRole("heading", { name: "Import Bank Statement" })
    ).toBeVisible();
    await page.getByTestId("ing-csv-input").setInputFiles(sampleCsv);
    await expect(page.getByTestId("ing-csv-preview")).toContainText("Duplicates Skipped");
    await expect(page.getByRole("button", { name: /Import 0 Transactions/i })).toBeVisible();

    // Third import (Excel .xlsx): detects EXCEL format cleanly
    await page.getByTestId("ing-csv-input").setInputFiles(sampleXlsx);
    await expect(page.getByTestId("ing-csv-preview")).toContainText("EXCEL");
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByPlaceholder("Search merchant or note...").fill("NS Groep");
    await expect(page.getByText("NS Groep IZ")).toBeVisible();

    tracker.assertClean();
  });

  test("5. Invoices: copy Betalingskenmerk, Test Email Parser & Sync Gmail check", async ({
    page,
  }) => {
    const tracker = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices", { waitUntil: "networkidle" });

    // One-click copy Betalingskenmerk button on FBTO invoice
    await page.getByTestId("copy-ref-inv_fbto_dec2026").click();
    await expect(page.getByText(/Copied betalingskenmerk 99000000100002/i)).toBeVisible();

    // Email Parser simulator via clean overflow menu
    await page.getByTestId("invoices-more-menu-btn").click();
    await page.getByTestId("open-email-parser-btn").click();
    await page.getByRole("button", { name: /Infomedics — 1st Reminder/i }).click();
    await page.getByRole("button", { name: "Preview Extraction" }).click();
    await expect(page.getByTestId("parsed-email-preview")).toContainText("€89.50");
    await expect(page.getByTestId("parsed-email-preview")).toContainText("66698765432109");

    await page.getByRole("button", { name: /Parse & Create Invoice/i }).click();
    await expect(page.getByText("€89.50", { exact: true })).toBeVisible();

    // Test PDF Invoice Dropzone via clean overflow menu
    const samplePdf = path.join(process.cwd(), "samples", "infomedics_sample.pdf");
    await page.getByTestId("invoices-more-menu-btn").click();
    await page.getByTestId("open-pdf-dropzone-btn").click();
    await page.getByTestId("pdf-invoice-input").setInputFiles(samplePdf);
    await expect(page.getByTestId("pdf-parsed-preview")).toContainText("€74.25");
    await expect(page.getByTestId("pdf-parsed-preview")).toContainText("66671122334455");
    await page.getByRole("button", { name: /Create Invoice from PDF/i }).click();
    await expect(page.getByText("€74.25", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: /Sync Gmail/i }).click();
    await expect(page.getByTestId("gmail-apps-script-status-modal")).toBeVisible();
    await expect(page.getByTestId("gmail-apps-script-status-modal")).toContainText(
      "Google Apps Script (Zero-Expiry Push)"
    );
    await page.getByRole("button", { name: "Close", exact: true }).click();

    tracker.assertClean();
  });

  test("6. Wealth: Portfolio Manager (DCA buy & allocator), Sync drawer & Trade Republic webhook", async ({
    page,
  }) => {
    const tracker = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/wealth", { waitUntil: "networkidle" });

    // Verify Trade Republic Portfolio Manager table, pluralization & live P&L
    await expect(page.getByTestId("portfolio-positions-table")).toBeVisible();
    await expect(page.getByTestId("portfolio-total-pnl")).toBeVisible();
    await expect(page.getByTestId("wealth-tracked-etf-count")).toContainText("2 tracked ETFs");

    // Open Cash Allocator and verify target split renders
    await page.getByTestId("toggle-cash-allocator-btn").click();
    await expect(page.getByTestId("cash-allocator-panel")).toBeVisible();
    await page.getByTestId("toggle-cash-allocator-btn").click();

    // Open collapsible Sync & Webhook drawer via clean overflow menu
    await page.getByTestId("wealth-more-menu-btn").click();
    await page.getByTestId("open-sync-drawer-btn").click();
    await page.getByTestId("tr-webhook-test-btn").click();
    await expect(page.getByText(/Webhook POST succeeded/i).first()).toBeVisible();
    await expect(page.getByTestId("wealth-tr-cash")).toContainText("€1,025.00");
    await expect(page.getByTestId("wealth-tr-invest")).toContainText("€865.00");
    // Market Drift reconciliation row appears when €865 > €840 tracked ETFs
    await expect(page.getByText("Unallocated / Market Drift")).toBeVisible();

    tracker.assertClean();
  });

  test("7. Forecast Presets + Vakantiegeld toggle & Settings autofill/export checks", async ({
    page,
  }) => {
    const tracker = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Forecast presets, Zorgtoeslag Guard & Vakantiegeld toggle
    await page.goto("/forecast", { waitUntil: "networkidle" });
    await expect(page.getByTestId("zorgtoeslag-guard-card")).toBeVisible();
    await page.getByTestId("preset-hustle").click();
    await expect(page.getByTestId("slider-variable-value")).toContainText("€300.00/mo");

    const bufferWithVak = await page.getByTestId("forecast-post-trip-buffer").textContent();
    await page.getByTestId("toggle-vakantiegeld").click();
    const bufferWithoutVak = await page
      .getByTestId("forecast-post-trip-buffer")
      .textContent();
    expect(bufferWithoutVak).not.toEqual(bufferWithVak);

    await page.getByTestId("preset-car_trip").click();
    await expect(page.getByText("Car", { exact: true })).toBeVisible();

    // Settings tabbed navigation: Integrations (Enable Banking + Apple Pay), Alerts & Digests, Data & Vault
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("card-enable-banking")).toBeVisible();
    await expect(page.getByTestId("card-apple-pay")).toBeVisible();

    const appIdInput = page.getByTestId("eb-app-id-input");
    const pemInput = page.getByTestId("eb-pem-input");
    await expect(appIdInput).toHaveAttribute("autocomplete", "off");
    await expect(appIdInput).toHaveAttribute("data-lpignore", "true");
    await expect(pemInput).toHaveAttribute("autocomplete", "off");
    await expect(pemInput).toHaveAttribute("data-1p-ignore", "true");
    await expect(page.getByTestId("eb-callback-url")).toHaveValue(
      /\/api\/integrations\/enable-banking\/callback$/
    );
    await expect(page.getByTestId("apple-pay-webhook-url")).toHaveValue(
      /\/api\/integrations\/apple-pay\/webhook$/
    );

    // Expand 2-Minute iPhone Setup accordion & fire Send Test Tap
    await page.getByTestId("apple-pay-guide-toggle").click();
    await expect(page.getByText(/Shortcuts → Automation/i)).toBeVisible();
    await page.getByTestId("apple-pay-test-btn").click();
    await expect(page.getByText(/Albert Heijn \(Test Tap\)/i).first()).toBeVisible();

    // Expand Zero-Expiry Google Apps Script drawer on Gmail card
    await page.getByTestId("gmail-apps-script-toggle").click();
    await expect(page.getByTestId("gmail-webhook-url")).toHaveValue(
      /\/api\/integrations\/gmail\/webhook$/
    );
    await expect(page.getByTestId("copy-apps-script-btn")).toBeVisible();

    const queryInput = page.getByTestId("settings-gmail-query");
    await queryInput.fill("label:Finances OR from:(infomedics OR fbto OR duo)");
    await page.getByRole("button", { name: /Save Search Query/i }).click();
    await expect(page.getByText(/Gmail scanner query updated/i).first()).toBeVisible();

    // Alerts & Digests tab
    await page.getByTestId("settings-tab-alerts").click();
    await page.getByTestId("preview-digest-btn").click();
    await expect(page.getByTestId("digest-preview-box")).toContainText(
      "FinPulse Daily Digest"
    );

    // Data & Vault tab
    await page.getByTestId("settings-tab-vault").click();
    await expect(page.getByTestId("export-json-btn")).toBeVisible();
    await expect(page.getByTestId("export-csv-btn")).toBeVisible();

    // Verify Apple Pay · Pending badge renders on /transactions for the test tap
    await page.goto("/transactions", { waitUntil: "networkidle" });
    await expect(page.getByText("Albert Heijn (Test Tap)")).toBeVisible();
    await expect(page.getByTestId("apple-pay-pending-badge").first()).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-transactions-apple-pay.png"),
      fullPage: false,
    });

    // Reload settings and verify query persistence on default Integrations tab
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("settings-gmail-query")).toHaveValue(
      "label:Finances OR from:(infomedics OR fbto OR duo)"
    );

    tracker.assertClean();
  });
});
