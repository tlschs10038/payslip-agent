// payroll.js — the deterministic payroll engine.
//
// This module is the whole point of the site: an agent cannot get a wrong number here
// because it never does arithmetic. It asks this module for a result and repeats what it
// gets back. The page's own calculator calls the same functions, so the chat and the
// page can never disagree.
//
// Pure functions only: no DOM, no network, no clock. That is what lets the same code run
// in the page, in a partner site's hidden bridge frame, and in the Node tests.

import {
  EARNED_INCOME_DEDUCTION,
  EARNED_INCOME_TAX_CREDIT,
  LIMITS,
  LOCAL_INCOME_TAX_RATE,
  PERSONAL_DEDUCTION_PER_PERSON,
  RATES,
  RULES_VERSION,
  TAX_BRACKETS,
} from "./rules-2026.js";

/**
 * Floor an amount to 10 KRW, the way a Korean payslip is written (원 단위 절사).
 *
 * :param amount: A number of won.
 * :return: The amount floored to a multiple of 10.
 */
export function floorTo10(amount) {
  // The epsilon keeps float noise from flooring an exact multiple of 10 down one step.
  return Math.floor((amount + 1e-6) / 10) * 10;
}

/**
 * Check and normalise the inputs of a calculation.
 *
 * :param raw: The arguments as given, with annualSalary in won and the optional fields.
 * :return: {ok: true, value} with the normalised inputs, or {ok: false, reason, field}.
 */
export function normalizeInputs(raw = {}) {
  const annualSalary = Math.round(Number(raw.annualSalary));
  if (!Number.isFinite(annualSalary)) {
    return { ok: false, field: "annualSalary", reason: "An annual salary in Korean won is needed, such as 45000000." };
  }
  if (annualSalary < 1200000) {
    return { ok: false, field: "annualSalary", reason: "An annual salary below 1,200,000 KRW (100,000 a month) is outside what this calculator handles." };
  }
  if (annualSalary > 2000000000) {
    return { ok: false, field: "annualSalary", reason: "An annual salary above 2,000,000,000 KRW is outside what this calculator handles." };
  }
  const meal = raw.monthlyNonTaxable === undefined || raw.monthlyNonTaxable === null
    ? LIMITS.mealAllowanceNonTaxable
    : Math.round(Number(raw.monthlyNonTaxable));
  if (!Number.isFinite(meal) || meal < 0) {
    return { ok: false, field: "monthlyNonTaxable", reason: "The non-taxable meal allowance must be 0 or more." };
  }
  const dependents = raw.dependents === undefined || raw.dependents === null ? 0 : Math.round(Number(raw.dependents));
  if (!Number.isFinite(dependents) || dependents < 0 || dependents > 10) {
    return { ok: false, field: "dependents", reason: "Dependents must be between 0 and 10 (people claimed besides yourself)." };
  }
  return {
    ok: true,
    value: {
      annualSalary,
      // Anything above the non-taxable ceiling is ordinary taxable pay.
      monthlyNonTaxable: Math.min(meal, LIMITS.mealAllowanceNonTaxable),
      mealAllowanceClaimed: meal,
      dependents,
    },
  };
}

/**
 * The employee's monthly payslip for one annual salary.
 *
 * :param raw: Inputs as given; they are normalised here.
 * :return: {ok: true, result} with the breakdown, or {ok: false, reason, field}.
 */
export function monthlyBreakdown(raw = {}) {
  const checked = normalizeInputs(raw);
  if (!checked.ok) {
    return checked;
  }
  const inputs = checked.value;
  const grossMonthly = Math.round(inputs.annualSalary / 12);
  // The 4대보험 base is pay after non-taxable items (비과세 제외 후 보수월액).
  const contributoryMonthly = grossMonthly - inputs.monthlyNonTaxable;

  const pensionBase = Math.min(Math.max(contributoryMonthly, LIMITS.pensionBaseMin), LIMITS.pensionBaseMax);
  const nationalPension = floorTo10(pensionBase * RATES.nationalPension);
  const healthInsurance = floorTo10(contributoryMonthly * RATES.healthInsurance);
  const longTermCare = floorTo10(healthInsurance * RATES.longTermCareOfHealth);
  const employmentInsurance = floorTo10(contributoryMonthly * RATES.employmentInsurance);

  const tax = annualIncomeTax({
    taxableAnnual: contributoryMonthly * 12,
    nationalPensionAnnual: nationalPension * 12,
    dependents: inputs.dependents,
  });

  const insuranceTotal = nationalPension + healthInsurance + longTermCare + employmentInsurance;
  const totalDeductions = insuranceTotal + tax.monthlyIncomeTax + tax.monthlyLocalIncomeTax;
  const netMonthly = grossMonthly - totalDeductions;

  return {
    ok: true,
    result: {
      rulesVersion: RULES_VERSION,
      inputs,
      grossMonthly,
      grossAnnual: grossMonthly * 12,
      contributoryMonthly,
      deductions: {
        nationalPension,
        healthInsurance,
        longTermCare,
        employmentInsurance,
        incomeTax: tax.monthlyIncomeTax,
        localIncomeTax: tax.monthlyLocalIncomeTax,
      },
      insuranceTotal,
      totalDeductions,
      netMonthly,
      netAnnual: netMonthly * 12,
      effectiveDeductionRate: grossMonthly > 0 ? totalDeductions / grossMonthly : 0,
      annual: { ...tax, ...tax.annual },
      notes: [
        `Monthly withholding is an estimate: the annual income tax is worked out first and divided by 12.`,
        `Non-taxable meal allowance applied: ${inputs.monthlyNonTaxable.toLocaleString("en-US")} KRW a month` +
          (inputs.mealAllowanceClaimed > inputs.monthlyNonTaxable ? " (the rest of the allowance is taxed)." : "."),
        `Dependents claimed besides yourself: ${inputs.dependents}.`,
        contributoryMonthly > LIMITS.healthMonthlyPayCap
          ? "Pay is above the health insurance premium cap; the cap is not applied in this estimate."
          : "",
      ].filter(Boolean),
    },
  };
}

/**
 * The annual income tax behind a monthly withholding, worked out the way a year-end
 * settlement would: earned income deduction, personal deductions, the national pension
 * premium, the basic rate, then the earned income tax credit.
 *
 * :param taxableAnnual: Annual pay that is not tax-exempt.
 * :param nationalPensionAnnual: The employee's pension premium for the year.
 * :param dependents: People claimed besides the taxpayer.
 * :return: The annual figures and the monthly withholding they imply.
 */
export function annualIncomeTax({ taxableAnnual, nationalPensionAnnual, dependents }) {
  const earnedDeduction = earnedIncomeDeduction(taxableAnnual);
  const personalDeduction = PERSONAL_DEDUCTION_PER_PERSON * (1 + dependents);
  const taxBase = Math.max(0, taxableAnnual - earnedDeduction - personalDeduction - nationalPensionAnnual);
  const calculatedTax = taxBase > 0 ? Math.max(0, taxBase * bracketFor(taxBase).rate - bracketFor(taxBase).progressiveDeduction) : 0;
  const creditCap = EARNED_INCOME_TAX_CREDIT.capByGross.find((band) => taxableAnnual <= band.upTo)?.cap ?? 0;
  const creditRate = calculatedTax <= EARNED_INCOME_TAX_CREDIT.lowTaxThreshold
    ? EARNED_INCOME_TAX_CREDIT.lowTaxRate
    : EARNED_INCOME_TAX_CREDIT.rate;
  const credit = Math.min(calculatedTax * creditRate, creditCap);
  const incomeTax = Math.max(0, calculatedTax - credit);
  const monthlyIncomeTax = floorTo10(incomeTax / 12);
  const monthlyLocalIncomeTax = floorTo10(monthlyIncomeTax * LOCAL_INCOME_TAX_RATE);
  return {
    earnedDeduction,
    personalDeduction,
    taxBase,
    calculatedTax: Math.round(calculatedTax),
    taxCredit: Math.round(credit),
    annual: {
      incomeTax: Math.round(incomeTax),
      localIncomeTax: Math.round(incomeTax * LOCAL_INCOME_TAX_RATE),
    },
    monthlyIncomeTax,
    monthlyLocalIncomeTax,
  };
}

/**
 * 근로소득공제 for a year of pay.
 *
 * :param grossAnnual: Annual pay that is not tax-exempt.
 * :return: The deduction in won.
 */
export function earnedIncomeDeduction(grossAnnual) {
  const band = EARNED_INCOME_DEDUCTION.find((entry) => grossAnnual <= entry.upTo) || EARNED_INCOME_DEDUCTION[EARNED_INCOME_DEDUCTION.length - 1];
  return Math.round(band.base + Math.max(0, grossAnnual - band.from) * band.rate);
}

/**
 * The tax bracket a tax base falls in.
 *
 * :param taxBase: The annual tax base in won.
 * :return: The bracket object.
 */
export function bracketFor(taxBase) {
  return TAX_BRACKETS.find((band) => taxBase <= band.upTo) || TAX_BRACKETS[TAX_BRACKETS.length - 1];
}

/**
 * Compare a current salary with an offer.
 *
 * :param raw: {currentSalary, offerSalary, monthlyNonTaxable, dependents}. Both salaries
 *     use the same meal allowance and dependents, and the result says so.
 * :return: {ok: true, result} with both breakdowns and the differences, or a refusal.
 */
export function compareOffers(raw = {}) {
  const base = {
    monthlyNonTaxable: raw.monthlyNonTaxable,
    dependents: raw.dependents,
  };
  const current = monthlyBreakdown({ ...base, annualSalary: raw.currentSalary });
  if (!current.ok) {
    return { ...current, field: current.field === "annualSalary" ? "currentSalary" : current.field };
  }
  const offer = monthlyBreakdown({ ...base, annualSalary: raw.offerSalary });
  if (!offer.ok) {
    return { ...offer, field: offer.field === "annualSalary" ? "offerSalary" : offer.field };
  }
  const monthlyDelta = offer.result.netMonthly - current.result.netMonthly;
  const annualDelta = offer.result.netAnnual - current.result.netAnnual;
  return {
    ok: true,
    result: {
      rulesVersion: RULES_VERSION,
      current: current.result,
      offer: offer.result,
      monthlyDelta,
      annualDelta,
      monthlyDeltaPercent: current.result.netMonthly > 0 ? monthlyDelta / current.result.netMonthly : 0,
      grossMonthlyDelta: offer.result.grossMonthly - current.result.grossMonthly,
      assumptions: "Both salaries use the same meal allowance and dependents. Everything else is held equal.",
    },
  };
}

/**
 * The most a visitor can be told in one line: what the pay actually leaves them.
 *
 * :param result: A result from monthlyBreakdown().
 * :return: A short sentence.
 */
export function summaryLine(result) {
  return `${Math.round(result.netMonthly).toLocaleString("en-US")} KRW a month after tax and the four insurances, from ${Math.round(result.grossMonthly).toLocaleString("en-US")} KRW gross.`;
}
