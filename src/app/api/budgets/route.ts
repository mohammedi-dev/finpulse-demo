import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { calculateBudgetEnvelopes, roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { buildDemoBudgetsResponse, getDemoStore } from "@/lib/demo-data";

const upsertBudgetSchema = z.object({
  category: z.string().min(1).max(60),
  monthlyLimit: z.number().positive(),
  active: z.boolean().optional().default(true),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json(buildDemoBudgetsResponse());
  }
  try {
    const [envelopes, transactions] = await Promise.all([
      prisma.budgetEnvelope.findMany({ orderBy: { monthlyLimit: "desc" } }),
      prisma.transaction.findMany({
        select: { date: true, amount: true, category: true, type: true },
      }),
    ]);

    const summary = calculateBudgetEnvelopes(envelopes, transactions);
    return NextResponse.json(summary);
  } catch (err) {
    console.error("GET /api/budgets error:", err);
    return NextResponse.json({ error: "Failed to load budget envelopes" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = upsertBudgetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid budget envelope payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const cat = d.category.trim();
      const existing = store.envelopes.find((e) => e.category === cat);
      if (existing) {
        existing.monthlyLimit = roundCents(d.monthlyLimit);
        existing.active = d.active;
        return NextResponse.json({ envelope: existing }, { status: 201 });
      }
      const envelope = {
        id: `demo_env_${Date.now()}`,
        category: cat,
        monthlyLimit: roundCents(d.monthlyLimit),
        active: d.active,
      };
      store.envelopes.push(envelope);
      return NextResponse.json({ envelope }, { status: 201 });
    }
    const envelope = await prisma.budgetEnvelope.upsert({
      where: { category: d.category.trim() },
      update: { monthlyLimit: roundCents(d.monthlyLimit), active: d.active },
      create: {
        category: d.category.trim(),
        monthlyLimit: roundCents(d.monthlyLimit),
        active: d.active,
      },
    });
    return NextResponse.json({ envelope }, { status: 201 });
  } catch (err) {
    console.error("POST /api/budgets error:", err);
    return NextResponse.json({ error: "Failed to save budget envelope" }, { status: 500 });
  }
}
