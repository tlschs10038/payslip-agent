// benefits.js — the deterministic benefit-eligibility engine for the Benefits Agent site.
//
// Like the payroll engine on the Payslip Agent site, this is pure: it takes a profile and
// returns what the published rulebook says. An agent repeats the result; it never decides
// an eligibility itself.

import { DISCLAIMER, HOUSEHOLD_TYPES, RULES_VERSION, SCHEMES, rulebook } from "./benefit-rules.js";

export { rulebook };

/**
 * Check and normalise a visitor's profile.
 *
 * :param raw: The arguments as given.
 * :return: {ok: true, value} or {ok: false, reason, field}.
 */
export function normalizeProfile(raw = {}) {
  const age = Math.round(Number(raw.age));
  if (!Number.isFinite(age) || age < 14 || age > 100) {
    return { ok: false, field: "age", reason: "An age between 14 and 100 is needed for the age-limited schemes." };
  }
  const grossAnnual = Math.round(Number(raw.grossAnnual));
  if (!Number.isFinite(grossAnnual) || grossAnnual < 0 || grossAnnual > 2000000000) {
    return { ok: false, field: "grossAnnual", reason: "A yearly income in Korean won is needed, such as 48000000." };
  }
  const householdType = raw.householdType && HOUSEHOLD_TYPES.includes(raw.householdType) ? raw.householdType : "single";
  const children = raw.children === undefined || raw.children === null ? 0 : Math.round(Number(raw.children));
  if (!Number.isFinite(children) || children < 0 || children > 10) {
    return { ok: false, field: "children", reason: "Children under 18 must be between 0 and 10." };
  }
  const monthlyRent = raw.monthlyRent === undefined || raw.monthlyRent === null ? 0 : Math.round(Number(raw.monthlyRent));
  if (!Number.isFinite(monthlyRent) || monthlyRent < 0) {
    return { ok: false, field: "monthlyRent", reason: "Monthly rent must be 0 or more." };
  }
  const employerSize = ["sme", "not_sme", "unknown"].includes(raw.employerSize) ? raw.employerSize : "unknown";
  const assetsOver240M = raw.assetsOver240M === true ? true : raw.assetsOver240M === false ? false : null;
  return {
    ok: true,
    value: {
      age,
      grossAnnual,
      householdType,
      children,
      monthlyRent,
      ownsHome: raw.ownsHome === true,
      assetsOver240M,
      employerSize,
    },
  };
}

/**
 * Run every scheme in the rulebook against one profile.
 *
 * :param raw: The profile as given.
 * :return: {ok: true, result} with one entry per scheme, or a refusal.
 */
export function checkEligibility(raw = {}) {
  const checked = normalizeProfile(raw);
  if (!checked.ok) {
    return checked;
  }
  const profile = checked.value;
  const results = SCHEMES.map((scheme) => {
    const outcome = scheme.evaluate(profile);
    const estimate = outcome.status === "likely" ? Math.round(scheme.howMuch(profile)) : 0;
    return {
      id: scheme.id,
      name: scheme.name,
      koreanName: scheme.koreanName,
      status: outcome.status,
      reason: outcome.reason,
      estimate,
      estimateIsPartial: !!outcome.estimateIsPartial || outcome.status !== "likely",
      note: scheme.note,
      officialPage: scheme.officialPage,
    };
  });
  const likely = results.filter((entry) => entry.status === "likely");
  return {
    ok: true,
    result: {
      rulesVersion: RULES_VERSION,
      profile,
      results,
      likelyCount: likely.length,
      estimatedAnnualTotal: likely.reduce((sum, entry) => sum + entry.estimate, 0),
      disclaimer: DISCLAIMER,
    },
  };
}

/**
 * Compare the schemes at two incomes, holding the rest of the profile fixed. This is what
 * a job-change question needs: which schemes are gained or lost between two salaries.
 *
 * :param raw: {currentSalary, offerSalary, ...profile}.
 * :return: {ok: true, result} with both checks and the difference.
 */
export function compareAtSalaries(raw = {}) {
  const current = checkEligibility({ ...raw, grossAnnual: raw.currentSalary });
  if (!current.ok) {
    return { ...current, field: current.field === "grossAnnual" ? "currentSalary" : current.field };
  }
  const offer = checkEligibility({ ...raw, grossAnnual: raw.offerSalary });
  if (!offer.ok) {
    return { ...offer, field: offer.field === "grossAnnual" ? "offerSalary" : offer.field };
  }
  const byId = new Map(offer.result.results.map((entry) => [entry.id, entry]));
  const changes = current.result.results
    .map((before) => {
      const after = byId.get(before.id);
      return {
        id: before.id,
        name: before.name,
        koreanName: before.koreanName,
        before: before.status,
        after: after.status,
        beforeEstimate: before.estimate,
        afterEstimate: after.estimate,
        reason: after.reason,
      };
    })
    .filter((entry) => entry.before !== entry.after || entry.beforeEstimate !== entry.afterEstimate);
  return {
    ok: true,
    result: {
      rulesVersion: RULES_VERSION,
      current: current.result,
      offer: offer.result,
      changes,
      gained: changes.filter((entry) => entry.before !== "likely" && entry.after === "likely").map((entry) => entry.name),
      lost: changes.filter((entry) => entry.before === "likely" && entry.after !== "likely").map((entry) => entry.name),
      disclaimer: DISCLAIMER,
    },
  };
}
