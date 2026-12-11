import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { categorizeTransaction, computeIngTxHash } from "@/lib/parsers/ing-csv";
import { roundCents } from "@/lib/finance";
import {
  reconcileInvoicesWithTransactions,
  reconcilePendingApplePayTransaction,
} from "@/lib/reconcile";

export const ENABLE_BANKING_BASE_URL = "https://api.enablebanking.com";
export const ENABLE_BANKING_PROVIDER = "ENABLE_BANKING_ING";
const DEFAULT_ASPSP_NAME = "ING";
const DEFAULT_ASPSP_COUNTRY = "NL";
const MAX_PAGINATION_PAGES = 15;

export interface EnableBankingCredentials {
  applicationId: string;
  privateKeyPem: string;
  sessionId?: string;
}

export interface EnableBankingAccountSummary {
  uid: string;
  iban?: string;
  maskedIban?: string;
  currency?: string;
  name?: string;
  cashAccountType?: string;
}

export interface EnableBankingMetadata {
  aspspName: string;
  aspspCountry: string;
  accountUid?: string;
  iban?: string;
  maskedIban?: string;
  trCashAccountUid?: string;
  trCashMaskedIban?: string;
  pendingState?: string;
  pendingStateExpiresAt?: string;
  accounts?: EnableBankingAccountSummary[];
}

export interface EnableBankingApiTransaction {
  entry_reference?: string;
  transaction_id?: string;
  transaction_amount?: {
    amount?: string | number;
    currency?: string;
  };
  credit_debit_indicator?: "CRDT" | "DBIT" | string;
  status?: string;
  booking_date?: string;
  value_date?: string;
  transaction_date?: string;
  creditor?: { name?: string };
  creditor_account?: { iban?: string };
  debtor?: { name?: string };
  debtor_account?: { iban?: string };
  remittance_information?: string[] | string;
  bank_transaction_code?: { description?: string; code?: string };
}

export interface NormalizedEnableBankingTx {
  externalId: string | null;
  externalHash: string;
  date: Date;
  counterparty: string;
  description: string;
  counterpartyIban: string | null;
  amount: number;
  type: "INCOME" | "EXPENSE" | "TRANSFER";
  mutationCode: string | null;
  isPending: boolean;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/**
 * Normalizes a pasted, uploaded, or env-stored RSA PEM private key.
 * Handles Windows CRLF, literal escaped `\n` sequences, and accidental surrounding quotes.
 */
export function normalizePrivateKeyPem(raw: string): string {
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  cleaned = cleaned
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  if (!cleaned) return "";
  return `${cleaned}\n`;
}

/**
 * Validates that a normalized string is a parseable RSA private key (PKCS#8 or PKCS#1).
 */
export function validateRsaPrivateKey(rawPem: string): {
  pem: string;
  keyObject: crypto.KeyObject;
} {
  const pem = normalizePrivateKeyPem(rawPem);
  if (!pem.includes("-----BEGIN") || !pem.includes("PRIVATE KEY-----")) {
    throw new Error(
      "Invalid PEM format: expected a PEM RSA private key (-----BEGIN PRIVATE KEY----- or -----BEGIN RSA PRIVATE KEY-----)."
    );
  }
  try {
    const keyObject = crypto.createPrivateKey(pem);
    if (keyObject.type !== "private" || keyObject.asymmetricKeyType !== "rsa") {
      throw new Error(
        `Unsupported key type "${keyObject.asymmetricKeyType ?? "unknown"}": Enable Banking requires an RSA private key.`
      );
    }
    return { pem, keyObject };
  } catch (err) {
    if (err instanceof Error && err.message.includes("Unsupported key type")) {
      throw err;
    }
    throw new Error(
      "Could not parse RSA private key (.pem). Please check that the full key contents were pasted or uploaded."
    );
  }
}

/**
 * Generates a short-lived RS256 JWT compliant with Enable Banking's PSD2 REST API.
 * Header: { typ: "JWT", alg: "RS256", kid: applicationId }
 * Payload: { iss: "enablebanking.com", aud: "api.enablebanking.com", iat, exp }
 */
export function signEnableBankingJwt(
  applicationId: string,
  privateKeyPem: string,
  ttlSeconds = 600,
  nowEpochSeconds?: number
): string {
  const appId = applicationId.trim();
  if (!appId) {
    throw new Error("Enable Banking Application ID is required.");
  }
  const { keyObject } = validateRsaPrivateKey(privateKeyPem);
  const iat = nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const exp = iat + Math.max(60, Math.min(ttlSeconds, 3600));

  const header = {
    typ: "JWT",
    alg: "RS256",
    kid: appId,
  };

  const payload = {
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat,
    exp,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto.sign(
    "RSA-SHA256",
    Buffer.from(signingInput, "utf8"),
    keyObject
  );

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function normalizeIban(iban: string | null | undefined): string {
  return (iban ?? "").replace(/\s+/g, "").toUpperCase();
}

/**
 * Selects the stable primary checking account across 90-day PSD2 re-authorizations
 * by matching normalized IBAN first (surviving rotated Enable Banking account_uids),
 * then falling back to primary EUR checking (CACC) -> first EUR account -> first account.
 */
export function selectPrimaryEnableBankingAccount(
  accounts: EnableBankingAccountSummary[],
  preferredIban?: string | null
): EnableBankingAccountSummary {
  const targetIban = normalizeIban(preferredIban);
  if (targetIban) {
    const exactMatch = accounts.find((a) => normalizeIban(a.iban) === targetIban);
    if (exactMatch) return exactMatch;
  }

  return (
    accounts.find((a) => a.currency === "EUR" && a.cashAccountType === "CACC") ||
    accounts.find((a) => a.currency === "EUR") ||
    accounts[0]
  );
}

export function maskIban(iban: string | null | undefined): string | null {
  if (!iban) return null;
  const compact = iban.replace(/\s+/g, "").toUpperCase();
  if (compact.length < 8) return compact;
  const prefix = compact.slice(0, 8);
  const suffix = compact.slice(-4);
  return `${prefix.slice(0, 4)} ${prefix.slice(4, 8)} •••• •••• ${suffix}`;
}

export function mapEnableBankingTransaction(
  tx: EnableBankingApiTransaction,
  accountIban: string
): NormalizedEnableBankingTx | null {
  const rawAmt = Number.parseFloat(String(tx.transaction_amount?.amount ?? "NaN"));
  if (!Number.isFinite(rawAmt) || rawAmt === 0) return null;

  const indicator = (tx.credit_debit_indicator || "").toUpperCase();
  const signedAmount =
    indicator === "DBIT"
      ? -Math.abs(rawAmt)
      : indicator === "CRDT"
      ? Math.abs(rawAmt)
      : rawAmt;
  const amount = roundCents(signedAmount);

  const dateStr = tx.booking_date || tx.value_date || tx.transaction_date;
  const parsedDate = dateStr ? new Date(`${dateStr.slice(0, 10)}T12:00:00Z`) : new Date();
  const date = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  const counterparty = (
    (amount < 0 ? tx.creditor?.name : tx.debtor?.name) ||
    tx.creditor?.name ||
    tx.debtor?.name ||
    "ING Transaction"
  ).trim();

  const counterpartyIban =
    (amount < 0 ? tx.creditor_account?.iban : tx.debtor_account?.iban) ||
    tx.creditor_account?.iban ||
    tx.debtor_account?.iban ||
    null;

  const remittance = Array.isArray(tx.remittance_information)
    ? tx.remittance_information.filter(Boolean).join(" ")
    : tx.remittance_information || "";

  const description = (
    remittance ||
    tx.bank_transaction_code?.description ||
    counterparty
  ).trim();

  const externalId = (tx.entry_reference || tx.transaction_id || "").trim() || null;
  const mutationCode = tx.bank_transaction_code?.code || "EB";
  const type: "INCOME" | "EXPENSE" | "TRANSFER" = amount >= 0 ? "INCOME" : "EXPENSE";

  const externalHash = computeIngTxHash({
    dateIso: date.toISOString().slice(0, 10),
    counterparty,
    accountIban: accountIban || "ING",
    counterpartyIban: counterpartyIban || "",
    mutationCode,
    direction: amount < 0 ? "Af" : "Bij",
    amount: Math.abs(amount),
    description,
  });

  const statusUpper = (tx.status || "BOOK").toUpperCase();
  const isPending = statusUpper === "PDNG" || statusUpper === "PENDING";

  return {
    externalId,
    externalHash,
    date,
    counterparty,
    description,
    counterpartyIban,
    amount,
    type,
    mutationCode,
    isPending,
  };
}

export async function fetchAllEnableBankingTransactions(
  accountUid: string,
  jwt: string,
  dateFrom: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; transactions: EnableBankingApiTransaction[] } | { ok: false; status: number; error: string }> {
  const all: EnableBankingApiTransaction[] = [];
  let continuationKey: string | undefined;

  for (let page = 0; page < MAX_PAGINATION_PAGES; page++) {
    const url = new URL(`${ENABLE_BANKING_BASE_URL}/accounts/${encodeURIComponent(accountUid)}/transactions`);
    url.searchParams.set("date_from", dateFrom);
    url.searchParams.set("strategy", "default");
    if (continuationKey) {
      url.searchParams.set("continuation_key", continuationKey);
    }

    const res = await fetchImpl(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        status: res.status,
        error: text || `Enable Banking transactions returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      transactions?: EnableBankingApiTransaction[];
      continuation_key?: string | null;
    };

    if (Array.isArray(data.transactions)) {
      all.push(...data.transactions);
    }

    if (data.continuation_key && typeof data.continuation_key === "string") {
      continuationKey = data.continuation_key;
    } else {
      break;
    }
  }

  return { ok: true, transactions: all };
}

export async function getEnableBankingConfig(prisma: PrismaClient) {
  const row = await prisma.integrationConfig.findUnique({
    where: { provider: ENABLE_BANKING_PROVIDER },
  });

  let creds: EnableBankingCredentials | null = null;
  if (row?.encryptedCredentials) {
    try {
      creds = decryptJson<EnableBankingCredentials>(row.encryptedCredentials);
    } catch {
      creds = null;
    }
  }

  // Optional env fallback when DB credentials haven't been saved via Settings UI yet
  const envAppId = process.env.ENABLE_BANKING_APP_ID?.trim() || "";
  const envPrivateKey = process.env.ENABLE_BANKING_PRIVATE_KEY
    ? normalizePrivateKeyPem(process.env.ENABLE_BANKING_PRIVATE_KEY)
    : "";

  if ((!creds?.applicationId || !creds?.privateKeyPem) && envAppId && envPrivateKey) {
    creds = {
      applicationId: creds?.applicationId || envAppId,
      privateKeyPem: creds?.privateKeyPem || envPrivateKey,
      sessionId: creds?.sessionId,
    };
  }

  let parsedMeta: Partial<EnableBankingMetadata> = {};
  if (row?.metadataJson) {
    try {
      parsedMeta = JSON.parse(row.metadataJson) as Partial<EnableBankingMetadata>;
    } catch {
      parsedMeta = {};
    }
  }

  const meta: EnableBankingMetadata = {
    aspspName: parsedMeta.aspspName || DEFAULT_ASPSP_NAME,
    aspspCountry: parsedMeta.aspspCountry || DEFAULT_ASPSP_COUNTRY,
    accountUid: parsedMeta.accountUid,
    iban: parsedMeta.iban,
    maskedIban: parsedMeta.maskedIban,
    trCashAccountUid: parsedMeta.trCashAccountUid,
    trCashMaskedIban: parsedMeta.trCashMaskedIban,
    pendingState: parsedMeta.pendingState,
    pendingStateExpiresAt: parsedMeta.pendingStateExpiresAt,
    accounts: parsedMeta.accounts,
  };

  return { row, creds, meta };
}

export async function saveEnableBankingConfig(
  prisma: PrismaClient,
  input: {
    applicationId: string;
    privateKeyPem?: string;
    aspspName?: string;
    aspspCountry?: string;
  }
) {
  const { row, creds: existingCreds, meta: existingMeta } = await getEnableBankingConfig(prisma);
  const appId = input.applicationId.trim();
  if (!appId) {
    throw new Error("Application ID is required.");
  }

  let finalPem = existingCreds?.privateKeyPem || "";
  if (input.privateKeyPem && input.privateKeyPem.trim().length > 0) {
    const validated = validateRsaPrivateKey(input.privateKeyPem);
    finalPem = validated.pem;
  } else if (finalPem) {
    validateRsaPrivateKey(finalPem);
  } else {
    throw new Error("RSA Private Key (.pem) is required.");
  }

  const nextCreds: EnableBankingCredentials = {
    applicationId: appId,
    privateKeyPem: finalPem,
    sessionId: existingCreds?.sessionId,
  };

  const nextMeta: EnableBankingMetadata = {
    ...existingMeta,
    aspspName: input.aspspName?.trim() || existingMeta.aspspName || DEFAULT_ASPSP_NAME,
    aspspCountry:
      input.aspspCountry?.trim().toUpperCase() ||
      existingMeta.aspspCountry ||
      DEFAULT_ASPSP_COUNTRY,
  };

  const isAlreadyLinked = Boolean(nextCreds.sessionId && nextMeta.accountUid);

  return prisma.integrationConfig.upsert({
    where: { provider: ENABLE_BANKING_PROVIDER },
    update: {
      encryptedCredentials: encryptJson(nextCreds),
      metadataJson: JSON.stringify(nextMeta),
      status: isAlreadyLinked ? row?.status || "CONNECTED" : "DISCONNECTED",
      lastError: null,
    },
    create: {
      provider: ENABLE_BANKING_PROVIDER,
      enabled: false,
      status: "DISCONNECTED",
      encryptedCredentials: encryptJson(nextCreds),
      metadataJson: JSON.stringify(nextMeta),
    },
  });
}

export async function startEnableBankingAuth(
  prisma: PrismaClient,
  redirectUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ authUrl: string; state: string; validUntil: string }> {
  const { creds, meta } = await getEnableBankingConfig(prisma);
  if (!creds?.applicationId || !creds?.privateKeyPem) {
    throw new Error(
      "Save your Enable Banking Application ID and RSA .pem private key first."
    );
  }

  const jwt = signEnableBankingJwt(creds.applicationId, creds.privateKeyPem);
  const state = crypto.randomBytes(24).toString("hex");
  const validUntilDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const validUntil = validUntilDate.toISOString();

  const res = await fetchImpl(`${ENABLE_BANKING_BASE_URL}/auth`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      access: {
        valid_until: validUntil,
      },
      aspsp: {
        name: meta.aspspName || DEFAULT_ASPSP_NAME,
        country: meta.aspspCountry || DEFAULT_ASPSP_COUNTRY,
      },
      state,
      redirect_url: redirectUrl,
      psu_type: "personal",
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Enable Banking /auth failed (HTTP ${res.status}): ${errText || "Check Application ID, .pem key, and registered Redirect URL."}`
    );
  }

  const data = (await res.json()) as { url?: string };
  if (!data.url) {
    throw new Error("Enable Banking /auth did not return an authorization URL.");
  }

  const nextMeta: EnableBankingMetadata = {
    ...meta,
    pendingState: state,
    pendingStateExpiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };

  await prisma.integrationConfig.update({
    where: { provider: ENABLE_BANKING_PROVIDER },
    data: {
      metadataJson: JSON.stringify(nextMeta),
      lastError: null,
    },
  });

  return { authUrl: data.url, state, validUntil };
}

export async function completeEnableBankingCallback(
  prisma: PrismaClient,
  code: string,
  state: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  sessionId: string;
  accountUid: string;
  maskedIban: string | null;
  consentValidUntil: Date;
  syncResult: { ok: boolean; importedCount?: number; reconciledApplePay?: number; message: string };
}> {
  const { creds, meta } = await getEnableBankingConfig(prisma);
  if (!creds?.applicationId || !creds?.privateKeyPem) {
    throw new Error("Enable Banking credentials are not configured.");
  }

  if (!meta.pendingState || !state) {
    throw new Error("Missing or expired OAuth state parameter.");
  }

  const expectedBuf = Buffer.from(meta.pendingState, "utf8");
  const actualBuf = Buffer.from(state, "utf8");
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    throw new Error("Invalid OAuth state parameter (CSRF check failed).");
  }

  if (
    meta.pendingStateExpiresAt &&
    new Date(meta.pendingStateExpiresAt).getTime() < Date.now()
  ) {
    throw new Error("Authorization state expired. Please start ING linking again.");
  }

  const jwt = signEnableBankingJwt(creds.applicationId, creds.privateKeyPem);
  const res = await fetchImpl(`${ENABLE_BANKING_BASE_URL}/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ code }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Enable Banking /sessions exchange failed (HTTP ${res.status}): ${errText}`
    );
  }

  const data = (await res.json()) as {
    session_id?: string;
    accounts?: Array<{
      uid?: string;
      account_id?: { iban?: string };
      currency?: string;
      name?: string;
      cash_account_type?: string;
    }>;
    access?: { valid_until?: string };
  };

  if (!data.session_id || !Array.isArray(data.accounts) || data.accounts.length === 0) {
    throw new Error("Enable Banking returned no accessible ING accounts.");
  }

  const normalizedAccounts: EnableBankingAccountSummary[] = data.accounts
    .filter((a) => Boolean(a.uid))
    .map((a) => ({
      uid: a.uid!,
      iban: a.account_id?.iban,
      maskedIban: maskIban(a.account_id?.iban) ?? undefined,
      currency: a.currency || "EUR",
      name: a.name,
      cashAccountType: a.cash_account_type,
    }));

  // Match on stable IBAN first so 90-day re-authorizations survive rotated account_uids
  const existingIngAcc = await prisma.account.findFirst({ where: { type: "ING" } });
  const existingTrCashAcc = await prisma.account.findFirst({
    where: { type: "TRADE_REPUBLIC_CASH" },
  });
  const primary = selectPrimaryEnableBankingAccount(
    normalizedAccounts,
    meta.iban || existingIngAcc?.iban
  );

  // Detect optional Trade Republic Cash IBAN if linked in the same session
  const trIbanTarget = normalizeIban(existingTrCashAcc?.iban);
  const matchedTrCash = trIbanTarget
    ? normalizedAccounts.find(
        (a) => a.uid !== primary.uid && normalizeIban(a.iban) === trIbanTarget
      )
    : undefined;

  const consentValidUntil = data.access?.valid_until
    ? new Date(data.access.valid_until)
    : new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

  const nextCreds: EnableBankingCredentials = {
    ...creds,
    sessionId: data.session_id,
  };

  const nextMeta: EnableBankingMetadata = {
    aspspName: meta.aspspName || DEFAULT_ASPSP_NAME,
    aspspCountry: meta.aspspCountry || DEFAULT_ASPSP_COUNTRY,
    accountUid: primary.uid,
    iban: normalizeIban(primary.iban) || meta.iban,
    maskedIban: primary.maskedIban,
    trCashAccountUid: matchedTrCash?.uid,
    trCashMaskedIban: matchedTrCash?.maskedIban,
    accounts: normalizedAccounts,
  };

  await prisma.integrationConfig.update({
    where: { provider: ENABLE_BANKING_PROVIDER },
    data: {
      enabled: true,
      status: "CONNECTED",
      encryptedCredentials: encryptJson(nextCreds),
      metadataJson: JSON.stringify(nextMeta),
      consentExpiresAt: consentValidUntil,
      lastError: null,
    },
  });

  // Update ING checking IBAN if returned
  if (primary.iban) {
    const ingAccount = await prisma.account.findFirst({ where: { type: "ING" } });
    if (ingAccount) {
      await prisma.account.update({
        where: { id: ingAccount.id },
        data: { iban: primary.iban },
      });
    }
  }

  const syncResult = await syncEnableBankingIng(prisma, fetchImpl);

  return {
    sessionId: data.session_id,
    accountUid: primary.uid,
    maskedIban: primary.maskedIban ?? null,
    consentValidUntil,
    syncResult,
  };
}

export async function syncEnableBankingIng(
  prisma: PrismaClient,
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  importedCount?: number;
  reconciledApplePay?: number;
  reconciledInvoices?: number;
  balance?: number;
  expired?: boolean;
  message: string;
}> {
  const { row, creds, meta } = await getEnableBankingConfig(prisma);

  if (!creds?.applicationId || !creds?.privateKeyPem) {
    return {
      ok: false,
      message: "Enable Banking credentials not configured yet.",
    };
  }

  if (!creds.sessionId || !meta.accountUid) {
    return {
      ok: false,
      message: "ING account not linked yet. Click Save & Connect ING to authorize.",
    };
  }

  if (row?.consentExpiresAt && row.consentExpiresAt.getTime() < Date.now()) {
    await prisma.integrationConfig.update({
      where: { provider: ENABLE_BANKING_PROVIDER },
      data: {
        status: "EXPIRED",
        lastError: "90-day ING PSD2 consent expired. Click Reconnect ING to renew.",
      },
    });
    return {
      ok: false,
      expired: true,
      message: "90-day ING PSD2 consent expired. Please reconnect ING.",
    };
  }

  let jwt: string;
  try {
    jwt = signEnableBankingJwt(creds.applicationId, creds.privateKeyPem);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to sign Enable Banking JWT.";
    await prisma.integrationConfig.update({
      where: { provider: ENABLE_BANKING_PROVIDER },
      data: { status: "ERROR", lastError: msg },
    });
    return { ok: false, message: msg };
  }

  const balRes = await fetchImpl(
    `${ENABLE_BANKING_BASE_URL}/accounts/${encodeURIComponent(meta.accountUid)}/balances`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/json",
      },
    }
  );

  if (balRes.status === 401 || balRes.status === 403) {
    const msg = "ING Enable Banking session expired or revoked. Click Reconnect ING.";
    await prisma.integrationConfig.update({
      where: { provider: ENABLE_BANKING_PROVIDER },
      data: { status: "EXPIRED", lastError: msg },
    });
    return { ok: false, expired: true, message: msg };
  }

  const dateFrom = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const txRes = await fetchAllEnableBankingTransactions(
    meta.accountUid,
    jwt,
    dateFrom,
    fetchImpl
  );

  if (!txRes.ok) {
    const isExpired = txRes.status === 401 || txRes.status === 403;
    const msg = isExpired
      ? "ING Enable Banking session expired or revoked. Click Reconnect ING."
      : `Enable Banking sync error: ${txRes.error}`;
    await prisma.integrationConfig.update({
      where: { provider: ENABLE_BANKING_PROVIDER },
      data: {
        status: isExpired ? "EXPIRED" : "ERROR",
        lastError: msg,
      },
    });
    return { ok: false, expired: isExpired, message: msg };
  }

  let latestBalance: number | undefined;
  if (balRes.ok) {
    const balData = (await balRes.json()) as {
      balances?: Array<{
        balance_amount?: { amount?: string | number; currency?: string };
        balance_type?: string;
      }>;
    };
    const balances = balData.balances ?? [];
    const preferredOrder = ["CLBD", "ITBD", "XPCD", "CLAV", "ITAV"];
    let chosen = balances[0];
    for (const t of preferredOrder) {
      const hit = balances.find((b) => (b.balance_type || "").toUpperCase() === t);
      if (hit) {
        chosen = hit;
        break;
      }
    }
    const parsedBal = Number.parseFloat(String(chosen?.balance_amount?.amount ?? "NaN"));
    if (Number.isFinite(parsedBal)) {
      latestBalance = roundCents(parsedBal);
    }
  }

  const [ingAccount, rules] = await Promise.all([
    prisma.account.findFirst({ where: { type: "ING" } }),
    prisma.categorizationRule.findMany(),
  ]);

  if (!ingAccount) {
    return { ok: false, message: "ING account record missing in database." };
  }

  let importedCount = 0;
  let reconciledApplePay = 0;

  for (const rawTx of txRes.transactions) {
    const mapped = mapEnableBankingTransaction(rawTx, ingAccount.iban || "ING");
    if (!mapped || mapped.isPending) continue;

    // Deduplicate via externalId OR externalHash
    const existing = await prisma.transaction.findFirst({
      where: {
        OR: [
          ...(mapped.externalId ? [{ externalId: mapped.externalId }] : []),
          { externalHash: mapped.externalHash },
        ],
      },
      select: { id: true },
    });
    if (existing) continue;

    const cat = categorizeTransaction(
      mapped.counterparty,
      mapped.description,
      mapped.amount,
      rules
    );

    // Check if this official bank booking settles a pending Apple Pay tap (±4 days, exact amount)
    const applePayMatch = await reconcilePendingApplePayTransaction(prisma, {
      accountId: ingAccount.id,
      amount: mapped.amount,
      date: mapped.date,
      counterparty: mapped.counterparty,
      description: mapped.description,
      counterpartyIban: mapped.counterpartyIban,
      category: cat.category,
      type: cat.type,
      mutationCode: mapped.mutationCode,
      externalHash: mapped.externalHash,
      externalId: mapped.externalId,
      source: "enable_banking",
    });

    if (applePayMatch.reconciled) {
      reconciledApplePay++;
      continue;
    }

    await prisma.transaction.create({
      data: {
        accountId: ingAccount.id,
        externalId: mapped.externalId,
        externalHash: mapped.externalHash,
        date: mapped.date,
        counterparty: mapped.counterparty,
        description: mapped.description,
        counterpartyIban: mapped.counterpartyIban,
        amount: mapped.amount,
        type: cat.type,
        category: cat.category,
        mutationCode: mapped.mutationCode,
        source: "enable_banking",
        reconciliationStatus: "settled",
      },
    });
    importedCount++;
  }

  // Update ING account balance & daily WealthSnapshot
  const now = new Date();
  await prisma.account.update({
    where: { id: ingAccount.id },
    data: {
      ...(latestBalance !== undefined ? { balance: latestBalance } : {}),
      lastSyncedAt: now,
    },
  });

  if (latestBalance !== undefined) {
    const allAccounts = await prisma.account.findMany();
    const trCash =
      allAccounts.find((a) => a.type === "TRADE_REPUBLIC_CASH")?.balance ?? 0;
    const trInvest =
      allAccounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST")?.balance ?? 0;
    const latestSnap = await prisma.wealthSnapshot.findFirst({
      orderBy: { date: "desc" },
    });

    await prisma.wealthSnapshot.create({
      data: {
        date: now,
        ingBalance: latestBalance,
        trCashBalance: trCash,
        trInvestBalance: trInvest,
        totalNetWorth: roundCents(latestBalance + trCash + trInvest),
        source: "ENABLE_BANKING",
        positionsJson: latestSnap?.positionsJson ?? null,
      },
    });
  }

  const invoiceReconcile = await reconcileInvoicesWithTransactions(prisma);

  await prisma.integrationConfig.update({
    where: { provider: ENABLE_BANKING_PROVIDER },
    data: {
      enabled: true,
      status: "CONNECTED",
      lastSyncedAt: now,
      lastError: null,
    },
  });

  return {
    ok: true,
    importedCount,
    reconciledApplePay,
    reconciledInvoices: invoiceReconcile.matchedCount,
    balance: latestBalance,
    message: `Synced ING via Enable Banking: ${importedCount} new, ${reconciledApplePay} Apple Pay reconciled${
      invoiceReconcile.matchedCount
        ? `, ${invoiceReconcile.matchedCount} invoices auto-paid`
        : ""
    }.`,
  };
}

export async function disconnectEnableBanking(
  prisma: PrismaClient,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; message: string }> {
  const { creds, meta } = await getEnableBankingConfig(prisma);

  // Best-effort remote session revocation if credentials + sessionId exist
  if (creds?.applicationId && creds?.privateKeyPem && creds?.sessionId) {
    try {
      const jwt = signEnableBankingJwt(creds.applicationId, creds.privateKeyPem);
      await fetchImpl(
        `${ENABLE_BANKING_BASE_URL}/sessions/${encodeURIComponent(creds.sessionId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${jwt}` },
        }
      );
    } catch {
      // Ignore remote revocation errors; always clear local state
    }
  }

  const nextCreds: EnableBankingCredentials | null =
    creds?.applicationId && creds?.privateKeyPem
      ? {
          applicationId: creds.applicationId,
          privateKeyPem: creds.privateKeyPem,
        }
      : null;

  const nextMeta: EnableBankingMetadata = {
    aspspName: meta.aspspName || DEFAULT_ASPSP_NAME,
    aspspCountry: meta.aspspCountry || DEFAULT_ASPSP_COUNTRY,
  };

  await prisma.integrationConfig.upsert({
    where: { provider: ENABLE_BANKING_PROVIDER },
    update: {
      enabled: false,
      status: "DISCONNECTED",
      encryptedCredentials: nextCreds ? encryptJson(nextCreds) : null,
      metadataJson: JSON.stringify(nextMeta),
      consentExpiresAt: null,
      lastError: null,
    },
    create: {
      provider: ENABLE_BANKING_PROVIDER,
      enabled: false,
      status: "DISCONNECTED",
      encryptedCredentials: nextCreds ? encryptJson(nextCreds) : null,
      metadataJson: JSON.stringify(nextMeta),
    },
  });

  return {
    ok: true,
    message: "Disconnected ING Enable Banking session (API credentials preserved).",
  };
}
