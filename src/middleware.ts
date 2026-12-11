import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Single-user protection middleware:
 * - In local dev/test (`LOCAL_SINGLE_USER_MODE=true`), allows seamless localhost access.
 * - Trade Republic webhook (`/api/integrations/trade-republic`) is authenticated via Bearer token.
 * - Auth routes (`/api/auth/*`, `/auth/signin`) are always accessible.
 * - In production (`LOCAL_SINGLE_USER_MODE !== "true"`), requires an Auth.js session cookie.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/auth/") ||
    pathname === "/api/integrations/trade-republic" ||
    pathname === "/api/integrations/apple-pay/webhook" ||
    pathname === "/api/integrations/gmail/webhook" ||
    pathname === "/api/integrations/enable-banking/callback" ||
    pathname === "/api/cron/daily-digest" ||
    pathname === "/api/cron/sync-all" ||
    pathname === "/api/health" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/icon.svg"
  ) {
    return NextResponse.next();
  }

  if (
    process.env.LOCAL_SINGLE_USER_MODE === "true" ||
    process.env.DEMO_MODE === "true" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true"
  ) {
    return NextResponse.next();
  }

  const hasSessionCookie =
    request.cookies.has("authjs.session-token") ||
    request.cookies.has("__Secure-authjs.session-token");

  if (!hasSessionCookie) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const signInUrl = new URL("/auth/signin", request.url);
    signInUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(signInUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
