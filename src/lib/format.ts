import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const euroFormatter = new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Consistent Euro currency format used across the entire FinPulse app: e.g., €1,247.00
 */
export function formatEuro(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const normalized = Math.abs(safe) < 0.005 ? 0 : safe;
  return euroFormatter.format(normalized);
}

export function formatSignedEuro(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(safe) < 0.005) return formatEuro(0);
  return safe > 0 ? `+${formatEuro(safe)}` : formatEuro(safe);
}

export function formatPct(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(digits)}%`;
}

/**
 * Accepts both dot ("1025.50") and Dutch comma ("1.025,50" / "168,75") numeric inputs.
 */
export function parseFlexibleNumber(raw: string | number): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  const cleaned = raw.replace(/[€\s]/g, "").trim();
  if (!cleaned) return NaN;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      return Number(cleaned.replace(/\./g, "").replace(",", "."));
    }
    return Number(cleaned.replace(/,/g, ""));
  }
  if (cleaned.includes(",")) {
    return Number(cleaned.replace(",", "."));
  }
  return Number(cleaned);
}

export function formatDateShort(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatMonthYear(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const month = SHORT_MONTHS[d.getUTCMonth()] ?? "Jan";
  return `${month} ${d.getUTCFullYear()}`;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function formatCompactMonth(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const month = SHORT_MONTHS[d.getUTCMonth()] ?? "Jan";
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${month} '${yy}`;
}

export function formatDayMonth(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const month = SHORT_MONTHS[d.getUTCMonth()] ?? "Jan";
  return `${dd} ${month}`;
}

export function toIsoDateInput(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function getDaysUntil(
  date: Date | string,
  referenceDate: Date = new Date()
): number {
  const target = typeof date === "string" ? new Date(date) : date;
  const refMidnight = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const targetMidnight = Date.UTC(
    target.getUTCFullYear(),
    target.getUTCMonth(),
    target.getUTCDate()
  );
  return Math.ceil((targetMidnight - refMidnight) / (1000 * 60 * 60 * 24));
}

export function formatTrackedEtfLabel(count: number): string {
  return count === 1 ? "1 tracked ETF" : `${count} tracked ETFs`;
}
