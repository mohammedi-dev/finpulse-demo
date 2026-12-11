import { extractText } from "unpdf";
import {
  parseInvoiceEmailWithFallback,
  type ParsedInvoiceEmail,
} from "./gmail-invoice";

/**
 * Extracts text from a Dutch PDF invoice (Infomedics, FBTO, utility bill) strictly in memory
 * and parses structured metadata without persisting the PDF or raw text.
 */
export async function parsePdfInvoiceBuffer(
  buffer: Uint8Array,
  fileName = "invoice.pdf"
): Promise<{ parsed: ParsedInvoiceEmail; pageCount: number; extractedChars: number }> {
  const { text, totalPages } = await extractText(buffer, { mergePages: true });
  const normalizedText = Array.isArray(text) ? text.join("\n") : String(text || "");

  if (normalizedText.trim().length < 5) {
    throw new Error(
      "Could not extract readable text from this PDF. Ensure it is a digital statement (not a scanned image)."
    );
  }

  const parsed = await parseInvoiceEmailWithFallback({
    subject: fileName.replace(/\.pdf$/i, ""),
    from: "",
    body: normalizedText,
  });

  return {
    parsed,
    pageCount: totalPages || 1,
    extractedChars: normalizedText.length,
  };
}
