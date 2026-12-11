import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { startEnableBankingAuth } from "@/lib/enable-banking";
import { resolveCanonicalOrigin } from "@/lib/runtime-info";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Enable Banking OAuth");
  }

  try {
    const origin = resolveCanonicalOrigin(request);
    const redirectUrl = `${origin}/api/integrations/enable-banking/callback`;

    const result = await startEnableBankingAuth(prisma, redirectUrl);
    return NextResponse.json({
      ok: true,
      authUrl: result.authUrl,
      validUntil: result.validUntil,
      redirectUrl,
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Could not start Enable Banking authorization.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
