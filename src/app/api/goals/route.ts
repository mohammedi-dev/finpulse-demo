import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

const createGoalSchema = z.object({
  name: z.string().min(1).max(120),
  targetAmount: z.number().positive(),
  currentAmount: z.number().min(0).default(0),
  deadline: z.string().min(1),
  priority: z.number().int().min(1).max(20).default(1),
  notes: z.string().max(300).optional().nullable(),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    const store = getDemoStore();
    return NextResponse.json({
      goals: store.goals.slice().sort((a, b) => a.priority - b.priority),
    });
  }
  try {
    const goals = await prisma.savingsGoal.findMany({ orderBy: { priority: "asc" } });
    return NextResponse.json({ goals });
  } catch (err) {
    console.error("GET /api/goals error:", err);
    return NextResponse.json({ error: "Failed to load goals" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = createGoalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid savings goal", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const goal = {
        id: `demo_goal_${Date.now()}`,
        name: d.name.trim(),
        targetAmount: roundCents(d.targetAmount),
        currentAmount: roundCents(d.currentAmount),
        deadline: new Date(d.deadline),
        priority: d.priority,
        notes: d.notes?.trim() || null,
      };
      store.goals.push(goal);
      return NextResponse.json({ goal }, { status: 201 });
    }
    const goal = await prisma.savingsGoal.create({
      data: {
        name: d.name.trim(),
        targetAmount: roundCents(d.targetAmount),
        currentAmount: roundCents(d.currentAmount),
        deadline: new Date(d.deadline),
        priority: d.priority,
        notes: d.notes?.trim() || null,
      },
    });
    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    console.error("POST /api/goals error:", err);
    return NextResponse.json({ error: "Failed to create savings goal" }, { status: 500 });
  }
}
