import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { parseIngCsv, parseDutchEuroAmount } from "@/lib/parsers/ing-csv";
import { parseTradeRepublicCsv } from "@/lib/parsers/tr-csv";
import {
  parseDutchInvoiceEmail,
  SAMPLE_INVOICE_EMAILS,
} from "@/lib/parsers/gmail-invoice";
import { parsePdfInvoiceBuffer } from "@/lib/parsers/pdf-invoice";
import {
  parseExcelStatement,
  parsePastedStatement,
} from "@/lib/parsers/universal-statement";

describe("Dutch ING CSV & SHA-256 Deduplication Parser", () => {
  it("parses Dutch comma decimal formats cleanly", () => {
    expect(parseDutchEuroAmount("124,00")).toBe(124);
    expect(parseDutchEuroAmount("1.234,56")).toBe(1234.56);
    expect(parseDutchEuroAmount("€ 269,36")).toBe(269.36);
  });

  it("parses samples/ing_sample.csv deterministically with identical SHA-256 hashes", () => {
    const csvPath = path.join(process.cwd(), "samples", "ing_sample.csv");
    const csv = fs.readFileSync(csvPath, "utf8");

    const rules = [
      { pattern: "FREELANCE TECH", category: "Side Income", type: "INCOME" },
      { pattern: "SUPERMARKT CENTRUM", category: "Groceries", type: "EXPENSE" },
      { pattern: "INFOMEDICS", category: "Healthcare", type: "EXPENSE" },
    ];

    const firstPass = parseIngCsv(csv, rules);
    const secondPass = parseIngCsv(csv, rules);

    expect(firstPass.errors).toHaveLength(0);
    expect(firstPass.transactions).toHaveLength(5);

    // Deterministic SHA-256 hashes across re-imports
    expect(firstPass.transactions.map((t) => t.externalHash)).toEqual(
      secondPass.transactions.map((t) => t.externalHash)
    );

    // Check Af (negative) vs Bij (positive) and rule categorization
    const market = firstPass.transactions.find((t) =>
      t.counterparty.includes("Supermarkt Centrum")
    );
    expect(market?.amount).toBe(-24.85);
    expect(market?.category).toBe("Groceries");

    const side = firstPass.transactions.find((t) =>
      t.counterparty.includes("Freelance Tech")
    );
    expect(side?.amount).toBe(145.5);
    expect(side?.type).toBe("INCOME");
    expect(side?.category).toBe("Side Income");
  });

  it("parses Trade Republic CSV export and tracks latest cash balance", () => {
    const trCsv = [
      "Date,Type,Description,Amount,Balance",
      "2026-12-01,Interest,Monthly Cash Interest,2.24,997.00",
      "2026-12-05,Savings Plan,Vanguard FTSE All-World ETF,-50.00,947.00",
    ].join("\n");

    const res = parseTradeRepublicCsv(trCsv);
    expect(res.errors).toHaveLength(0);
    expect(res.transactions).toHaveLength(2);
    expect(res.latestCashBalance).toBe(947);
    expect(res.transactions[0].category).toBe("Interest");
    expect(res.transactions[1].type).toBe("INVESTMENT");
  });
});

describe("Gmail Dutch Invoice Regex Parser (Infomedics & FBTO)", () => {
  it("extracts Infomedics 1st reminder dental invoice metadata", () => {
    const sample = SAMPLE_INVOICE_EMAILS[0];
    const parsed = parseDutchInvoiceEmail({
      from: sample.from,
      subject: sample.subject,
      body: sample.body,
    });

    expect(parsed.vendor).toBe("Infomedics");
    expect(parsed.amount).toBe(89.5);
    expect(parsed.dueDate).toBe("2026-12-28");
    expect(parsed.issueDate).toBe("2026-11-20");
    expect(parsed.paymentReference).toBe("66698765432109");
    expect(parsed.invoiceNumber).toBe("IM-2026-99214");
    expect(parsed.reminderLevel).toBe("FIRST");
    expect(parsed.isDental).toBe(true);
    expect(parsed.confidence).toBeGreaterThanOrEqual(0.95);
  });

  it("extracts FBTO eigen risico 2027 invoice metadata", () => {
    const sample = SAMPLE_INVOICE_EMAILS[1];
    const parsed = parseDutchInvoiceEmail({
      from: sample.from,
      subject: sample.subject,
      body: sample.body,
    });

    expect(parsed.vendor).toBe("FBTO Zorgkosten");
    expect(parsed.amount).toBe(142.8);
    expect(parsed.dueDate).toBe("2027-01-30");
    expect(parsed.paymentReference).toBe("9900001122334455");
    expect(parsed.reminderLevel).toBe("NONE");
    expect(parsed.isDeductible).toBe(true);
    expect(parsed.deductibleYear).toBe(2027);
    expect(parsed.isDental).toBe(false);
  });

  it("detects 2nd reminder and collection notices accurately", () => {
    const second = parseDutchInvoiceEmail({
      from: "noreply@infomedics.nl",
      subject: "2e herinnering openstaande nota",
      body: "Te betalen: € 124,00. Vervaldatum: 16-12-2026. Betalingskenmerk: 66612345678071",
    });
    expect(second.reminderLevel).toBe("SECOND");

    const collection = parseDutchInvoiceEmail({
      from: "incasso@agency.nl",
      subject: "Laatste sommatie voor incasso",
      body: "Voorkom overdracht naar het incassobureau. Bedrag: € 200,00.",
    });
    expect(collection.reminderLevel).toBe("COLLECTION");
  });

  it("normalizes real FBTO and Infomedics HTML email formats cleanly", () => {
    const fbtoHtml = parseDutchInvoiceEmail({
      from: "FBTO Zorgverzekeringen <info@fbto.nl>",
      subject: "Bekijk uw declaratieoverzicht, er staat een rekening voor u klaar (100000123)",
      body: `<html><head><style>.x{color:red}</style></head><body><p>Beste meneer De Vries,<br/>Wij hebben declaraties voor u verwerkt. Wij schrijven rond 29 december 2026 &euro; 269,36 af van uw rekening</p></body></html>`,
    });
    expect(fbtoHtml.vendor).toBe("FBTO Zorgkosten");
    expect(fbtoHtml.amount).toBe(269.36);
    expect(fbtoHtml.dueDate).toBe("2026-12-29");
    expect(fbtoHtml.isDeductible).toBe(true);

    const infomedicsHtml = parseDutchInvoiceEmail({
      from: "Infomedics <rekening@infomedics.nl>",
      subject: "Rekening van Infomedics namens Tandartspraktijk Centrum",
      body: `<div><p>Betalingskenmerk:<br/>99000012345678</p><p>Datum rekening:<br/>3 augustus 2026</p><p>Bedrag:<br/>&euro; 46,31</p><p>Namens Tandartspraktijk Centrum sturen we u deze rekening.</p></div>`,
    });
    expect(infomedicsHtml.vendor).toBe("Infomedics");
    expect(infomedicsHtml.amount).toBe(46.31);
    expect(infomedicsHtml.paymentReference).toBe("99000012345678");
    expect(infomedicsHtml.issueDate).toBe("2026-08-03");
    expect(infomedicsHtml.isDental).toBe(true);
  });

  it("extracts Dutch Infomedics metadata directly from samples/infomedics_sample.pdf", async () => {
    const pdfBytes = new Uint8Array(
      fs.readFileSync(path.join(process.cwd(), "samples", "infomedics_sample.pdf"))
    );
    const { parsed, pageCount } = await parsePdfInvoiceBuffer(
      pdfBytes,
      "infomedics_sample.pdf"
    );

    expect(pageCount).toBe(1);
    expect(parsed.vendor).toBe("Infomedics");
    expect(parsed.amount).toBe(74.25);
    expect(parsed.dueDate).toBe("2026-12-29");
    expect(parsed.paymentReference).toBe("66671122334455");
    expect(parsed.reminderLevel).toBe("FIRST");
    expect(parsed.isDental).toBe(true);
  });
});

describe("Universal Bank Statement Parser (Excel & Clipboard Paste)", () => {
  it("parses samples/ing_sample.xlsx deterministically with Dutch decimals and auto-rules", () => {
    const xlsxBuf = new Uint8Array(
      fs.readFileSync(path.join(process.cwd(), "samples", "ing_sample.xlsx"))
    );
    const rules = [
      { pattern: "FREELANCE TECH", category: "Side Income", type: "INCOME" },
      { pattern: "LIDL", category: "Groceries", type: "EXPENSE" },
    ];
    const pass1 = parseExcelStatement(xlsxBuf, rules);
    const pass2 = parseExcelStatement(xlsxBuf, rules);

    expect(pass1.format).toBe("EXCEL");
    expect(pass1.transactions).toHaveLength(3);
    expect(pass1.transactions.map((t) => t.externalHash)).toEqual(
      pass2.transactions.map((t) => t.externalHash)
    );
    const lidl = pass1.transactions.find((t) => t.counterparty.includes("Lidl"));
    expect(lidl?.amount).toBe(-19.45);
    expect(lidl?.category).toBe("Groceries");
    const side = pass1.transactions.find((t) => t.counterparty.includes("Freelance Tech"));
    expect(side?.amount).toBe(95);
    expect(side?.category).toBe("Side Income");
  });

  it("parses tab-separated pasted rows with Dutch comma amounts", () => {
    const pasted = [
      "2026-12-14\tSupermarkt Centrum\t-19,45\tBoodschappen",
      "15-12-2026\tFreelance Tech Tutoring\t+120,00\tBijbaan",
    ].join("\n");

    const res = parsePastedStatement(pasted, [
      { pattern: "FREELANCE TECH", category: "Side Income", type: "INCOME" },
    ]);
    expect(res.format).toBe("PASTE");
    expect(res.transactions).toHaveLength(2);
    expect(res.transactions[0].amount).toBe(-19.45);
    expect(res.transactions[1].amount).toBe(120);
    expect(res.transactions[1].category).toBe("Side Income");
  });
});
