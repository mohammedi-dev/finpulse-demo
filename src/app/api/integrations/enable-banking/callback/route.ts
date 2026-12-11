import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeEnableBankingCallback } from "@/lib/enable-banking";
import { resolveCanonicalOrigin } from "@/lib/runtime-info";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

export async function GET(request: NextRequest) {
  if (isDemoMode()) {
    return demoModeDisabledResponse("Enable Banking OAuth callback");
  }
  const origin = resolveCanonicalOrigin(request);
  const sp = request.nextUrl.searchParams;
  const code = sp.get("code")?.trim() || "";
  const state = sp.get("state")?.trim() || "";
  const oauthError = sp.get("error")?.trim() || "";
  const oauthErrorDesc = sp.get("error_description")?.trim() || "";

  if (oauthError) {
    const reason = encodeURIComponent(oauthErrorDesc || oauthError);
    return NextResponse.redirect(
      `${origin}/settings?tab=integrations&ing=error&reason=${reason}`
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${origin}/settings?tab=integrations&ing=error&reason=${encodeURIComponent(
        "Missing authorization code or state parameter."
      )}`
    );
  }

  try {
    await completeEnableBankingCallback(prisma, code, state);
    return NextResponse.redirect(`${origin}/settings?tab=integrations&ing=connected`);
  } catch (err) {
    console.error("GET /api/integrations/enable-banking/callback error:", err);
    const reason = encodeURIComponent(
      err instanceof Error ? err.message : "Failed to complete ING authorization."
    );
    return NextResponse.redirect(
      `${origin}/settings?tab=integrations&ing=error&reason=${reason}`
    );
  }
}
