import { requireApiAuth } from "@/lib/api-auth";
import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const filePath = path.join(process.cwd(), "samples", "ing_sample.csv");
    const content = await fs.readFile(filePath, "utf8");
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="ing_sample.csv"',
      },
    });
  } catch {
    return NextResponse.json({ error: "Sample CSV not found" }, { status: 404 });
  }
}
