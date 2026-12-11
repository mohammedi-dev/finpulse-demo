import * as XLSX from "xlsx";
import { extractText } from "unpdf";
import {
  categorizeTransaction,
  computeIngTxHash,
  parseDutchEuroAmount,
  parseIngCsv,
  parseIngDate,
  type CategorizationRuleLike,
  type ParsedIngTransaction,
} from "./ing-csv";

export type StatementFormat = "CSV" | "EXCEL" | "PDF" | "PASTE";

export interface UniversalStatementResult {
  format: StatementFormat;
  transactions: ParsedIngTransaction[];
  errors: string[];
}

function excelSerialToDate(serial: number): Date {
  // Excel epoch starts 1899-12-30 UTC
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms);
}

function parseFlexibleDate(val: unknown): Date | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (typeof val === "number" && val > 25000 && val < 80000) {
    return excelSerialToDate(val);
  }
  const s = String(val ?? "").trim();
  if (!s) return null;

  // YYYYMMDD
  if (/^\d{8}$/.test(s)) {
    try {
      return parseIngDate(s);
    } catch {
      return null;
    }
  }
  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})$/);
  if (dmy) {
    return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 12, 0, 0));
  }
  // YYYY-MM-DD
  const ymd = s.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) {
    return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 12, 0, 0));
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Parses Excel (.xlsx / .xls) exports from ING, Rabobank, ABN AMRO, Bunq, or custom spreadsheets.
 */
export function parseExcelStatement(
  buffer: Uint8Array,
  rules: CategorizationRuleLike[] = []
): UniversalStatementResult {
  const wb = XLSX.read(buffer, { type: "array" });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { format: "EXCEL", transactions: [], errors: ["Excel workbook has no sheets."] };
  }

  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  if (rows.length === 0) {
    return { format: "EXCEL", transactions: [], errors: ["Excel worksheet is empty."] };
  }

  const transactions: ParsedIngTransaction[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const entries = Object.entries(row).map(([k, v]) => [k.toLowerCase().trim(), v] as const);
    const pick = (keys: string[]) =>
      entries.find(([k]) => keys.some((cand) => k.includes(cand)))?.[1];

    const rawDate = pick(["datum", "date", "boekdatum", "transactiedatum"]);
    const rawName = pick([
      "naam / omschrijving",
      "naam",
      "counterparty",
      "merchant",
      "omschrijving",
      "tegenpartij",
      "title",
    ]);
    const rawAmount = pick(["bedrag", "amount", "waarde", "eur"]);
    const rawAfBij = pick(["af bij", "af/bij", "debit/credit", "richting"]);
    const rawDesc = pick(["mededelingen", "description", "note", "kenmerk", "mutatiesoort"]);
    const rawIban = pick(["rekening", "iban"]);
    const rawCounterIban = pick(["tegenrekening", "counterparty iban"]);
    const rawCode = pick(["code"]);

    const date = parseFlexibleDate(rawDate);
    if (!date) {
      errors.push(`Row ${i + 2}: Unrecognized date "${String(rawDate)}"`);
      continue;
    }

    const parsedNum =
      typeof rawAmount === "number"
        ? rawAmount
        : parseDutchEuroAmount(String(rawAmount ?? ""));
    if (Number.isNaN(parsedNum) || parsedNum === 0) {
      errors.push(`Row ${i + 2}: Invalid amount "${String(rawAmount)}"`);
      continue;
    }

    const afBijText = String(rawAfBij ?? "").trim().toLowerCase();
    let signedAmount = parsedNum;
    let direction: "Af" | "Bij" = parsedNum >= 0 ? "Bij" : "Af";
    if (afBijText === "af" || afBijText === "debit" || afBijText === "d") {
      signedAmount = -Math.abs(parsedNum);
      direction = "Af";
    } else if (afBijText === "bij" || afBijText === "credit" || afBijText === "c") {
      signedAmount = Math.abs(parsedNum);
      direction = "Bij";
    }

    const counterparty = String(rawName || "Bank Transaction").trim();
    const description = String(rawDesc || counterparty).trim();
    const accountIban = String(rawIban || "").trim();
    const counterpartyIban = String(rawCounterIban || "").trim();
    const mutationCode = String(rawCode || "").trim();
    const dateIso = date.toISOString().slice(0, 10);

    const externalHash = computeIngTxHash({
      dateIso,
      counterparty,
      accountIban,
      counterpartyIban,
      mutationCode,
      direction,
      amount: signedAmount,
      description,
    });

    const { category, type } = categorizeTransaction(
      counterparty,
      description,
      signedAmount,
      rules
    );

    transactions.push({
      externalHash,
      date,
      counterparty,
      accountIban,
      counterpartyIban: counterpartyIban || null,
      mutationCode,
      direction,
      amount: Math.round(signedAmount * 100) / 100,
      mutationType: "Excel Import",
      description,
      type,
      category,
    });
  }

  return { format: "EXCEL", transactions, errors };
}

/**
 * Parses Dutch Bank PDF statement text (ING Af- en bijschrijvingen / ABN / Rabo) line-by-line.
 */
export async function parsePdfBankStatement(
  buffer: Uint8Array,
  rules: CategorizationRuleLike[] = []
): Promise<UniversalStatementResult> {
  const { text } = await extractText(buffer, { mergePages: true });
  const rawText = Array.isArray(text) ? text.join("\n") : String(text || "");
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 6);

  const transactions: ParsedIngTransaction[] = [];
  const errors: string[] = [];

  // Match lines containing a date (DD-MM-YYYY or YYYY-MM-DD) + description + euro amount
  const lineRegex =
    /^(\d{2}[-/]\d{2}[-/]20\d{2}|20\d{2}[-/]\d{2}[-/]\d{2})\s+(.+?)\s+(Af|Bij|[+-])?\s*(?:€|EUR)?\s*([+-]?\d{1,5}(?:\.\d{3})*[.,]\d{2})$/i;

  for (const line of lines) {
    const m = line.match(lineRegex);
    if (!m) continue;

    const date = parseFlexibleDate(m[1]);
    if (!date) continue;

    const counterparty = m[2].trim();
    const dirToken = (m[3] || "").toLowerCase();
    const amtRaw = m[4];
    const parsed = parseDutchEuroAmount(amtRaw);
    if (Number.isNaN(parsed) || parsed === 0) continue;

    let signedAmount = parsed;
    if (dirToken === "af" || dirToken === "-") signedAmount = -Math.abs(parsed);
    else if (dirToken === "bij" || dirToken === "+") signedAmount = Math.abs(parsed);
    else if (!amtRaw.startsWith("+") && !amtRaw.startsWith("-")) {
      // Default bank statement line without sign to debit unless clearly income
      const isLikelyIncome = /salaris|duo|toeslag|zorgtoeslag|freelance|bijbaan/i.test(
        counterparty
      );
      signedAmount = isLikelyIncome ? Math.abs(parsed) : -Math.abs(parsed);
    }

    const direction: "Af" | "Bij" = signedAmount >= 0 ? "Bij" : "Af";
    const dateIso = date.toISOString().slice(0, 10);
    const externalHash = computeIngTxHash({
      dateIso,
      counterparty,
      accountIban: "",
      counterpartyIban: "",
      mutationCode: "PDF",
      direction,
      amount: signedAmount,
      description: counterparty,
    });

    const { category, type } = categorizeTransaction(
      counterparty,
      counterparty,
      signedAmount,
      rules
    );

    transactions.push({
      externalHash,
      date,
      counterparty,
      accountIban: "",
      counterpartyIban: null,
      mutationCode: "PDF",
      direction,
      amount: Math.round(signedAmount * 100) / 100,
      mutationType: "PDF Statement",
      description: counterparty,
      type,
      category,
    });
  }

  if (transactions.length === 0) {
    errors.push(
      "No bank statement rows detected in this PDF. Tip: ING CSV or Excel (.xlsx) exports provide the cleanest structured columns."
    );
  }

  return { format: "PDF", transactions, errors };
}

/**
 * Parses quick tab-separated or comma-separated clipboard paste (from Mijn ING or Excel).
 */
export function parsePastedStatement(
  rawText: string,
  rules: CategorizationRuleLike[] = []
): UniversalStatementResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { format: "PASTE", transactions: [], errors: ["Paste text is empty."] };
  }

  // If it looks like standard CSV with Dutch ING headers, delegate directly
  if (/datum/i.test(trimmed.split(/\r?\n/)[0] || "") && /bedrag/i.test(trimmed.split(/\r?\n/)[0] || "")) {
    const csvRes = parseIngCsv(trimmed, rules);
    return { format: "CSV", ...csvRes };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const transactions: ParsedIngTransaction[] = [];
  const errors: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].includes("\t")
      ? lines[i].split("\t").map((p) => p.trim())
      : lines[i].split(/[;,]/).map((p) => p.trim());

    if (parts.length < 3) continue;
    const date = parseFlexibleDate(parts[0]);
    if (!date) continue;

    const counterparty = parts[1] || "Pasted Transaction";
    // Locate the first valid euro amount column starting from index 2 (supports both
    // `Date | Merchant | Amount | Note` and `Date | Merchant | Note | Amount`)
    let amtIdx = -1;
    let parsed = Number.NaN;
    for (let idx = 2; idx < parts.length; idx++) {
      const candidate = parts[idx];
      if (!/[0-9]/.test(candidate)) continue;
      if (!/^[+-]?\s*(?:€|EUR)?\s*[+-]?\d{1,6}(?:[.,]\d{3})*(?:[.,]\d{1,2})?\s*(?:€|EUR)?$/i.test(candidate)) {
        continue;
      }
      const val = parseDutchEuroAmount(candidate);
      if (!Number.isNaN(val) && val !== 0) {
        amtIdx = idx;
        parsed = val;
        break;
      }
    }
    if (amtIdx === -1 || Number.isNaN(parsed) || parsed === 0) {
      errors.push(`Line ${i + 1}: Invalid amount in "${lines[i]}"`);
      continue;
    }

    const dirHint = parts.find((p, idx) => idx >= 2 && idx !== amtIdx && /^(af|bij|debit|credit)$/i.test(p))?.toLowerCase() || "";
    let signedAmount = parsed;
    if (dirHint === "af" || dirHint === "debit") signedAmount = -Math.abs(parsed);
    else if (dirHint === "bij" || dirHint === "credit") signedAmount = Math.abs(parsed);

    const direction: "Af" | "Bij" = signedAmount >= 0 ? "Bij" : "Af";
    const extraParts = parts.filter(
      (p, idx) => idx >= 2 && idx !== amtIdx && p.length > 0 && !/^(af|bij|debit|credit)$/i.test(p)
    );
    const description = extraParts.length > 0 ? extraParts.join(" — ") : counterparty;

    const externalHash = computeIngTxHash({
      dateIso: date.toISOString().slice(0, 10),
      counterparty,
      accountIban: "",
      counterpartyIban: "",
      mutationCode: "PASTE",
      direction,
      amount: signedAmount,
      description,
    });

    const { category, type } = categorizeTransaction(
      counterparty,
      description,
      signedAmount,
      rules
    );

    transactions.push({
      externalHash,
      date,
      counterparty,
      accountIban: "",
      counterpartyIban: null,
      mutationCode: "PASTE",
      direction,
      amount: Math.round(signedAmount * 100) / 100,
      mutationType: "Quick Paste",
      description,
      type,
      category,
    });
  }

  return { format: "PASTE", transactions, errors };
}
