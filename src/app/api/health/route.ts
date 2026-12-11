import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/demo-mode";

export async function GET() {
  if (isDemoMode()) {
    return NextResponse.json({
      status: "ok",
      database: "demo-memory",
      demoMode: true,
    });
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      database: "connected",
    });
  } catch {
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
