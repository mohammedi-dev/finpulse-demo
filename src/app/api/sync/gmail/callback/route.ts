import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exchangeGmailAuthCode } from "@/lib/integrations/gmail";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Gmail OAuth callback");
  }
  const code = request.nextUrl.searchParams.get("code");
  const error = request.nextUrl.searchParams.get("error");

  if (error || !code) {
    return NextResponse.redirect(
      new URL(`/settings?gmailError=${encodeURIComponent(error || "missing_code")}`, request.url)
    );
  }

  try {
    const redirectUri = `${request.nextUrl.origin}/api/sync/gmail/callback`;
    await exchangeGmailAuthCode(prisma, code, redirectUri);
    return NextResponse.redirect(new URL("/settings?gmailConnected=1", request.url));
  } catch (err) {
    const msg = encodeURIComponent(
      err instanceof Error ? err.message : "Gmail OAuth exchange failed"
    );
    return NextResponse.redirect(new URL(`/settings?gmailError=${msg}`, request.url));
  }
}
