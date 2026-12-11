import { parseDutchEuroAmount } from "./ing-csv";

export type ReminderLevel = "NONE" | "FIRST" | "SECOND" | "COLLECTION";

export interface ParsedInvoiceEmail {
  vendor: string;
  invoiceNumber: string | null;
  paymentReference: string | null;
  amount: number | null;
  issueDate: string | null; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  reminderLevel: ReminderLevel;
  isDeductible: boolean;
  deductibleYear: number | null;
  isDental: boolean;
  notes: string | null;
  confidence: number; // 0..1
  parserSource: "REGEX" | "GEMINI";
}

const DUTCH_MONTHS: Record<string, number> = {
  januari: 1,
  jan: 1,
  februari: 2,
  feb: 2,
  maart: 3,
  mrt: 3,
  april: 4,
  apr: 4,
  mei: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  augustus: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function toIsoDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

export function normalizeEmailHtmlToText(raw: string): string {
  if (!raw) return "";
  if (!/<[a-z][\s\S]*>/i.test(raw) && !/&(?:euro|nbsp|amp|quot|#39|lt|gt);/i.test(raw)) {
    return raw;
  }
  let text = raw
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<(?:br\s*\/?|\/p|\/div|\/tr|\/td|\/li|\/h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  text = text
    .replace(/&euro;/gi, "€")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");

  return text
    .replace(/[ \t]+/g, " ")
    .replace(/\r?\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function extractDateFromText(snippet: string): string | null {
  // 1. YYYY-MM-DD
  const isoMatch = snippet.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return toIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = snippet.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (dmyMatch) {
    return toIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // 3. Dutch textual date: "16 december 2026" or "23 dec 2026"
  const monthPattern = Object.keys(DUTCH_MONTHS).join("|");
  const dutchRegex = new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})\\.?\\s+(20\\d{2})\\b`, "i");
  const dutchMatch = snippet.match(dutchRegex);
  if (dutchMatch) {
    const day = Number(dutchMatch[1]);
    const month = DUTCH_MONTHS[dutchMatch[2].toLowerCase()];
    const year = Number(dutchMatch[3]);
    if (month) return toIsoDate(year, month, day);
  }

  return null;
}

function detectVendor(subject: string, from: string, body: string): string {
  const combined = `${from} ${subject} ${body}`.toLowerCase();
  if (combined.includes("infomedics")) return "Infomedics";
  if (combined.includes("fbto")) return "FBTO Zorgkosten";
  if (combined.includes("famed")) return "Fa-med";
  if (combined.includes("cz zorgverzekering") || combined.includes("@cz.nl")) return "CZ Zorgverzekering";
  if (combined.includes("zilveren kruis")) return "Zilveren Kruis";
  if (combined.includes("odido")) return "Odido";
  if (combined.includes("collegegeld") || combined.includes("university tuition") || combined.includes("hogeschool")) {
    return "University Tuition";
  }

  // Fallback: extract sender display name
  if (from) {
    const namePart = from.replace(/<[^>]+>/g, "").replace(/["']/g, "").trim();
    if (namePart && !namePart.includes("@")) return namePart;
    const domain = from.match(/@([a-z0-9-]+)\./i);
    if (domain) {
      return domain[1].charAt(0).toUpperCase() + domain[1].slice(1);
    }
  }
  return "Unknown Vendor";
}

function detectReminderLevel(text: string): ReminderLevel {
  const lower = text.toLowerCase();
  if (/\b(incasso|incassobureau|deurwaarder|ingebrekestelling)\b/.test(lower)) {
    return "COLLECTION";
  }
  if (/\b(2e\s+herinnering|tweede\s+herinnering|laatste\s+herinnering|laatste\s+aanmaning|aanmaning)\b/.test(lower)) {
    return "SECOND";
  }
  if (/\b(1e\s+herinnering|eerste\s+herinnering|betalingsherinnering|herinnering)\b/.test(lower)) {
    return "FIRST";
  }
  return "NONE";
}

/**
 * Deterministic Dutch healthcare & general invoice email parser.
 * Privacy rule: caller should never persist raw email text; only the returned structured metadata.
 */
export function parseDutchInvoiceEmail(input: {
  subject?: string;
  from?: string;
  body: string;
}): ParsedInvoiceEmail {
  const subject = input.subject ?? "";
  const from = input.from ?? "";
  const body = normalizeEmailHtmlToText(input.body ?? "");
  const fullText = `${subject}\n${body}`;
  const lower = fullText.toLowerCase();

  const vendor = detectVendor(subject, from, body);
  const reminderLevel = detectReminderLevel(fullText);

  // Payment reference (betalingskenmerk: 14 to 16 digits, optional spaces/dots/dashes)
  let paymentReference: string | null = null;
  const refLabeled = fullText.match(
    /(?:betalingskenmerk|kenmerk|payment\s*reference|referentie)\s*[:#]?\s*([0-9][0-9\s.-]{11,22}[0-9])/i
  );
  if (refLabeled) {
    const digits = refLabeled[1].replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 20) {
      paymentReference = digits;
    }
  }
  if (!paymentReference) {
    const standalone14to16 = fullText.match(/\b(\d{4}[\s.-]?\d{4}[\s.-]?\d{4}[\s.-]?\d{2,4})\b/);
    if (standalone14to16) {
      paymentReference = standalone14to16[1].replace(/\D/g, "");
    }
  }

  // Invoice number
  let invoiceNumber: string | null = null;
  const invMatch = fullText.match(
    /(?:factuurnummer|factuurnr\.?|nota(?:nummer|nr\.?)|rekeningnummer\s*factuur|invoice\s*(?:no|number|#))\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,24})/i
  );
  if (invMatch) {
    invoiceNumber = invMatch[1].trim();
  }

  // Amount (prefer labeled totals over arbitrary euro amounts)
  let amount: number | null = null;
  const labeledAmountRegex =
    /(?:te\s+betalen|openstaand\s+bedrag|totaalbedrag|factuurbedrag|bedrag|totaal)\s*[:=]?\s*(?:€|eur)?\s*(\d{1,5}[.,]\d{2})/i;
  const labeledAmount = fullText.match(labeledAmountRegex);
  if (labeledAmount) {
    const parsed = parseDutchEuroAmount(labeledAmount[1]);
    if (!Number.isNaN(parsed) && parsed > 0) amount = Math.round(parsed * 100) / 100;
  }
  if (amount === null) {
    const genericAmount = fullText.match(/(?:€|EUR)\s*(\d{1,5}[.,]\d{2})/i);
    if (genericAmount) {
      const parsed = parseDutchEuroAmount(genericAmount[1]);
      if (!Number.isNaN(parsed) && parsed > 0) amount = Math.round(parsed * 100) / 100;
    }
  }

  // Due Date (prefer labeled vervaldatum / uiterlijk betalen / schrijven rond / uitgesteld tot)
  let dueDate: string | null = null;
  const dueLine = fullText.match(
    /(?:vervaldatum|uiterlijk(?:e)?\s+(?:betaaldatum|betalen\s+v[oó]{2}r|v[oó]{2}r)|betaal\s+v[oó]{2}r|schrijven\s+rond|uitgesteld\s+tot|due\s*date)(?::?\s*\n?|\s)[^\n]{0,80}/i
  );
  if (dueLine) {
    dueDate = extractDateFromText(dueLine[0]);
  }

  // Issue Date (factuurdatum / dagtekening / datum rekening)
  let issueDate: string | null = null;
  const issueLine = fullText.match(
    /(?:factuurdatum|dagtekening|datum\s+factuur|datum\s+rekening|issue\s*date)(?::?\s*\n?|\s)[^\n]{0,60}/i
  );
  if (issueLine) {
    issueDate = extractDateFromText(issueLine[0]);
  }

  // Fallback due date if only a single date appears
  if (!dueDate) {
    const anyDate = extractDateFromText(fullText);
    if (anyDate && anyDate !== issueDate) {
      dueDate = anyDate;
    }
  }

  // Healthcare classification
  const isDental =
    /\b(tandarts|mondhygi[eë]nist|gebit|infomedics|tandheelkund|orthodont|dental|kies|vulling)\b/i.test(
      lower
    );

  const isDeductible =
    /\b(eigen\s+risico|verplicht\s+eigen\s+risico|ziekenhuis|specialistische\s+hulp|fbto\s+zorgkosten|zorgkosten\s+declaratie)\b/i.test(
      lower
    ) || (vendor === "FBTO Zorgkosten" && !isDental);

  let deductibleYear: number | null = null;
  if (isDeductible) {
    const yearMatch = fullText.match(/(?:eigen\s+risico|zorgkosten|jaar)\s*(?:voor\s+|over\s+)?(202[4-9])/i);
    if (yearMatch) {
      deductibleYear = Number(yearMatch[1]);
    } else if (issueDate) {
      deductibleYear = Number(issueDate.slice(0, 4));
    } else if (dueDate) {
      deductibleYear = Number(dueDate.slice(0, 4));
    } else {
      deductibleYear = 2026;
    }
  }

  // Extract short non-PII note summary (e.g., treatment description)
  let notes: string | null = null;
  const noteMatch = fullText.match(/(?:omschrijving|behandeling|betreft)\s*[:]\s*([^\n]{5,120})/i);
  if (noteMatch) {
    notes = noteMatch[1].trim();
  }

  // Confidence scoring
  let score = 0;
  if (vendor !== "Unknown Vendor") score += 0.25;
  if (amount !== null) score += 0.35;
  if (dueDate !== null) score += 0.2;
  if (paymentReference !== null || invoiceNumber !== null) score += 0.2;

  return {
    vendor,
    invoiceNumber,
    paymentReference,
    amount,
    issueDate,
    dueDate,
    reminderLevel,
    isDeductible,
    deductibleYear,
    isDental,
    notes,
    confidence: Math.round(score * 100) / 100,
    parserSource: "REGEX",
  };
}

/**
 * Optional Gemini fallback when GEMINI_API_KEY is configured and deterministic regex confidence < 0.75.
 */
export async function parseInvoiceEmailWithFallback(input: {
  subject?: string;
  from?: string;
  body: string;
}): Promise<ParsedInvoiceEmail> {
  const regexResult = parseDutchInvoiceEmail(input);

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || regexResult.confidence >= 0.75) {
    return regexResult;
  }

  try {
    const prompt = [
      "Extract structured invoice metadata from this Dutch email as strict JSON.",
      "Fields: vendor (string), invoiceNumber (string|null), paymentReference (string|null), amount (number|null), issueDate (YYYY-MM-DD|null), dueDate (YYYY-MM-DD|null), reminderLevel ('NONE'|'FIRST'|'SECOND'|'COLLECTION'), isDeductible (boolean), deductibleYear (number|null), isDental (boolean), notes (string|null).",
      `Subject: ${input.subject ?? ""}`,
      `From: ${input.from ?? ""}`,
      `Body:\n${input.body.slice(0, 4000)}`,
    ].join("\n");

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );

    if (!resp.ok) return regexResult;
    const data = await resp.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return regexResult;

    const ai = JSON.parse(rawText);
    return {
      vendor: ai.vendor || regexResult.vendor,
      invoiceNumber: ai.invoiceNumber ?? regexResult.invoiceNumber,
      paymentReference: ai.paymentReference ?? regexResult.paymentReference,
      amount: typeof ai.amount === "number" ? ai.amount : regexResult.amount,
      issueDate: ai.issueDate ?? regexResult.issueDate,
      dueDate: ai.dueDate ?? regexResult.dueDate,
      reminderLevel: ai.reminderLevel ?? regexResult.reminderLevel,
      isDeductible: typeof ai.isDeductible === "boolean" ? ai.isDeductible : regexResult.isDeductible,
      deductibleYear: ai.deductibleYear ?? regexResult.deductibleYear,
      isDental: typeof ai.isDental === "boolean" ? ai.isDental : regexResult.isDental,
      notes: ai.notes ?? regexResult.notes,
      confidence: 0.9,
      parserSource: "GEMINI",
    };
  } catch {
    return regexResult;
  }
}

export const SAMPLE_INVOICE_EMAILS = [
  {
    id: "infomedics_reminder",
    label: "Infomedics — 1st Reminder (Dental)",
    from: "Infomedics <noreply@infomedics.nl>",
    subject: "1e herinnering: Uw tandartsrekening van € 89,50 staat nog open",
    body: `Geachte heer/mevrouw,

Wij hebben nog geen betaling ontvangen voor uw tandartsbehandeling. Dit is onze 1e herinnering.

Factuurnummer: IM-2026-99214
Factuurdatum: 20 november 2026
Te betalen bedrag: € 89,50
Uiterlijk betalen voor: 28 december 2026
Betalingskenmerk: 6669 8765 4321 09
Omschrijving: Tandarts controle en röntgenfoto

Met vriendelijke groet,
Infomedics B.V.`,
  },
  {
    id: "fbto_eigen_risico",
    label: "FBTO — Eigen Risico Zorgkosten",
    from: "FBTO Zorgverzekering <zorg@fbto.nl>",
    subject: "Nieuwe rekening zorgkosten eigen risico 2027",
    body: `Beste verzekerde,

Er staat een nieuwe rekening voor u klaar voor uw verplicht eigen risico 2027.

Factuurnummer: FBTO-2027-440192
Factuurdatum: 14 januari 2027
Openstaand bedrag: EUR 142,80
Vervaldatum: 30-01-2027
Betalingskenmerk: 9900001122334455
Betreft: Specialistische hulp polikliniek (eigen risico 2027)

Vriendelijke groet,
FBTO`,
  },
];
