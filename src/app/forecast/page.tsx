"use client";

import React, { useEffect, useState, useMemo, useCallback } from "react";
import { motion } from "framer-motion";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import {
  Plane,
  ShieldCheck,
  CalendarCheck,
  Sliders,
  Sparkles,
  Car,
  Sun,
  ShieldAlert,
  CheckCircle2,
} from "lucide-react";
import {
  Card,
  CardHeader,
  Badge,
  Input,
  Select,
  PageHeader,
  ToggleSwitch,
  Skeleton,
} from "@/components/ui";
import {
  NumberTicker,
  BentoStagger,
  BentoItem,
  GlassChartTooltip,
  SpringProgressBar,
} from "@/components/motion";
import { PrivacyBlur, usePrivacy } from "@/components/PrivacyContext";
import {
  build12MonthForecast,
  type RecurringItemLike,
} from "@/lib/finance";
import { calculateZorgtoeslagGuard } from "@/lib/dutch-tax";
import { formatEuro, formatSignedEuro, cn } from "@/lib/format";

interface ForecastBootstrap {
  kpis: {
    trueAvailableCash: number;
  };
  recurringItems: RecurringItemLike[];
  invoices: Array<{
    status: string;
    installments: Array<{ amount: number; dueDate: string; status: string }>;
  }>;
  healthcareYears: Array<{
    year: number;
    monthlyReserveTarget: number;
  }>;
}

const MONTH_OPTIONS = [
  { value: 1, label: "January 2027" },
  { value: 2, label: "February 2027" },
  { value: 3, label: "March 2027" },
  { value: 4, label: "April 2027" },
  { value: 5, label: "May 2027" },
  { value: 6, label: "June 2027" },
  { value: 7, label: "July 2027 (Default)" },
  { value: 8, label: "August 2027" },
  { value: 9, label: "September 2027" },
  { value: 10, label: "October 2027" },
  { value: 11, label: "November 2027" },
  { value: 12, label: "December 2027" },
];

type PresetKey = "conservative" | "realistic" | "hustle" | "car_trip";

const PRESETS: Array<{
  key: PresetKey;
  label: string;
  desc: string;
  variable: number;
  discretionary: number;
  vakantiegeld: boolean;
  carEvent: boolean;
}> = [
  {
    key: "conservative",
    label: "Conservative",
    desc: "€0 side · €150 spend",
    variable: 0,
    discretionary: 150,
    vakantiegeld: false,
    carEvent: false,
  },
  {
    key: "realistic",
    label: "Realistic",
    desc: "€150 side · €120 spend",
    variable: 150,
    discretionary: 120,
    vakantiegeld: true,
    carEvent: false,
  },
  {
    key: "hustle",
    label: "Hustle Mode",
    desc: "€300 side · €100 spend",
    variable: 300,
    discretionary: 100,
    vakantiegeld: true,
    carEvent: false,
  },
  {
    key: "car_trip",
    label: "First Car + Trip",
    desc: "Trip + €1,500 Car (Nov)",
    variable: 250,
    discretionary: 110,
    vakantiegeld: true,
    carEvent: true,
  },
];

export default function ForecastPage() {
  const { privacyMode } = usePrivacy();
  const [data, setData] = useState<ForecastBootstrap | null>(null);
  const [loading, setLoading] = useState(true);

  // Interactive Scenario Sliders & Toggles
  const [activePreset, setActivePreset] = useState<PresetKey | null>("realistic");
  const [extraVariableIncome, setExtraVariableIncome] = useState(150);
  const [discretionarySpending, setDiscretionarySpending] = useState(120);
  const [excludeSummerTuition, setExcludeSummerTuition] = useState(true);
  const [includeVakantiegeld, setIncludeVakantiegeld] = useState(true);
  const [targetTripBudget, setTargetTripBudget] = useState(2500);
  const [targetTripMonth, setTargetTripMonth] = useState(7);
  const [enableSecondEvent, setEnableSecondEvent] = useState(false);
  const [secondEventAmount, setSecondEventAmount] = useState(1500);
  const [secondEventMonth, setSecondEventMonth] = useState(11);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function applyPreset(p: (typeof PRESETS)[number]) {
    setActivePreset(p.key);
    setExtraVariableIncome(p.variable);
    setDiscretionarySpending(p.discretionary);
    setIncludeVakantiegeld(p.vakantiegeld);
    setEnableSecondEvent(p.carEvent);
  }

  const forecast = useMemo(() => {
    if (!data) return null;
    const hc2027 = data.healthcareYears.find((y) => y.year === 2027);
    const pendingInstallments = data.invoices.flatMap((inv) =>
      inv.status === "PAYMENT_PLAN" ? inv.installments : []
    );

    return build12MonthForecast({
      startingNetCash: data.kpis.trueAvailableCash,
      recurringItems: data.recurringItems,
      pendingInstallments,
      deductibleSinkingFund: hc2027?.monthlyReserveTarget ?? 33.33,
      extraVariableIncome,
      discretionarySpending,
      excludeSummerTuition,
      includeVakantiegeld,
      targetTripBudget,
      targetTripMonth,
      secondExpenseEvent: {
        enabled: enableSecondEvent,
        label: "First Car Fund",
        amount: secondEventAmount,
        month: secondEventMonth,
      },
      year: 2027,
    });
  }, [
    data,
    extraVariableIncome,
    discretionarySpending,
    excludeSummerTuition,
    includeVakantiegeld,
    targetTripBudget,
    targetTripMonth,
    enableSecondEvent,
    secondEventAmount,
    secondEventMonth,
  ]);

  const taxGuard = useMemo(() => {
    if (!data) return null;
    const salariedMonthly = data.recurringItems
      .filter(
        (i) =>
          i.active &&
          i.kind === "INCOME" &&
          !i.isVariable &&
          ((i.category?.toLowerCase().includes("salary") ?? false) ||
            (i.name?.toLowerCase().includes("albert heijn") ?? false))
      )
      .reduce((s, i) => s + i.amount, 0);
    const duoMonthly = data.recurringItems
      .filter(
        (i) =>
          i.active &&
          i.kind === "INCOME" &&
          (i.name?.toLowerCase().includes("duo") ?? false)
      )
      .reduce((s, i) => s + i.amount, 0);
    const zorgMonthly = data.recurringItems
      .filter(
        (i) =>
          i.active &&
          i.kind === "INCOME" &&
          (i.name?.toLowerCase().includes("zorgtoeslag") ?? false)
      )
      .reduce((s, i) => s + i.amount, 0);

    return calculateZorgtoeslagGuard({
      salariedMonthlyIncome: salariedMonthly,
      extraVariableMonthlyIncome: extraVariableIncome,
      includeVakantiegeld,
      currentMonthlyZorgtoeslag: zorgMonthly || 130,
      duoMonthlyGrant: duoMonthly || 535.9,
    });
  }, [data, extraVariableIncome, includeVakantiegeld]);

  if (loading || !forecast || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="2027 Forecast & Goal Simulator"
        subtitle="2027 cash scenarios & goal milestones"
      />

      {/* Tactile Glass Scenario Presets with layoutId active ring */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {PRESETS.map((p) => {
          const isSelected = activePreset === p.key;
          return (
            <button
              key={p.key}
              type="button"
              data-testid={`preset-${p.key}`}
              onClick={() => applyPreset(p)}
              className={cn(
                "relative cursor-pointer overflow-hidden rounded-2xl border p-4 text-left transition-colors",
                isSelected
                  ? "border-white/[0.16] bg-white/[0.05]"
                  : "border-white/[0.06] bg-white/[0.015] hover:border-white/[0.12] hover:bg-white/[0.03]"
              )}
            >
              {isSelected && (
                <motion.span
                  layoutId="forecast-preset-ring"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-emerald-400/40"
                />
              )}
              <div className="relative z-10 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">{p.label}</span>
                {p.key === "car_trip" ? (
                  <Car className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <Sparkles
                    className={cn(
                      "h-3.5 w-3.5",
                      isSelected ? "text-emerald-400" : "text-zinc-500"
                    )}
                  />
                )}
              </div>
              <div className="tabular-nums relative z-10 mt-1 text-[11px] text-zinc-400">
                {p.desc}
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Scenario Controls */}
      <Card className="mb-6">
        <CardHeader
          title="Scenario Controls"
          subtitle="Drag sliders to inspect live 12-month cash trajectory and exact target arrival month"
          action={
            <Badge variant="emerald">
              <Sliders className="h-3 w-3" />
              Start Net Cash:{" "}
              <PrivacyBlur className="font-money">
                {formatEuro(data.kpis.trueAvailableCash)}
              </PrivacyBlur>
            </Badge>
          }
        />
        <div className="grid grid-cols-1 gap-6 p-5 md:grid-cols-2">
          {/* Slider 1: Variable Side Income */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="slider-variable-income" className="font-medium text-zinc-200">
                Extra Monthly Variable Income (Side Projects)
              </label>
              <span
                data-testid="slider-variable-value"
                className="font-money shrink-0 whitespace-nowrap rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-300"
              >
                +{formatEuro(extraVariableIncome)}/mo
              </span>
            </div>
            <input
              id="slider-variable-income"
              data-testid="slider-variable-income"
              type="range"
              min={0}
              max={500}
              step={25}
              value={extraVariableIncome}
              onChange={(e) => {
                setActivePreset(null);
                setExtraVariableIncome(Number(e.target.value));
              }}
              className="finpulse-slider w-full cursor-pointer"
              style={{
                background: `linear-gradient(to right, rgba(248,250,252,0.65) ${
                  (extraVariableIncome / 500) * 100
                }%, rgba(255,255,255,0.08) 0%)`,
              }}
            />
            <div className="font-money flex justify-between text-[11px] text-zinc-400">
              <span>€0</span>
              <span>€250</span>
              <span>€500</span>
            </div>
          </div>

          {/* Slider 2: Discretionary spending */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="slider-discretionary" className="font-medium text-zinc-200">
                Monthly Discretionary Spending (Groceries / Going Out)
              </label>
              <span
                data-testid="slider-discretionary-value"
                className="font-money shrink-0 whitespace-nowrap rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-300"
              >
                -{formatEuro(discretionarySpending)}/mo
              </span>
            </div>
            <input
              id="slider-discretionary"
              data-testid="slider-discretionary"
              type="range"
              min={0}
              max={400}
              step={20}
              value={discretionarySpending}
              onChange={(e) => {
                setActivePreset(null);
                setDiscretionarySpending(Number(e.target.value));
              }}
              className="finpulse-slider w-full cursor-pointer"
              style={{
                background: `linear-gradient(to right, rgba(248,250,252,0.65) ${
                  (discretionarySpending / 400) * 100
                }%, rgba(255,255,255,0.08) 0%)`,
              }}
            />
            <div className="font-money flex justify-between text-[11px] text-zinc-400">
              <span>€0</span>
              <span>€200</span>
              <span>€400</span>
            </div>
          </div>

          {/* Target Trip Budget & Month */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Summer Travel Fund Budget (€)
              </label>
              <Input
                type="number"
                min={500}
                max={10000}
                step={100}
                value={targetTripBudget}
                onChange={(e) => setTargetTripBudget(Math.max(0, Number(e.target.value)))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Target Trip Month</label>
              <Select
                value={targetTripMonth}
                onChange={(e) => setTargetTripMonth(Number(e.target.value))}
              >
                {MONTH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Custom Spring Toggles: Summer Tuition + Dutch 8% Vakantiegeld + Second Event */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <ToggleSwitch
              checked={excludeSummerTuition}
              onChange={setExcludeSummerTuition}
              label="Exclude Jul/Aug Tuition"
              description="10-term Dutch HBO schedule"
            />

            <ToggleSwitch
              checked={includeVakantiegeld}
              onChange={(next) => {
                setActivePreset(null);
                setIncludeVakantiegeld(next);
              }}
              testId="toggle-vakantiegeld"
              label={
                <span className="inline-flex items-center gap-1.5">
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  8% Vakantiegeld (May)
                </span>
              }
              description={
                <PrivacyBlur className="font-money text-emerald-400">
                  +{formatEuro(forecast.vakantiegeldAmount || 480)} holiday pay
                </PrivacyBlur>
              }
            />
          </div>

          {/* Optional Second Major Expense Event (First Car) */}
          <div className="space-y-3 rounded-xl border border-white/[0.06] bg-[#080A0F] p-3.5 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <ToggleSwitch
                  checked={enableSecondEvent}
                  onChange={setEnableSecondEvent}
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <Car className="h-3.5 w-3.5 text-sky-400" />
                      Include Second Major Goal (First Car Reserve)
                    </span>
                  }
                  description="Model a second lump-sum purchase alongside your trip"
                />
              </div>
              {enableSecondEvent && (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    min={200}
                    step={100}
                    value={secondEventAmount}
                    onChange={(e) => setSecondEventAmount(Number(e.target.value) || 0)}
                    className="font-money w-28 py-1.5 text-xs"
                    aria-label="Second event budget"
                  />
                  <Select
                    value={secondEventMonth}
                    onChange={(e) => setSecondEventMonth(Number(e.target.value))}
                    className="w-40 py-1.5 text-xs"
                    aria-label="Second event month"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label.replace(" (Default)", "")}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Dutch Zorgtoeslag & Student Tax Threshold Guard */}
      {taxGuard && (
        <Card className="mb-6">
          <CardHeader
            title="Dutch Zorgtoeslag & Student Tax Threshold Guard (2027)"
            subtitle="Live Belastingdienst toetsingsinkomen monitor — DUO studiefinanciering is tax-free and excluded"
            action={
              <Badge
                variant={
                  taxGuard.status === "SAFE_FULL_ALLOWANCE"
                    ? "emerald"
                    : taxGuard.status === "TAX_ZONE_FULL_ALLOWANCE"
                    ? "sky"
                    : "rose"
                }
              >
                {taxGuard.status === "SAFE_FULL_ALLOWANCE" ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <ShieldAlert className="h-3 w-3" />
                )}
                {taxGuard.status === "SAFE_FULL_ALLOWANCE"
                  ? "Full Allowance Safe"
                  : taxGuard.status === "TAX_ZONE_FULL_ALLOWANCE"
                  ? "Zorgtoeslag Safe · Tax Zone"
                  : "Clawback Risk"}
              </Badge>
            }
          />
          <div data-testid="zorgtoeslag-guard-card" className="space-y-4 p-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                <div className="text-[11px] text-zinc-400">Taxable Toetsingsinkomen</div>
                <PrivacyBlur
                  data-testid="tax-toetsingsinkomen"
                  className="font-money mt-1 text-base font-bold text-zinc-100"
                >
                  {formatEuro(taxGuard.taxableToetsingsinkomen)}
                </PrivacyBlur>
                <div className="font-money mt-0.5 text-[10px] text-zinc-400">
                  + {formatEuro(taxGuard.taxFreeDuoAnnual)} tax-free DUO
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                <div className="text-[11px] text-zinc-400">Tax-Free Student Headroom</div>
                <PrivacyBlur className="font-money mt-1 text-base font-bold text-emerald-400">
                  {formatEuro(taxGuard.headroomBeforeTax)}
                </PrivacyBlur>
                <div className="font-money mt-0.5 text-[10px] text-zinc-400">
                  ~€12,000 heffingskorting zone
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                <div className="text-[11px] text-zinc-400">Zorgtoeslag Phase-Out Margin</div>
                <PrivacyBlur className="font-money mt-1 text-base font-bold text-sky-400">
                  {formatEuro(taxGuard.headroomBeforePhaseOut)}
                </PrivacyBlur>
                <div className="font-money mt-0.5 text-[10px] text-zinc-400">
                  Full up to €27,900/yr
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                <div className="text-[11px] text-zinc-400">Est. Belastingdienst Clawback</div>
                <PrivacyBlur
                  className={`font-money mt-1 text-base font-bold ${
                    taxGuard.estimatedAnnualClawback > 0
                      ? "text-rose-400"
                      : "text-emerald-400"
                  }`}
                >
                  {formatEuro(taxGuard.estimatedAnnualClawback)}
                </PrivacyBlur>
                <div className="font-money mt-0.5 text-[10px] text-zinc-400">
                  Est. {formatEuro(taxGuard.estimatedMonthlyZorgtoeslag)}/mo eligible
                </div>
              </div>
            </div>

            {/* Visual Threshold Progress Bars */}
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.06] bg-[#080A0F] p-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-300">
                    Tax-Free Student Zone (~€12,000)
                  </span>
                  <PrivacyBlur className="font-money text-emerald-400">
                    {Math.min(
                      100,
                      Math.round((taxGuard.taxableToetsingsinkomen / 12000) * 100)
                    )}
                    % used
                  </PrivacyBlur>
                </div>
                <SpringProgressBar
                  percent={(taxGuard.taxableToetsingsinkomen / 12000) * 100}
                  colorClass={
                    taxGuard.taxableToetsingsinkomen > 12000
                      ? "from-amber-500 to-amber-400"
                      : "from-emerald-500 to-teal-400"
                  }
                  heightClass="h-2"
                  shimmer={false}
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-300">
                    Full Zorgtoeslag Ceiling (€27,900)
                  </span>
                  <PrivacyBlur className="font-money text-sky-400">
                    {Math.min(
                      100,
                      Math.round((taxGuard.taxableToetsingsinkomen / 27900) * 100)
                    )}
                    % used
                  </PrivacyBlur>
                </div>
                <SpringProgressBar
                  percent={(taxGuard.taxableToetsingsinkomen / 27900) * 100}
                  colorClass={
                    taxGuard.taxableToetsingsinkomen > 27900
                      ? "from-rose-500 to-rose-400"
                      : "from-sky-500 to-emerald-400"
                  }
                  heightClass="h-2"
                  shimmer={false}
                />
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/60 px-4 py-3 text-zinc-300">
              <span className="font-semibold text-zinc-100">{taxGuard.headline}: </span>
              {taxGuard.guidance}
            </div>
          </div>
        </Card>
      )}

      {/* 3 Live Outcome Summary Cards */}
      <BentoStagger className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <BentoItem>
          <Card interactive className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400">Target Reached Month</span>
              <CalendarCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <div
              data-testid="forecast-target-month"
              className="font-money mt-2 text-2xl font-bold text-zinc-50"
            >
              {forecast.targetReachedMonth || "Not reached in 2027"}
            </div>
            <div className="mt-1 text-xs">
              {forecast.canAffordByTripMonth ? (
                <span className="text-emerald-400">
                  On track for{" "}
                  {MONTH_OPTIONS[targetTripMonth - 1]?.label.replace(" (Default)", "")}
                </span>
              ) : (
                <span className="text-amber-400">
                  Increase side income or trim spending to hit target on time
                </span>
              )}
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400">Post-Trip Cash Buffer</span>
              <Plane className="h-4 w-4 text-sky-400" />
            </div>
            <NumberTicker
              value={forecast.postTripBuffer}
              data-testid="forecast-post-trip-buffer"
              className={`mt-2 text-2xl font-bold ${
                forecast.postTripBuffer >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            />
            <div className="mt-1 text-xs text-zinc-400">
              Remaining liquid cash after{" "}
              <PrivacyBlur className="font-money">{formatEuro(targetTripBudget)}</PrivacyBlur>{" "}
              trip
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400">Dec 2027 Ending Cash</span>
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
            </div>
            <NumberTicker
              value={forecast.yearEndCashAfterTrip}
              data-testid="forecast-year-end"
              className={`mt-2 text-2xl font-bold ${
                forecast.yearEndCashAfterTrip >= 0 ? "text-zinc-50" : "text-rose-400"
              }`}
            />
            <div className="mt-1 text-xs text-zinc-400">
              Before events:{" "}
              <PrivacyBlur className="font-money">
                {formatEuro(forecast.yearEndCashBeforeTrip)}
              </PrivacyBlur>
            </div>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* 12-Month Projection Chart */}
      <Card className="mb-6">
        <CardHeader
          title="Projected Cash Trajectory (Jan 2027 – Dec 2027)"
          subtitle="Cumulative liquid cash before & after major events vs. target threshold"
        />
        <div className="p-5">
          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={forecast.months}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="gradCash" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="rgba(255,255,255,0.04)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  stroke="#71717a"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#71717a"
                  fontSize={11}
                  width={58}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => (privacyMode ? "••••" : `€${v}`)}
                />
                <Tooltip
                  cursor={{ stroke: "rgba(255,255,255,0.16)", strokeDasharray: "3 3" }}
                  content={<GlassChartTooltip />}
                />
                {includeVakantiegeld && (
                  <ReferenceLine
                    x="May 2027"
                    stroke="rgba(251,191,36,0.45)"
                    strokeDasharray="3 3"
                    label={{
                      value: "+8% Vak.",
                      fill: "#fbbf24",
                      fontSize: 10,
                      position: "insideTopLeft",
                    }}
                  />
                )}
                {forecast.months[targetTripMonth - 1] && (
                  <ReferenceLine
                    x={forecast.months[targetTripMonth - 1].label}
                    stroke="rgba(129,140,248,0.5)"
                    strokeDasharray="3 3"
                    label={{
                      value: "Travel Goal",
                      fill: "#a5b4fc",
                      fontSize: 10,
                      position: "insideTopRight",
                      dy: 16,
                    }}
                  />
                )}
                {enableSecondEvent && forecast.months[secondEventMonth - 1] && (
                  <ReferenceLine
                    x={forecast.months[secondEventMonth - 1].label}
                    stroke="rgba(255,255,255,0.28)"
                    strokeDasharray="3 3"
                    label={{
                      value: "First Car",
                      fill: "#d4d4d8",
                      fontSize: 10,
                      position: "insideTopRight",
                    }}
                  />
                )}
                <ReferenceLine
                  y={targetTripBudget}
                  stroke="rgba(251,191,36,0.45)"
                  strokeDasharray="4 4"
                  label={{
                    value: privacyMode
                      ? "Trip Target ••••"
                      : `Trip Target ${formatEuro(targetTripBudget)}`,
                    fill: "#fbbf24",
                    fontSize: 11,
                    position: "insideTopRight",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="endingCash"
                  name="Cash (Pre-Events)"
                  stroke="#34d399"
                  fill="url(#gradCash)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: "#34d399", stroke: "#06070A", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="endingCashAfterTrip"
                  name="Cash (After Events)"
                  stroke="#818cf8"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: "#818cf8", stroke: "#06070A", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </Card>

      {/* Month-by-Month Ledger Table */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Month-by-Month 2027 Ledger"
          subtitle="Income, Fixed Costs, Tuition, Deductible Reserve, Installments, Discretionary, Net Delta & Ending Cash"
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#080A0F]/90 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="px-4 py-3 font-medium">Month</th>
                <th className="px-4 py-3 text-right font-medium">Income</th>
                <th className="px-4 py-3 text-right font-medium">Fixed Costs</th>
                <th className="px-4 py-3 text-right font-medium">Tuition</th>
                <th className="px-4 py-3 text-right font-medium">Deductible</th>
                <th className="px-4 py-3 text-right font-medium">Installments</th>
                <th className="px-4 py-3 text-right font-medium">Discretionary</th>
                <th className="px-4 py-3 text-right font-medium">Net Delta</th>
                <th className="px-4 py-3 text-right font-medium">Ending Cash</th>
              </tr>
            </thead>
            <tbody className="font-money divide-y divide-white/[0.05]">
              {forecast.months.map((m) => (
                <tr
                  key={m.month}
                  className={cn(
                    "transition-colors hover:bg-white/[0.025]",
                    m.month === targetTripMonth && "bg-sky-500/8",
                    m.secondEventApplied > 0 && "bg-indigo-500/8"
                  )}
                >
                  <td className="px-4 py-3 font-sans font-medium text-zinc-100 whitespace-nowrap">
                    {m.label}
                    {m.vakantiegeldBonus > 0 && (
                      <Badge variant="amber" className="ml-1.5">
                        +8% Vak.
                      </Badge>
                    )}
                    {m.month === targetTripMonth && (
                      <Badge variant="sky" className="ml-1.5">
                        Trip
                      </Badge>
                    )}
                    {m.secondEventApplied > 0 && (
                      <Badge variant="indigo" className="ml-1.5">
                        Car
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-emerald-400">
                    <PrivacyBlur>+{formatEuro(m.income)}</PrivacyBlur>
                  </td>
                  <td className="px-4 py-3 text-right text-zinc-300">
                    <PrivacyBlur>-{formatEuro(m.fixedCosts)}</PrivacyBlur>
                  </td>
                  <td className="px-4 py-3 text-right text-zinc-300">
                    <PrivacyBlur>
                      {m.tuitionExpense > 0 ? `-${formatEuro(m.tuitionExpense)}` : "€0.00"}
                    </PrivacyBlur>
                  </td>
                  <td className="px-4 py-3 text-right text-zinc-400">
                    <PrivacyBlur>-{formatEuro(m.sinkingFund)}</PrivacyBlur>
                  </td>
                  <td className="px-4 py-3 text-right text-amber-300">
                    <PrivacyBlur>
                      {m.installmentsDue > 0 ? `-${formatEuro(m.installmentsDue)}` : "—"}
                    </PrivacyBlur>
                  </td>
                  <td className="px-4 py-3 text-right text-zinc-400">
                    <PrivacyBlur>-{formatEuro(m.discretionary)}</PrivacyBlur>
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-semibold ${
                      m.netMonthlyFlow >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    <PrivacyBlur>{formatSignedEuro(m.netMonthlyFlow)}</PrivacyBlur>
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-bold ${
                      m.endingCashAfterTrip >= 0 ? "text-sky-400" : "text-rose-400"
                    }`}
                  >
                    <PrivacyBlur>{formatEuro(m.endingCashAfterTrip)}</PrivacyBlur>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
