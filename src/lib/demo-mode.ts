import { NextResponse } from "next/server";

export function isDemoMode(): boolean {
  return (
    process.env.DEMO_MODE === "true" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true"
  );
}

export function demoModeDisabledResponse(feature?: string): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      demoMode: true,
      error: feature
        ? `${feature} is disabled in Demo Mode.`
        : "Disabled in Demo Mode.",
    },
    { status: 403 }
  );
}
