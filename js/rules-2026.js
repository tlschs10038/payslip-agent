// rules-2026.js — the single source of truth for the figures this site uses.
//
// Every rate, bracket and limit the payroll engine applies is defined here, with the
// authority it comes from, so the rulebook a visitor (or an agent) reads is the same
// data the arithmetic uses. When a rate changes, this file changes and RULES_VERSION is
// bumped; nothing else in the site hard-codes a number.
//
// Sources checked 2026-12-12:
//  - 4대사회보험 정보연계센터, 2026년 기준 모의계산 (국민연금 9.5% / 4.75%, 건강보험 7.19% / 3.595%,
//    장기요양 건강보험료의 13.14%, 고용보험 실업급여 0.9%, 기준소득월액 41만~659만원)
//  - 국민연금공단 안내 (’26.1월 기준 요율표, 연금개혁에 따른 단계 인상)
//  - 국세청 소득세법 기본세율·근로소득공제·근로소득세액공제 (2026년 귀속 기준)

export const RULES_VERSION = "2026.1";
export const RULES_AS_OF = "2026-12-12";

export const RATES = {
  // Employee (근로자) share only. The employer pays the same again for pension and health.
  nationalPension: 0.0475,
  healthInsurance: 0.03595,
  // Long-term care is a percentage of the health insurance premium, not of pay.
  longTermCareOfHealth: 0.1314,
  employmentInsurance: 0.009,
};

export const LIMITS = {
  // 기준소득월액 for the national pension, 2026-07-01 ~ 2027-06-30.
  pensionBaseMin: 410000,
  pensionBaseMax: 6590000,
  // Meal allowance that is not taxed, per month. Anything above it is taxable pay.
  mealAllowanceNonTaxable: 200000,
  // Above this monthly pay the health insurance premium is capped; far above a salary
  // this calculator is built for, so the engine reports it instead of applying it.
  healthMonthlyPayCap: 127000000,
};

// 소득세법 제55조 기본세율 (2026년 귀속). Each band: up to (exclusive upper bound),
// rate, and the progressive deduction (누진공제) that makes the band's arithmetic do the
// work of the earlier bands.
export const TAX_BRACKETS = [
  { upTo: 14000000, rate: 0.06, progressiveDeduction: 0 },
  { upTo: 50000000, rate: 0.15, progressiveDeduction: 1260000 },
  { upTo: 88000000, rate: 0.24, progressiveDeduction: 5760000 },
  { upTo: 150000000, rate: 0.35, progressiveDeduction: 15440000 },
  { upTo: 300000000, rate: 0.38, progressiveDeduction: 19940000 },
  { upTo: 500000000, rate: 0.40, progressiveDeduction: 25940000 },
  { upTo: 1000000000, rate: 0.42, progressiveDeduction: 35940000 },
  { upTo: Infinity, rate: 0.45, progressiveDeduction: 65940000 },
];

// 근로소득공제 (2026년 귀속): a deduction that grows with gross pay, band by band.
// `from` is the band's lower bound and `base` the deduction already reached there, so
// the deduction is base + rate x (gross - from).
export const EARNED_INCOME_DEDUCTION = [
  { upTo: 5000000, from: 0, rate: 0.7, base: 0 },
  { upTo: 15000000, from: 5000000, rate: 0.4, base: 3500000 },
  { upTo: 45000000, from: 15000000, rate: 0.15, base: 7500000 },
  { upTo: 100000000, from: 45000000, rate: 0.05, base: 12000000 },
  { upTo: Infinity, from: 100000000, rate: 0.02, base: 14750000 },
];

export const PERSONAL_DEDUCTION_PER_PERSON = 1500000;

// 근로소득세액공제: a share of the calculated tax, capped by gross pay.
export const EARNED_INCOME_TAX_CREDIT = {
  lowTaxThreshold: 1300000,
  lowTaxRate: 0.55,
  rate: 0.3,
  capByGross: [
    { upTo: 33000000, cap: 740000 },
    { upTo: 70000000, cap: 660000 },
    { upTo: 120000000, cap: 500000 },
    { upTo: Infinity, cap: 200000 },
  ],
};

export const LOCAL_INCOME_TAX_RATE = 0.1;

// What this calculator does not model. The agent reads this list and says it plainly
// instead of improvising, and the page prints it under the result.
export const LIMITS_OF_THE_MODEL = [
  "One workplace and one salary for the whole year; bonuses, overtime and back pay are averaged into the annual figure.",
  "Monthly withholding is estimated from the annual tax, not read from the withholding table (간이세액표). A year-end settlement usually moves the final figure.",
  "Only the basic personal deduction (1,500,000 per person) and the national pension premium are deducted. Card, medical, education, housing and child deductions are not applied.",
  "The employer's side, severance pay, stock compensation, freelance income and foreign income are out of scope.",
  "The health insurance premium cap is reported, not applied; it is far above a salary this calculator targets.",
];

export const SOURCES = [
  {
    label: "4대사회보험 정보연계센터 — 2026년 기준 보험료 모의계산",
    url: "https://www.4insure.or.kr/pbiz/ntcn/inscSmlCalcView.do",
  },
  {
    label: "국민연금공단 — 4대보험료 요율 (’26.1월 기준)",
    url: "https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0097M0.do?menuId=MN24001131",
  },
  {
    label: "국세청 홈택스 — 근로소득 간이세액표 및 연말정산 안내",
    url: "https://www.hometax.go.kr/",
  },
];

export const DISCLAIMER =
  "This is an estimate for planning, not tax or legal advice. Your employer's payroll, the withholding table and the year-end settlement decide the real amount.";

/**
 * The rulebook as plain data, for the read action an agent uses and for the page's
 * "assumptions" panel. Generated from the constants above so it cannot drift.
 *
 * :return: A plain object describing every figure the engine applies.
 */
export function rulebook() {
  return {
    rulesVersion: RULES_VERSION,
    asOf: RULES_AS_OF,
    currency: "KRW",
    employeeContributionRates: {
      nationalPension: pct(RATES.nationalPension),
      healthInsurance: pct(RATES.healthInsurance),
      longTermCare: `${pct(RATES.longTermCareOfHealth)} of the health insurance premium`,
      employmentInsurance: pct(RATES.employmentInsurance),
    },
    pensionBaseMonthly: { min: LIMITS.pensionBaseMin, max: LIMITS.pensionBaseMax, appliesFrom: "2026-07-01", appliesTo: "2027-06-30" },
    mealAllowanceNonTaxablePerMonth: LIMITS.mealAllowanceNonTaxable,
    incomeTaxBrackets: TAX_BRACKETS.map((b) => ({
      upTo: b.upTo === Infinity ? "above" : b.upTo,
      rate: pct(b.rate),
      progressiveDeduction: b.progressiveDeduction,
    })),
    earnedIncomeDeduction: EARNED_INCOME_DEDUCTION.map((b) => ({
      grossUpTo: b.upTo === Infinity ? "above" : b.upTo,
      from: b.from,
      rate: pct(b.rate),
      base: b.base,
    })),
    personalDeductionPerPerson: PERSONAL_DEDUCTION_PER_PERSON,
    earnedIncomeTaxCredit: {
      calculatedTaxUpTo: EARNED_INCOME_TAX_CREDIT.lowTaxThreshold,
      rateUpTo: pct(EARNED_INCOME_TAX_CREDIT.lowTaxRate),
      rateAbove: pct(EARNED_INCOME_TAX_CREDIT.rate),
      capByGrossPay: EARNED_INCOME_TAX_CREDIT.capByGross.map((c) => ({
        grossUpTo: c.upTo === Infinity ? "above" : c.upTo,
        cap: c.cap,
      })),
    },
    localIncomeTax: `${pct(LOCAL_INCOME_TAX_RATE)} of the income tax`,
    rounding: "Every deduction is floored to 10 KRW (원 단위 절사).",
    notModelled: LIMITS_OF_THE_MODEL,
    sources: SOURCES,
    disclaimer: DISCLAIMER,
  };
}

function pct(value) {
  return `${Number((value * 100).toFixed(4))}%`;
}
