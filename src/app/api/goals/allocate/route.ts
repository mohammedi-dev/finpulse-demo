import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

const allocateSchema = z.object({
  goalId: z.string().min(1),
  amount: z.number().positive(),
  note: z.string().max(200).optional(),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = allocateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid goal allocation", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (isDemoMode()) {
      const store = getDemoStore();
      const goal = store.goals.find((g) => g.id === parsed.data.goalId);
      if (!goal) {
        return NextResponse.json({ error: "Savings goal not found" }, { status: 404 });
      }
      const wasCompleted = goal.currentAmount >= goal.targetAmount;
      goal.currentAmount = roundCents(goal.currentAmount + parsed.data.amount);
      const justReachedTarget = !wasCompleted && goal.currentAmount >= goal.targetAmount;
      return NextResponse.json({ goal, justReachedTarget });
    }

    const goal = await prisma.savingsGoal.findUnique({
      where: { id: parsed.data.goalId },
    });
    if (!goal) {
      return NextResponse.json({ error: "Savings goal not found" }, { status: 404 });
    }

    const wasCompleted = goal.currentAmount >= goal.targetAmount;
    const nextAmount = roundCents(goal.currentAmount + parsed.data.amount);
    const updated = await prisma.savingsGoal.update({
      where: { id: goal.id },
      data: { currentAmount: nextAmount },
    });

    const justReachedTarget = !wasCompleted && updated.currentAmount >= updated.targetAmount;

    return NextResponse.json({
      goal: updated,
      justReachedTarget,
    });
  } catch (err) {
    console.error("POST /api/goals/allocate error:", err);
    return NextResponse.json({ error: "Failed to allocate to goal" }, { status: 500 });
  }
}
