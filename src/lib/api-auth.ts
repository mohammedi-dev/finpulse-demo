import { NextResponse } from "next/server";
import { isDemoMode } from "@/lib/demo-mode";

/**
 * Cryptographic server-side session verification for EVERY protected API route.
 * - In local dev/test (`LOCAL_SINGLE_USER_MODE === "true"`) or Demo Mode (`DEMO_MODE === "true"`),
 *   permits access cleanly without requiring Auth.js session cookies.
 * - In production (`LOCAL_SINGLE_USER_MODE !== "true"`), calls Auth.js `await auth()` to verify
 *   the signed JWT session AND confirms `session.user.email === ALLOWED_USER_EMAIL`.
 * Returns `null` when authorized, or a `401 Unauthorized` NextResponse when denied.
 */
export async function requireApiAuth(): Promise<NextResponse | null> {
  if (process.env.LOCAL_SINGLE_USER_MODE === "true" || isDemoMode()) {
    return null;
  }

  try {
    const { auth } = await import("@/lib/auth");
    const session = await auth();
    const allowedEmail = (process.env.ALLOWED_USER_EMAIL || "").trim().toLowerCase();
    const userEmail = (session?.user?.email || "").trim().toLowerCase();

    if (!session?.user || !allowedEmail || userEmail !== allowedEmail) {
      return NextResponse.json(
        { error: "Unauthorized: valid authenticated session required." },
        { status: 401 }
      );
    }

    return null;
  } catch {
    return NextResponse.json(
      { error: "Unauthorized: session verification failed." },
      { status: 401 }
    );
  }
}
