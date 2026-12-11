import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { setApplePayEnabled } from "@/lib/integrations/apple-pay";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const configPatchSchema = z.object({
  enabled: z.boolean(),
});

export async function PATCH(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Apple Pay configuration");
  }

  try {
    const body = await request.json();
    const parsed = configPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid Apple Pay config payload." }, { status: 400 });
    }

    const updated = await setApplePayEnabled(prisma, parsed.data.enabled);
    return NextResponse.json({
      ok: true,
      enabled: updated.enabled,
      status: updated.enabled ? "ACTIVE" : "PAUSED",
    });
  } catch (err) {
    console.error("PATCH /api/integrations/apple-pay/config error:", err);
    return NextResponse.json(
      { error: "Failed to update Apple Pay config." },
      { status: 500 }
    );
  }
}
