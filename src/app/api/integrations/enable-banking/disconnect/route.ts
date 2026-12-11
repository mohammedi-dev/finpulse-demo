import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { disconnectEnableBanking } from "@/lib/enable-banking";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

export async function DELETE() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Enable Banking disconnect");
  }

  try {
    const result = await disconnectEnableBanking(prisma);
    return NextResponse.json(result);
  } catch (err) {
    console.error("DELETE /api/integrations/enable-banking/disconnect error:", err);
    return NextResponse.json(
      { error: "Failed to disconnect Enable Banking session." },
      { status: 500 }
    );
  }
}
