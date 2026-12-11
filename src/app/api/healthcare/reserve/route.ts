import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { calculateDeductibleProgress, roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

const reserveSchema = z.object({
  year: z.number().int().min(2024).max(2035),
  amount: z.number().positive(),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = reserveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid reserve payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { year } = parsed.data;
    const amount = roundCents(parsed.data.amount);

    if (isDemoMode()) {
      const store = getDemoStore();
      const existing = store.healthcareYears.find((y) => y.year === year);
      if (!existing) {
        return NextResponse.json({ error: `Healthcare year ${year} not found` }, { status: 404 });
      }
      existing.deductibleReserved = roundCents(
        Math.min(existing.deductibleLimit, existing.deductibleReserved + amount)
      );
      const matchingGoal = store.goals.find((g) =>
        g.name.includes(`${year} Eigen Risico`)
      );
      if (matchingGoal) {
        matchingGoal.currentAmount = roundCents(
          Math.min(matchingGoal.targetAmount, matchingGoal.currentAmount + amount)
        );
      }
      return NextResponse.json({
        year: calculateDeductibleProgress(existing),
        syncedGoal: matchingGoal ?? null,
        justCompleted: existing.deductibleReserved >= existing.deductibleLimit,
      });
    }

    const existing = await prisma.healthcareYear.findUnique({ where: { year } });
    if (!existing) {
      return NextResponse.json({ error: `Healthcare year ${year} not found` }, { status: 404 });
    }

    const result = await prisma.$transaction(async (client) => {
      const nextReserved = roundCents(
        Math.min(existing.deductibleLimit, existing.deductibleReserved + amount)
      );

      const updatedYear = await client.healthcareYear.update({
        where: { year },
        data: { deductibleReserved: nextReserved },
      });

      // Keep matching Eigen Risico Buffer savings goal in sync if present
      let syncedGoal = null;
      const matchingGoal = await client.savingsGoal.findFirst({
        where: { name: { contains: `${year} Eigen Risico` } },
      });
      if (matchingGoal) {
        syncedGoal = await client.savingsGoal.update({
          where: { id: matchingGoal.id },
          data: {
            currentAmount: roundCents(
              Math.min(matchingGoal.targetAmount, matchingGoal.currentAmount + amount)
            ),
          },
        });
      }

      return { updatedYear, syncedGoal };
    });

    return NextResponse.json({
      year: calculateDeductibleProgress(result.updatedYear),
      syncedGoal: result.syncedGoal,
      justCompleted: result.updatedYear.deductibleReserved >= result.updatedYear.deductibleLimit,
    });
  } catch (err) {
    console.error("POST /api/healthcare/reserve error:", err);
    return NextResponse.json({ error: "Failed to log deductible reserve" }, { status: 500 });
  }
}
