import crypto from "crypto";
import { parseCsvLine, parseDutchEuroAmount } from "./ing-csv";

export interface ParsedTrCsvRow {
  externalHash: string;
  date: Date;
  counterparty: string;
  description: string;
  amount: number;
  type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT";
  category: string;
  balanceAfter?: number;
}

export function parseTradeRepublicCsv(csvText: string): {
  transactions: ParsedTrCsvRow[];
  latestCashBalance: number | null;
  errors: string[];
} {
  const cleaned = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { transactions: [], latestCashBalance: null, errors: ["CSV file is empty."] };
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { transactions: [], latestCashBalance: null, errors: ["CSV has no data rows."] };
  }

  const headerLine = lines[0];
  const delimiter: "," | ";" =
    (headerLine.match(/;/g) || []).length > (headerLine.match(/,/g) || []).length ? ";" : ",";

  const headers = parseCsvLine(headerLine, delimiter).map((h) => h.toLowerCase());
  const findCol = (keys: string[]) =>
    headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const colDate = findCol(["date", "datum", "timestamp"]);
  const colType = findCol(["type", "typ", "event"]);
  const colDesc = findCol(["description", "title", "omschrijving", "note", "name"]);
  const colAmount = findCol(["amount", "bedrag", "betrag", "value"]);
  const colBalance = findCol(["balance", "saldo"]);

  if (colDate === -1 || colAmount === -1) {
    return {
      transactions: [],
      latestCashBalance: null,
      errors: ["Trade Republic CSV must contain Date/Datum and Amount/Bedrag columns."],
    };
  }

  const transactions: ParsedTrCsvRow[] = [];
  const errors: string[] = [];
  let latestCashBalance: number | null = null;
  let latestDateMs = -Infinity;

  for (let i = 1; i < lines.length; i++) {
    try {
      const cols = parseCsvLine(lines[i], delimiter);
      const rawDate = cols[colDate] ?? "";
      const rawType = colType >= 0 ? cols[colType] ?? "" : "";
      const rawDesc = colDesc >= 0 ? cols[colDesc] ?? "" : "";
      const rawAmount = cols[colAmount] ?? "";
      const rawBalance = colBalance >= 0 ? cols[colBalance] ?? "" : "";

      const date = new Date(rawDate);
      if (Number.isNaN(date.getTime())) {
        errors.push(`Row ${i + 1}: Invalid date "${rawDate}"`);
        continue;
      }

      const amount = parseDutchEuroAmount(rawAmount);
      if (Number.isNaN(amount)) {
        errors.push(`Row ${i + 1}: Invalid amount "${rawAmount}"`);
        continue;
      }

      let balanceAfter: number | undefined;
      if (rawBalance) {
        const parsedBal = parseDutchEuroAmount(rawBalance);
        if (!Number.isNaN(parsedBal)) {
          balanceAfter = Math.round(parsedBal * 100) / 100;
          if (date.getTime() >= latestDateMs) {
            latestDateMs = date.getTime();
            latestCashBalance = balanceAfter;
          }
        }
      }

      const lower = `${rawType} ${rawDesc}`.toLowerCase();
      let type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT" =
        amount >= 0 ? "INCOME" : "EXPENSE";
      let category = "Trade Republic";

      if (lower.includes("interest") || lower.includes("rente") || lower.includes("dividend")) {
        type = "INCOME";
        category = "Interest";
      } else if (lower.includes("buy") || lower.includes("etf") || lower.includes("savings plan") || lower.includes("trade")) {
        type = "INVESTMENT";
        category = "ETF Investment";
      } else if (lower.includes("deposit") || lower.includes("transfer") || lower.includes("storting")) {
        type = "TRANSFER";
        category = "Savings Transfer";
      }

      const counterparty = rawType || "Trade Republic";
      const description = rawDesc || rawType || "Trade Republic statement entry";
      const externalHash = crypto
        .createHash("sha256")
        .update(`TR|${date.toISOString().slice(0, 10)}|${counterparty}|${description}|${amount.toFixed(2)}`)
        .digest("hex");

      transactions.push({
        externalHash,
        date,
        counterparty,
        description,
        amount: Math.round(amount * 100) / 100,
        type,
        category,
        balanceAfter,
      });
    } catch (err) {
      errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : "Parse error"}`);
    }
  }

  return { transactions, latestCashBalance, errors };
}
