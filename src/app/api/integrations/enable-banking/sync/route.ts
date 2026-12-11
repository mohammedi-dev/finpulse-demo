import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { syncEnableBankingIng } from "@/lib/enable-banking";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

export async function POST() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Enable Banking ING sync");
  }

  try {
    const result = await syncEnableBankingIng(prisma);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (err) {
    console.error("POST /api/integrations/enable-banking/sync error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to sync ING via Enable Banking." },
      { status: 500 }
    );
  }
}
