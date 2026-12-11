export interface DutchRuleDefinition {
  pattern: string;
  category: string;
  type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT" | null;
}

/**
 * Default & Dutch recurring merchant auto-categorization rules.
 * Longer/more specific patterns automatically take precedence during matching.
 */
export const DEFAULT_DUTCH_RULES: readonly DutchRuleDefinition[] = [
  { pattern: "ALBERT HEIJN B.V.", category: "Salary", type: "INCOME" },
  { pattern: "DUO", category: "Student Grant", type: "INCOME" },
  { pattern: "BELASTINGDIENST", category: "Allowance", type: "INCOME" },
  { pattern: "FREELANCE TECH", category: "Side Income", type: "INCOME" },
  { pattern: "FREELANCE", category: "Side Income", type: "INCOME" },
  { pattern: "UNIVERSITY TUITION", category: "Education", type: "EXPENSE" },
  { pattern: "COLLEGEGELD", category: "Education", type: "EXPENSE" },
  { pattern: "FBTO", category: "Healthcare", type: "EXPENSE" },
  { pattern: "INFOMEDICS", category: "Healthcare", type: "EXPENSE" },
  { pattern: "BASIC-FIT", category: "Fitness", type: "EXPENSE" },
  { pattern: "SPOTIFY", category: "Subscriptions", type: "EXPENSE" },
  { pattern: "GOOGLE GEMINI", category: "Subscriptions", type: "EXPENSE" },
  { pattern: "ODIDO", category: "Telecom", type: "EXPENSE" },
  { pattern: "VIA TIKKIE", category: "Transfers / Tikkie", type: null },
  { pattern: "TIKKIE", category: "Transfers / Tikkie", type: null },
  { pattern: "CAMPUS CAFE", category: "Dining", type: "EXPENSE" },
  { pattern: "CAMPUS FOODCOURT", category: "Dining", type: "EXPENSE" },
  { pattern: "THUISBEZORGD", category: "Dining", type: "EXPENSE" },
  { pattern: "MGP*VINTED", category: "Shopping", type: "EXPENSE" },
  { pattern: "VINTED", category: "Shopping", type: "EXPENSE" },
  { pattern: "BOL.COM", category: "Shopping", type: "EXPENSE" },
  { pattern: "ACTION", category: "Shopping", type: "EXPENSE" },
  { pattern: "HEMA", category: "Shopping", type: "EXPENSE" },
  { pattern: "KRUIDVAT", category: "Personal Care", type: "EXPENSE" },
  { pattern: "ETOS", category: "Personal Care", type: "EXPENSE" },
  { pattern: "ALBERT HEIJN", category: "Groceries", type: "EXPENSE" },
  { pattern: "JUMBO", category: "Groceries", type: "EXPENSE" },
  { pattern: "LIDL", category: "Groceries", type: "EXPENSE" },
  { pattern: "DIRK", category: "Groceries", type: "EXPENSE" },
  { pattern: "ALDI", category: "Groceries", type: "EXPENSE" },
  { pattern: "NS REIZIGERS", category: "Transport", type: "EXPENSE" },
  { pattern: "NS GROEP", category: "Transport", type: "EXPENSE" },
  { pattern: "OVPAY", category: "Transport", type: "EXPENSE" },
  { pattern: "HTM ", category: "Transport", type: "EXPENSE" },
  { pattern: "TRADE REPUBLIC", category: "Savings Transfer", type: "TRANSFER" },
];

/**
 * Extracts a clean, reusable merchant prefix from raw Dutch bank descriptions:
 * - "Campus Foodcourt 1140" -> "Campus Foodcourt"
 * - "Supermarkt Centrum 120" -> "Supermarkt Centrum"
 * - "MGP*Vinted 88421" -> "MGP*Vinted"
 * - "J. Jansen via Tikkie" -> "via Tikkie"
 */
export function extractMerchantPrefix(counterparty: string): string {
  const cleaned = counterparty.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  if (/via\s+tikkie/i.test(cleaned)) {
    return "via Tikkie";
  }

  // Strip trailing terminal/store numbers and any trailing city/branch after digits
  const stripped = cleaned
    .replace(/\s+#?\d{2,}.*$/, "")
    .replace(/\s+[A-Z]{2}\s*$/, "")
    .trim();

  if (stripped.length >= 3) {
    return stripped;
  }
  return cleaned;
}

export function findMatchingTransactionsForPrefix<
  T extends { id: string; counterparty: string; description: string; category: string }
>(
  prefix: string,
  transactions: T[],
  excludeId: string,
  targetCategory: string
): T[] {
  const normalized = prefix.trim().toUpperCase();
  if (normalized.length < 2) return [];
  return transactions.filter((t) => {
    if (t.id === excludeId) return false;
    if (t.category === targetCategory) return false;
    return `${t.counterparty} ${t.description}`.toUpperCase().includes(normalized);
  });
}

export interface BatchCategorizationMatch {
  id: string;
  counterparty: string;
  previousCategory: string;
  previousType: string;
  nextCategory: string;
  nextType: string | null;
  matchedPattern: string;
  isBuiltInRule: boolean;
}

export function computeBatchCategorizationPlan<
  T extends {
    id: string;
    counterparty: string;
    description: string;
    amount: number;
    category: string;
    type: string;
  }
>(
  transactions: T[],
  activeRules: Array<{ pattern: string; category: string; type?: string | null }>,
  options?: { onlyUncategorized?: boolean; includeDefaultDutchRules?: boolean }
): {
  matches: BatchCategorizationMatch[];
  rulesToUpsert: DutchRuleDefinition[];
} {
  const onlyUncategorized = options?.onlyUncategorized ?? true;
  const includeDefaults = options?.includeDefaultDutchRules ?? true;

  const mergedMap = new Map<
    string,
    {
      pattern: string;
      category: string;
      type: "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT" | null;
      isBuiltIn: boolean;
    }
  >();

  if (includeDefaults) {
    for (const r of DEFAULT_DUTCH_RULES) {
      mergedMap.set(r.pattern.toUpperCase(), {
        pattern: r.pattern.toUpperCase(),
        category: r.category,
        type: r.type,
        isBuiltIn: true,
      });
    }
  }

  for (const r of activeRules) {
    const key = r.pattern.trim().toUpperCase();
    if (!key) continue;
    mergedMap.set(key, {
      pattern: key,
      category: r.category,
      type: (r.type as DutchRuleDefinition["type"]) ?? null,
      isBuiltIn: false,
    });
  }

  const sortedRules = Array.from(mergedMap.values()).sort(
    (a, b) => b.pattern.length - a.pattern.length
  );

  const matches: BatchCategorizationMatch[] = [];
  const rulesUsedMap = new Map<string, DutchRuleDefinition>();

  for (const tx of transactions) {
    if (onlyUncategorized && tx.category !== "Uncategorized") continue;
    const haystack = `${tx.counterparty} ${tx.description}`.toUpperCase();
    const matched = sortedRules.find((r) => haystack.includes(r.pattern));
    if (!matched) continue;
    if (matched.category === tx.category && (!matched.type || matched.type === tx.type)) {
      continue;
    }

    const nextType =
      matched.type ?? (tx.amount >= 0 ? "INCOME" : "EXPENSE");

    matches.push({
      id: tx.id,
      counterparty: tx.counterparty,
      previousCategory: tx.category,
      previousType: tx.type,
      nextCategory: matched.category,
      nextType,
      matchedPattern: matched.pattern,
      isBuiltInRule: matched.isBuiltIn,
    });

    if (matched.isBuiltIn) {
      rulesUsedMap.set(matched.pattern, {
        pattern: matched.pattern,
        category: matched.category,
        type: matched.type,
      });
    }
  }

  return {
    matches,
    rulesToUpsert: Array.from(rulesUsedMap.values()),
  };
}
