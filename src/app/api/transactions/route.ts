import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { computeMonthlyInOutSeries, roundCents } from "@/lib/finance";
import { formatMonthYear } from "@/lib/format";
import { isDemoMode } from "@/lib/demo-mode";
import { buildDemoTransactionsResponse, getDemoStore } from "@/lib/demo-data";

const createTxSchema = z.object({
  accountId: z.string().min(1),
  date: z.string().min(1),
  counterparty: z.string().min(1).max(160),
  description: z.string().max(400).optional().default(""),
  amount: z.number().refine((v) => v !== 0, "Amount cannot be zero"),
  type: z.enum(["INCOME", "EXPENSE", "TRANSFER", "INVESTMENT"]),
  category: z.string().min(1).max(80),
});

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const sp = request.nextUrl.searchParams;
    const q = sp.get("q")?.trim() || "";
    const accountId = sp.get("accountId")?.trim() || "";
    const category = sp.get("category")?.trim() || "";
    const type = sp.get("type")?.trim() || "";
    const month = sp.get("month")?.trim() || ""; // YYYY-MM

    if (isDemoMode()) {
      return NextResponse.json(
        buildDemoTransactionsResponse({ q, accountId, category, type, month })
      );
    }

    const where: Record<string, unknown> = {};
    if (accountId && accountId !== "ALL") where.accountId = accountId;
    if (category && category !== "ALL") where.category = category;
    if (type && type !== "ALL") where.type = type;

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split("-").map(Number);
      const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
      const end = new Date(Date.UTC(y, m, 1, 0, 0, 0));
      where.date = { gte: start, lt: end };
    }

    if (q) {
      where.OR = [
        { counterparty: { contains: q } },
        { description: { contains: q } },
        { category: { contains: q } },
      ];
    }

    const [transactions, allTxForMeta, accounts, rules] = await Promise.all([
      prisma.transaction.findMany({
        where,
        include: { account: { select: { id: true, name: true, type: true } } },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        take: 300,
      }),
      prisma.transaction.findMany({
        select: { date: true, amount: true, type: true, category: true },
        orderBy: { date: "asc" },
      }),
      prisma.account.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.categorizationRule.findMany({ orderBy: { pattern: "asc" } }),
    ]);

    const monthlySeries = computeMonthlyInOutSeries(allTxForMeta);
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
        ...transactions.map((t) => t.category),
      ])
    ).sort();

    return NextResponse.json({
      transactions,
      accounts,
      rules,
      categories,
      availableMonths,
      monthlySeries,
    });
  } catch (err) {
    console.error("GET /api/transactions error:", err);
    return NextResponse.json({ error: "Failed to load transactions" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = createTxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid transaction payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const signedAmount =
      data.type === "EXPENSE"
        ? -Math.abs(data.amount)
        : data.type === "INCOME"
        ? Math.abs(data.amount)
        : data.amount;

    if (isDemoMode()) {
      const store = getDemoStore();
      const account = store.accounts.find((a) => a.id === data.accountId);
      if (!account) {
        return NextResponse.json({ error: "Account not found" }, { status: 404 });
      }
      const created = {
        id: `demo_tx_${Date.now()}`,
        accountId: account.id,
        externalId: null,
        externalHash: null,
        date: new Date(data.date),
        counterparty: data.counterparty.trim(),
        description: data.description.trim() || data.counterparty.trim(),
        counterpartyIban: null,
        amount: roundCents(signedAmount),
        type: data.type,
        category: data.category.trim(),
        mutationCode: null,
        source: "MANUAL",
        reconciliationStatus: "settled",
        invoiceId: null,
        createdAt: new Date(),
        account: { id: account.id, name: account.name, type: account.type },
      };
      store.transactions.unshift(created);
      account.balance = roundCents(account.balance + signedAmount);
      return NextResponse.json({ transaction: created }, { status: 201 });
    }

    const account = await prisma.account.findUnique({ where: { id: data.accountId } });
    if (!account) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    const tx = await prisma.$transaction(async (client) => {
      const created = await client.transaction.create({
        data: {
          accountId: data.accountId,
          date: new Date(data.date),
          counterparty: data.counterparty.trim(),
          description: data.description.trim() || data.counterparty.trim(),
          amount: roundCents(signedAmount),
          type: data.type,
          category: data.category.trim(),
          source: "MANUAL",
        },
        include: { account: { select: { id: true, name: true, type: true } } },
      });

      await client.account.update({
        where: { id: data.accountId },
        data: { balance: roundCents(account.balance + signedAmount) },
      });

      return created;
    });

    return NextResponse.json({ transaction: tx }, { status: 201 });
  } catch (err) {
    console.error("POST /api/transactions error:", err);
    return NextResponse.json({ error: "Failed to create transaction" }, { status: 500 });
  }
}
