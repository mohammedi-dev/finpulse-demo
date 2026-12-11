import { requireApiAuth } from "@/lib/api-auth";
import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const filePath = path.join(process.cwd(), "samples", "ing_sample.xlsx");
    const content = await fs.readFile(filePath);
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="ing_sample.xlsx"',
      },
    });
  } catch {
    return NextResponse.json({ error: "Sample Excel file not found" }, { status: 404 });
  }
}
