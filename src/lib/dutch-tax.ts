import { roundCents } from "./finance";

export interface ZorgtoeslagGuardInput {
  salariedMonthlyIncome: number; // e.g., Part-Time Job €500/mo
  extraVariableMonthlyIncome: number; // e.g., Freelance Side Income €0–€500/mo
  includeVakantiegeld: boolean; // 8% holiday pay on salaried income
  currentMonthlyZorgtoeslag?: number; // default €130/mo
  duoMonthlyGrant?: number; // tax-free, shown for clarity
}

export interface ZorgtoeslagGuardResult {
  annualSalaried: number;
  annualVakantiegeld: number;
  annualVariableSide: number;
  taxableToetsingsinkomen: number;
  taxFreeDuoAnnual: number;
  fullZorgtoeslagThreshold: number;
  cutoffZorgtoeslagThreshold: number;
  studentTaxFreeZone: number;
  headroomBeforeTax: number;
  headroomBeforePhaseOut: number;
  estimatedMonthlyZorgtoeslag: number;
  estimatedAnnualClawback: number;
  status: "SAFE_FULL_ALLOWANCE" | "TAX_ZONE_FULL_ALLOWANCE" | "PHASE_OUT_RISK" | "INELIGIBLE";
  headline: string;
  guidance: string;
}

/**
 * Dutch 2026/2027 Student Tax & Zorgtoeslag Threshold Guard (single-person household).
 * - DUO studiefinanciering is tax-free and does NOT count toward Belastingdienst toetsingsinkomen.
 * - Effective income tax is ~€0 up to ~€12,000/yr due to algemene heffingskorting + arbeidskorting.
 * - Full Zorgtoeslag applies up to ~€27,900 toetsingsinkomen; phases out linearly until ~€39,719.
 */
export function calculateZorgtoeslagGuard(
  input: ZorgtoeslagGuardInput
): ZorgtoeslagGuardResult {
  const fullThreshold = 27900;
  const cutoffThreshold = 39719;
  const maxMonthlyAllowance = 131;
  const studentTaxFreeZone = 12000;

  const annualSalaried = roundCents(Math.max(0, input.salariedMonthlyIncome) * 12);
  const annualVakantiegeld = input.includeVakantiegeld
    ? roundCents(annualSalaried * 0.08)
    : 0;
  const annualVariableSide = roundCents(
    Math.max(0, input.extraVariableMonthlyIncome) * 12
  );

  const taxableToetsingsinkomen = roundCents(
    annualSalaried + annualVakantiegeld + annualVariableSide
  );
  const taxFreeDuoAnnual = roundCents(Math.max(0, input.duoMonthlyGrant ?? 535.9) * 12);

  const headroomBeforeTax = roundCents(Math.max(0, studentTaxFreeZone - taxableToetsingsinkomen));
  const headroomBeforePhaseOut = roundCents(
    Math.max(0, fullThreshold - taxableToetsingsinkomen)
  );

  let estimatedMonthlyZorgtoeslag = maxMonthlyAllowance;
  if (taxableToetsingsinkomen >= cutoffThreshold) {
    estimatedMonthlyZorgtoeslag = 0;
  } else if (taxableToetsingsinkomen > fullThreshold) {
    const ratio =
      (taxableToetsingsinkomen - fullThreshold) / (cutoffThreshold - fullThreshold);
    estimatedMonthlyZorgtoeslag = roundCents(Math.max(0, maxMonthlyAllowance * (1 - ratio)));
  }

  const receivedMonthly = input.currentMonthlyZorgtoeslag ?? 130;
  const monthlyShortfall = Math.max(0, receivedMonthly - estimatedMonthlyZorgtoeslag);
  const estimatedAnnualClawback = roundCents(monthlyShortfall * 12);

  let status: ZorgtoeslagGuardResult["status"] = "SAFE_FULL_ALLOWANCE";
  let headline = "Safe zone — 100% Zorgtoeslag & €0 effective tax";
  let guidance = `You can earn €${headroomBeforeTax.toLocaleString("en-IE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })} more/yr before paying net income tax, and €${headroomBeforePhaseOut.toLocaleString(
    "en-IE",
    { minimumFractionDigits: 0, maximumFractionDigits: 0 }
  )} before Zorgtoeslag tapers.`;

  if (taxableToetsingsinkomen >= cutoffThreshold) {
    status = "INELIGIBLE";
    headline = "Above Zorgtoeslag cutoff — Belastingdienst repayment risk";
    guidance = `Income exceeds €${cutoffThreshold.toLocaleString("en-IE")}. Stop Zorgtoeslag via Mijn Toeslagen to avoid repaying ~€${estimatedAnnualClawback.toFixed(0)}/yr.`;
  } else if (taxableToetsingsinkomen > fullThreshold) {
    status = "PHASE_OUT_RISK";
    headline = "Zorgtoeslag phase-out zone — adjust Mijn Toeslagen";
    guidance = `Estimated allowance drops to €${estimatedMonthlyZorgtoeslag.toFixed(
      2
    )}/mo. Update your estimated income to avoid ~€${estimatedAnnualClawback.toFixed(0)} clawback.`;
  } else if (taxableToetsingsinkomen > studentTaxFreeZone) {
    status = "TAX_ZONE_FULL_ALLOWANCE";
    headline = "Full Zorgtoeslag safe · Entering student tax bracket";
    guidance = `Your full Zorgtoeslag stays protected (€${headroomBeforePhaseOut.toLocaleString(
      "en-IE",
      { maximumFractionDigits: 0 }
    )} headroom), but remember to keep ~15–20% of extra side earnings aside for IB/loonheffing.`;
  }

  return {
    annualSalaried,
    annualVakantiegeld,
    annualVariableSide,
    taxableToetsingsinkomen,
    taxFreeDuoAnnual,
    fullZorgtoeslagThreshold: fullThreshold,
    cutoffZorgtoeslagThreshold: cutoffThreshold,
    studentTaxFreeZone,
    headroomBeforeTax,
    headroomBeforePhaseOut,
    estimatedMonthlyZorgtoeslag,
    estimatedAnnualClawback,
    status,
    headline,
    guidance,
  };
}
