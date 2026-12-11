export const DEFAULT_GMAIL_QUERY = "label:Finances OR from:(Infomedics OR fbto)";

function isWrappedInOuterParens(expr: string): boolean {
  if (!expr.startsWith("(") || !expr.endsWith(")")) return false;
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0 && i < expr.length - 1) {
        return false;
      }
    }
  }
  return depth === 0;
}

/**
 * Normalizes a Gmail search query for Google Apps Script by wrapping any OR
 * expression in parentheses before appending `newer_than:30d`.
 */
export function formatAppsScriptSearchQuery(rawQuery?: string): string {
  const base = (rawQuery || DEFAULT_GMAIL_QUERY)
    .trim()
    .replace(/\s+newer_than:\S+/gi, "")
    .trim();
  const body = base || DEFAULT_GMAIL_QUERY;
  const grouped = isWrappedInOuterParens(body) ? body : `(${body})`;
  return `${grouped} newer_than:30d`;
}
