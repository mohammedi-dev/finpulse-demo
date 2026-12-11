import { requireApiAuth } from "@/lib/api-auth";
import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const filePath = path.join(process.cwd(), "samples", "infomedics_sample.pdf");
    const content = await fs.readFile(filePath);
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="infomedics_sample.pdf"',
      },
    });
  } catch {
    return NextResponse.json({ error: "Sample PDF not found" }, { status: 404 });
  }
}
