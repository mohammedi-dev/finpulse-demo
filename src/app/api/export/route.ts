import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

function escapeCsv(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const format = (request.nextUrl.searchParams.get("format") || "json").toLowerCase();

    if (isDemoMode()) {
      const store = getDemoStore();
      if (format === "csv") {
        const accountMap = new Map(store.accounts.map((a) => [a.id, a]));
        const header = [
          "Date",
          "Account",
          "Counterparty",
          "Description",
          "Category",
          "Type",
          "Amount_EUR",
          "Source",
        ].join(",");
        const rows = store.transactions
          .slice()
          .sort((a, b) => b.date.getTime() - a.date.getTime())
          .map((t) =>
            [
              t.date.toISOString().slice(0, 10),
              escapeCsv(accountMap.get(t.accountId)?.name ?? "ING Betaalrekening"),
              escapeCsv(t.counterparty),
              escapeCsv(t.description),
              escapeCsv(t.category),
              escapeCsv(t.type),
              t.amount.toFixed(2),
              escapeCsv(t.source),
            ].join(",")
          );
        const csv = [header, ...rows].join("\n");
        return new NextResponse(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="finpulse-demo-transactions.csv"`,
          },
        });
      }
      if (format !== "json") {
        return NextResponse.json(
          { error: "Unsupported format. Use ?format=json or ?format=csv." },
          { status: 400 }
        );
      }
      const payload = {
        exportedAt: new Date().toISOString(),
        app: "FinPulse",
        version: "2.0.0-demo",
        demoMode: true,
        data: {
          accounts: store.accounts,
          transactions: store.transactions,
          invoices: store.invoices,
          recurringItems: store.recurringItems,
          healthcareYears: store.healthcareYears,
          savingsGoals: store.goals,
          wealthSnapshots: store.snapshots,
          categorizationRules: store.rules,
        },
      };
      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="finpulse-demo-backup.json"`,
        },
      });
    }

    if (format === "csv") {
      const transactions = await prisma.transaction.findMany({
        include: { account: { select: { name: true, type: true } } },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      });

      const header = [
        "Date",
        "Account",
        "Counterparty",
        "Description",
        "Category",
        "Type",
        "Amount_EUR",
        "Source",
      ].join(",");

      const rows = transactions.map((t) =>
        [
          t.date.toISOString().slice(0, 10),
          escapeCsv(t.account.name),
          escapeCsv(t.counterparty),
          escapeCsv(t.description),
          escapeCsv(t.category),
          escapeCsv(t.type),
          t.amount.toFixed(2),
          escapeCsv(t.source),
        ].join(",")
      );

      const csv = [header, ...rows].join("\n");
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="finpulse-transactions-${new Date()
            .toISOString()
            .slice(0, 10)}.csv"`,
        },
      });
    }

    if (format !== "json") {
      return NextResponse.json(
        { error: "Unsupported format. Use ?format=json or ?format=csv." },
        { status: 400 }
      );
    }

    const [
      accounts,
      transactions,
      invoices,
      recurringItems,
      healthcareYears,
      savingsGoals,
      wealthSnapshots,
      categorizationRules,
    ] = await Promise.all([
      prisma.account.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.transaction.findMany({ orderBy: { date: "desc" } }),
      prisma.invoice.findMany({
        include: { installments: { orderBy: { installmentNumber: "asc" } } },
        orderBy: { dueDate: "asc" },
      }),
      prisma.recurringItem.findMany({ orderBy: { kind: "asc" } }),
      prisma.healthcareYear.findMany({ orderBy: { year: "asc" } }),
      prisma.savingsGoal.findMany({ orderBy: { priority: "asc" } }),
      prisma.wealthSnapshot.findMany({ orderBy: { date: "asc" } }),
      prisma.categorizationRule.findMany({ orderBy: { pattern: "asc" } }),
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      app: "FinPulse",
      version: "2.0.0",
      data: {
        accounts,
        transactions,
        invoices,
        recurringItems,
        healthcareYears,
        savingsGoals,
        wealthSnapshots,
        categorizationRules,
      },
    };

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="finpulse-backup-${new Date()
          .toISOString()
          .slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    console.error("GET /api/export error:", err);
    return NextResponse.json({ error: "Failed to export data" }, { status: 500 });
  }
}
