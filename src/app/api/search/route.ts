import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const q = request.nextUrl.searchParams.get("q")?.trim() || "";
    if (isDemoMode()) {
      const store = getDemoStore();
      const needle = q.toLowerCase();
      const transactions = store.transactions
        .filter((t) =>
          needle
            ? t.counterparty.toLowerCase().includes(needle) ||
              t.description.toLowerCase().includes(needle) ||
              t.category.toLowerCase().includes(needle)
            : true
        )
        .slice()
        .sort((a, b) => b.date.getTime() - a.date.getTime())
        .slice(0, 8)
        .map((t) => ({
          id: t.id,
          counterparty: t.counterparty,
          category: t.category,
          amount: t.amount,
          date: t.date,
        }));
      const invoices = store.invoices
        .filter((inv) =>
          needle
            ? inv.vendor.toLowerCase().includes(needle) ||
              (inv.paymentReference || "").toLowerCase().includes(needle) ||
              (inv.notes || "").toLowerCase().includes(needle)
            : inv.status !== "PAID"
        )
        .slice()
        .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
        .slice(0, 8)
        .map((inv) => ({
          id: inv.id,
          vendor: inv.vendor,
          amount: inv.amount,
          dueDate: inv.dueDate,
          status: inv.status,
          paymentReference: inv.paymentReference,
        }));
      return NextResponse.json({ transactions, invoices });
    }

    const [transactions, invoices] = await Promise.all([
      prisma.transaction.findMany({
        where: q
          ? {
              OR: [
                { counterparty: { contains: q } },
                { description: { contains: q } },
                { category: { contains: q } },
              ],
            }
          : undefined,
        orderBy: { date: "desc" },
        take: 8,
        select: {
          id: true,
          counterparty: true,
          category: true,
          amount: true,
          date: true,
        },
      }),
      prisma.invoice.findMany({
        where: q
          ? {
              OR: [
                { vendor: { contains: q } },
                { paymentReference: { contains: q } },
                { notes: { contains: q } },
              ],
            }
          : { status: { not: "PAID" } },
        orderBy: { dueDate: "asc" },
        take: 8,
        select: {
          id: true,
          vendor: true,
          amount: true,
          dueDate: true,
          status: true,
          paymentReference: true,
        },
      }),
    ]);

    return NextResponse.json({ transactions, invoices });
  } catch (err) {
    console.error("GET /api/search error:", err);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
