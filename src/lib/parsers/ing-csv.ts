import crypto from "crypto";

export interface CategorizationRuleLike {
  pattern: string;
  category: string;
  type?: string | null;
}

export interface ParsedIngTransaction {
  externalHash: string;
  date: Date;
  counterparty: string;
  accountIban: string;
  counterpartyIban: string | null;
  mutationCode: string;
  direction: "Af" | "Bij";
  amount: number; // negative for Af, positive for Bij
  mutationType: string;
  description: string;
  type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT";
  category: string;
}

/**
 * Parses Dutch number format like "124,00", "1.234,56", or "124.00".
 */
export function parseDutchEuroAmount(raw: string): number {
  const cleaned = raw.replace(/[€\s"]/g, "").trim();
  if (!cleaned) return NaN;

  // If both dot and comma are present, determine which is decimal separator
  if (cleaned.includes(",") && cleaned.includes(".")) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot) {
      // European: 1.234,56
      return Number(cleaned.replace(/\./g, "").replace(",", "."));
    }
    // US: 1,234.56
    return Number(cleaned.replace(/,/g, ""));
  }

  if (cleaned.includes(",")) {
    return Number(cleaned.replace(",", "."));
  }
  return Number(cleaned);
}

/**
 * Parses a single CSV line handling double-quoted values and escaped quotes.
 */
export function parseCsvLine(line: string, delimiter: "," | ";"): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseIngDate(raw: string): Date {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length === 8) {
    // YYYYMMDD
    const year = Number(digits.slice(0, 4));
    const month = Number(digits.slice(4, 6));
    const day = Number(digits.slice(6, 8));
    return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid ING CSV date: ${raw}`);
  }
  return d;
}

export function computeIngTxHash(fields: {
  dateIso: string;
  counterparty: string;
  accountIban: string;
  counterpartyIban: string;
  mutationCode: string;
  direction: string;
  amount: number;
  description: string;
}): string {
  const canonical = [
    fields.dateIso,
    fields.counterparty.trim().toUpperCase(),
    fields.accountIban.trim().toUpperCase(),
    fields.counterpartyIban.trim().toUpperCase(),
    fields.mutationCode.trim().toUpperCase(),
    fields.direction.trim().toUpperCase(),
    fields.amount.toFixed(2),
    fields.description.trim().replace(/\s+/g, " ").toUpperCase(),
  ].join("|");

  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function categorizeTransaction(
  counterparty: string,
  description: string,
  amount: number,
  rules: CategorizationRuleLike[]
): { category: string; type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT" } {
  const haystack = `${counterparty} ${description}`.toUpperCase();

  // Sort longer/more specific patterns first so "ALBERT HEIJN B.V." beats "ALBERT HEIJN"
  const sortedRules = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);

  for (const rule of sortedRules) {
    if (haystack.includes(rule.pattern.toUpperCase())) {
      const resolvedType =
        (rule.type as "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT" | undefined) ??
        (amount >= 0 ? "INCOME" : "EXPENSE");
      return {
        category: rule.category,
        type: resolvedType,
      };
    }
  }

  return {
    category: amount >= 0 ? "Other Income" : "Uncategorized",
    type: amount >= 0 ? "INCOME" : "EXPENSE",
  };
}

/**
 * Parses official Dutch ING CSV export with deterministic SHA-256 deduplication hashes.
 * Expected columns: Datum, Naam / Omschrijving, Rekening, Tegenrekening, Code, Af Bij, Bedrag (EUR), Mutatiesoort, Mededelingen
 */
export function parseIngCsv(
  csvText: string,
  rules: CategorizationRuleLike[] = []
): { transactions: ParsedIngTransaction[]; errors: string[] } {
  const cleanedText = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleanedText) {
    return { transactions: [], errors: ["CSV file is empty."] };
  }

  const lines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { transactions: [], errors: ["CSV contains no data rows."] };
  }

  const headerLine = lines[0];
  const semicolonCount = (headerLine.match(/;/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delimiter: "," | ";" = semicolonCount > commaCount ? ";" : ",";

  const headers = parseCsvLine(headerLine, delimiter).map((h) => h.toLowerCase());

  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const colDatum = findCol(["datum", "date"]);
  const colNaam = findCol(["naam / omschrijving", "naam", "omschrijving", "name"]);
  const colRekening = findCol(["rekening", "account"]);
  const colTegen = findCol(["tegenrekening", "counterparty"]);
  const colCode = findCol(["code"]);
  const colAfBij = findCol(["af bij", "debit/credit", "af/bij"]);
  const colBedrag = findCol(["bedrag", "amount"]);
  const colMutatie = findCol(["mutatiesoort", "mutation"]);
  const colMededelingen = findCol(["mededelingen", "notifications", "description"]);

  if (colDatum === -1 || colNaam === -1 || colBedrag === -1) {
    return {
      transactions: [],
      errors: [
        "Missing required Dutch ING CSV columns (Datum, Naam / Omschrijving, Bedrag (EUR)).",
      ],
    };
  }

  const transactions: ParsedIngTransaction[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    try {
      const cols = parseCsvLine(lines[i], delimiter);
      const rawDate = cols[colDatum] ?? "";
      const counterparty = cols[colNaam] ?? "Unknown";
      const accountIban = colRekening >= 0 ? cols[colRekening] ?? "" : "";
      const counterpartyIban = colTegen >= 0 ? cols[colTegen] ?? "" : "";
      const mutationCode = colCode >= 0 ? cols[colCode] ?? "" : "";
      const afBijRaw = (colAfBij >= 0 ? cols[colAfBij] ?? "Af" : "Af").trim();
      const rawAmount = cols[colBedrag] ?? "";
      const mutationType = colMutatie >= 0 ? cols[colMutatie] ?? "" : "";
      const mededelingen = colMededelingen >= 0 ? cols[colMededelingen] ?? "" : "";

      const date = parseIngDate(rawDate);
      const parsedMagnitude = parseDutchEuroAmount(rawAmount);
      if (Number.isNaN(parsedMagnitude)) {
        errors.push(`Row ${i + 1}: Invalid amount "${rawAmount}"`);
        continue;
      }

      const isCredit =
        afBijRaw.toLowerCase() === "bij" ||
        afBijRaw.toLowerCase() === "credit" ||
        (colAfBij === -1 && parsedMagnitude > 0);
      const direction: "Af" | "Bij" = isCredit ? "Bij" : "Af";
      const signedAmount =
        direction === "Bij" ? Math.abs(parsedMagnitude) : -Math.abs(parsedMagnitude);

      const description = [mutationType, mededelingen].filter(Boolean).join(" — ") || counterparty;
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
        mutationType,
        description,
        type,
        category,
      });
    } catch (err) {
      errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : "Parse error"}`);
    }
  }

  return { transactions, errors };
}
