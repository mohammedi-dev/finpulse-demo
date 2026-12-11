import crypto from "crypto";
import { describe, it, expect } from "vitest";
import {
  fetchAllEnableBankingTransactions,
  mapEnableBankingTransaction,
  maskIban,
  normalizePrivateKeyPem,
  selectPrimaryEnableBankingAccount,
  signEnableBankingJwt,
  validateRsaPrivateKey,
} from "@/lib/enable-banking";
import { parseYahooChartResponse } from "@/lib/market-prices";
import { parseApplePayAmount } from "@/lib/integrations/apple-pay";

const { privateKey: TEST_RSA_PRIVATE_PEM, publicKey: TEST_RSA_PUBLIC_PEM } =
  crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

const { privateKey: TEST_EC_PRIVATE_PEM } = crypto.generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

describe("Enable Banking RS256 JWT, PEM normalization & transaction mapping", () => {
  it("generates a cryptographically valid RS256 JWT with exact Enable Banking claims", () => {
    const appId = "app_test_ing_nl_12345";
    const fixedNow = 1796900000;
    const token = signEnableBankingJwt(appId, TEST_RSA_PRIVATE_PEM, 600, fixedNow);

    const parts = token.split(".");
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));

    expect(header).toEqual({
      typ: "JWT",
      alg: "RS256",
      kid: appId,
    });
    expect(payload).toEqual({
      iss: "enablebanking.com",
      aud: "api.enablebanking.com",
      iat: fixedNow,
      exp: fixedNow + 600,
    });

    const verified = crypto.verify(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
      TEST_RSA_PUBLIC_PEM,
      Buffer.from(parts[2], "base64url")
    );
    expect(verified).toBe(true);
  });

  it("normalizes escaped \\n, Windows CRLF, and quoted PEM strings cleanly", () => {
    const escapedSingleLine = `"${TEST_RSA_PRIVATE_PEM.replace(/\n/g, "\\n")}"`;
    const crlfPem = TEST_RSA_PRIVATE_PEM.replace(/\n/g, "\r\n");

    expect(() => validateRsaPrivateKey(escapedSingleLine)).not.toThrow();
    expect(() => validateRsaPrivateKey(crlfPem)).not.toThrow();

    const normalized = normalizePrivateKeyPem(escapedSingleLine);
    expect(normalized).toContain("-----BEGIN PRIVATE KEY-----\n");
    expect(normalized.endsWith("\n")).toBe(true);

    const jwt = signEnableBankingJwt("app_escaped", escapedSingleLine);
    expect(jwt.split(".")).toHaveLength(3);
  });

  it("rejects malformed PEM text and non-RSA (EC) keys", () => {
    expect(() => validateRsaPrivateKey("not-a-valid-key")).toThrow(/Invalid PEM format/i);
    expect(() => validateRsaPrivateKey(TEST_EC_PRIVATE_PEM)).toThrow(
      /Enable Banking requires an RSA private key/i
    );
  });

  it("maps Enable Banking debit/credit transactions & masks IBANs cleanly", () => {
    expect(maskIban("NL00DEMO0123456789")).toBe("NL00 DEMO •••• •••• 6789");

    const debit = mapEnableBankingTransaction(
      {
        entry_reference: "EB-REF-001",
        transaction_amount: { amount: "18.40", currency: "EUR" },
        credit_debit_indicator: "DBIT",
        status: "BOOK",
        booking_date: "2026-12-14",
        creditor: { name: "Supermarkt Centrum 120" },
        creditor_account: { iban: "NL12DEMO0009998887" },
        remittance_information: ["Betaalautomaat", "Pasvolgnr 004"],
      },
      "NL00DEMO0123456789"
    );

    expect(debit).not.toBeNull();
    expect(debit?.amount).toBe(-18.4);
    expect(debit?.type).toBe("EXPENSE");
    expect(debit?.counterparty).toBe("Supermarkt Centrum 120");
    expect(debit?.description).toBe("Betaalautomaat Pasvolgnr 004");
    expect(debit?.externalId).toBe("EB-REF-001");
    expect(debit?.isPending).toBe(false);

    const credit = mapEnableBankingTransaction(
      {
        transaction_id: "EB-TX-002",
        transaction_amount: { amount: "535.90", currency: "EUR" },
        credit_debit_indicator: "CRDT",
        status: "BOOK",
        booking_date: "2026-12-24",
        debtor: { name: "DUO Studiefinanciering" },
        remittance_information: ["Studiefinanciering 12/2026"],
      },
      "NL00DEMO0123456789"
    );

    expect(credit?.amount).toBe(535.9);
    expect(credit?.type).toBe("INCOME");
    expect(credit?.counterparty).toBe("DUO Studiefinanciering");
  });

  it("follows continuation_key pagination across multiple pages", async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (!url.includes("continuation_key=")) {
        return new Response(
          JSON.stringify({
            transactions: [{ entry_reference: "p1-tx1", transaction_amount: { amount: "5.00" } }],
            continuation_key: "page_2_cursor",
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          transactions: [{ entry_reference: "p2-tx2", transaction_amount: { amount: "9.50" } }],
        }),
        { status: 200 }
      );
    };

    const res = await fetchAllEnableBankingTransactions(
      "uid_ing_1",
      "fake.jwt.sig",
      "2026-09-01",
      mockFetch
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.transactions).toHaveLength(2);
      expect(res.transactions[0].entry_reference).toBe("p1-tx1");
      expect(res.transactions[1].entry_reference).toBe("p2-tx2");
    }
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("continuation_key=page_2_cursor");
    expect(calls[0]).toContain("strategy=default");
  });

  it("matches ING checking account on stable IBAN across 90-day rotated account_uids", () => {
    const chosen = selectPrimaryEnableBankingAccount(
      [
        { uid: "uid_savings_new", iban: "NL11DEMO0009999999", currency: "EUR", cashAccountType: "CACC" },
        { uid: "uid_checking_rotated", iban: "NL00 DEMO 0123 4567 89", currency: "EUR", cashAccountType: "CACC" },
      ],
      "NL00DEMO0123456789"
    );
    expect(chosen.uid).toBe("uid_checking_rotated");
  });

  it("parses Yahoo Finance EUR chart responses cleanly", () => {
    const q = parseYahooChartResponse(
      {
        chart: {
          result: [{ meta: { regularMarketPrice: 132.45, chartPreviousClose: 130.0, currency: "EUR" } }],
        },
      },
      "VWCE.DE",
      "IE00BK5BQT80"
    );
    expect(q?.priceEur).toBe(132.45);
    expect(q?.changePct).toBe(1.88);
    expect(q?.source).toBe("LIVE_YAHOO");
    expect(parseYahooChartResponse({}, "VWCE.DE")).toBeNull();
  });
});

describe("Apple Pay European amount parser", () => {
  it("normalizes European & US currency strings and numeric values to signed EUR", () => {
    expect(parseApplePayAmount("€14,95")).toBe(-14.95);
    expect(parseApplePayAmount("€ 3.50")).toBe(-3.5);
    expect(parseApplePayAmount("-9,99")).toBe(-9.99);
    expect(parseApplePayAmount("12.50 EUR")).toBe(-12.5);
    expect(parseApplePayAmount("1.250,75")).toBe(-1250.75);
    expect(parseApplePayAmount(4.25)).toBe(-4.25);
    expect(parseApplePayAmount("€14,95", true)).toBe(14.95);
    expect(() => parseApplePayAmount("not-a-number")).toThrow(/Invalid Apple Pay amount/i);
  });
});
