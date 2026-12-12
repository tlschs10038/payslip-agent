// parse.js — turn a visitor's sentence into the numbers and choices a tool call needs.
//
// The deterministic router is the site's inference engine when no model key is set. It has
// to do the one thing a language model would do at this point: read the request and pick
// arguments. That is all this file does, in plain code anyone can audit — English and
// Korean, because the salaries are Korean.

/**
 * Every amount in a sentence, in won, with the text it came from.
 *
 * Handles "45 million", "45M", "4500만원", "4,500만", "1억 2,000만", "45,000,000원" and a
 * bare "45000000". Korean units are read before English ones so "1억 2,000만" counts once.
 *
 * :param text: The visitor's sentence.
 * :return: A list of {amount, match} in the order they appear.
 */
export function extractAmounts(text) {
  const source = String(text || "");
  const found = [];
  const push = (match, amount) => {
    if (Number.isFinite(amount) && amount > 0 && !found.some((entry) => entry.index === match.index)) {
      found.push({ amount: Math.round(amount), index: match.index, match: match[0] });
    }
  };
  for (const m of source.matchAll(/(\d+(?:[.,]\d+)?)\s*억/g)) {
    push(m, toNumber(m[1]) * 100000000);
  }
  for (const m of source.matchAll(/(\d+(?:[.,]\d+)?)\s*만(?:\s*원)?/g)) {
    push(m, toNumber(m[1]) * 10000);
  }
  for (const m of source.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:million|mil)\b/gi)) {
    push(m, toNumber(m[1]) * 1000000);
  }
  for (const m of source.matchAll(/(\d+(?:\.\d+)?)\s*m\b/gi)) {
    push(m, toNumber(m[1]) * 1000000);
  }
  for (const m of source.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:k|천)\s*(?:원)?\b/gi)) {
    push(m, toNumber(m[1]) * 1000);
  }
  for (const m of source.matchAll(/(\d[\d,]{2,})\s*원/g)) {
    push(m, toNumber(m[1]));
  }
  for (const m of source.matchAll(/(?<![\d.,])(\d[\d,]{5,})(?![\d.,])/g)) {
    push(m, toNumber(m[1]));
  }
  // Korean compound units: "1억 2,000만" is one amount, not two.
  const compound = [];
  for (const entry of found) {
    const previous = compound[compound.length - 1];
    if (previous && /억/.test(previous.match) && /만/.test(entry.match) && entry.index - (previous.index + previous.match.length) <= 4) {
      previous.amount += entry.amount;
      previous.match = `${previous.match} ${entry.match}`;
      continue;
    }
    compound.push({ ...entry });
  }
  return compound.map(({ amount, match }) => ({ amount, match }));
}

/**
 * Whether an amount was written with a unit, which tells a salary from a stray number.
 *
 * :param text: The visitor's sentence.
 * :return: True when a unit such as 만, 억 or 원 appears after a number.
 */
export function hasMoneyUnit(text) {
  return /\d\s*(?:억|만|원|million|mil\b|m\b|k\b|천)/i.test(String(text || ""));
}

/**
 * Read a salary question into the arguments the payroll tools take.
 *
 * :param text: The visitor's sentence, already known to be about pay.
 * :param fallback: Values from the page state, used when the sentence leaves them out.
 * :return: {annualSalary?, currentSalary?, offerSalary?, monthlyNonTaxable?, dependents?, monthly?, missing}.
 */
export function readPaySlots(text, fallback = {}) {
  const source = String(text || "");
  const amounts = extractAmounts(source);
  const wantsOffer = /(?:offer|offered|제안|오퍼|이직|new job|switch|moving to|change jobs|raise)/i.test(source);
  const slots = {};

  const monthly = monthlyValues(source);
  const salaryValues = amounts.map((entry) => (monthly.has(entry.amount) ? entry.amount * 12 : entry.amount));

  if (wantsOffer) {
    const offerMarker = source.search(/(?:offer(?:ed)?|제안|오퍼|이직|new job|switch(?:ing)? to|moving to)/i);
    let offer = null;
    let current = null;
    if (offerMarker >= 0) {
      const after = extractAmounts(source.slice(offerMarker));
      const before = amounts.filter((entry) => !after.some((other) => other.match === entry.match));
      if (after.length) {
        const last = after[after.length - 1];
        offer = monthly.has(last.amount) ? last.amount * 12 : last.amount;
      }
      if (before.length) {
        const last = before[before.length - 1];
        current = monthly.has(last.amount) ? last.amount * 12 : last.amount;
      }
      else if (salaryValues.length > 1) current = salaryValues.find((value) => value !== offer) ?? null;
    }
    if (offer === null && salaryValues.length > 1) {
      current = salaryValues[0];
      offer = salaryValues[1];
    }
    if (offer === null && salaryValues.length === 1) offer = salaryValues[0];
    if (current !== null) slots.currentSalary = current;
    if (offer !== null) slots.offerSalary = offer;
  } else if (salaryValues.length) {
    slots.annualSalary = salaryValues[salaryValues.length - 1];
  }

  const dependents = source.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:dependents?|dependant|피부양자|부양가족)/i)
    || source.match(/(?:부양|피부양|dependents?|dependant)\D{0,12}(\d+|one|two|three|four|five)/i);
  if (dependents) slots.dependents = toCount(dependents[1]);
  const meal = source.match(/(?:식대|meal allowance|non-taxable|비과세)\D{0,12}(\d[\d,]*)\s*(만|원)?/i);
  if (meal) {
    const value = toNumber(meal[1]) * (meal[2] === "만" ? 10000 : 1);
    if (Number.isFinite(value)) slots.monthlyNonTaxable = Math.round(value);
  }

  for (const key of ["annualSalary", "currentSalary", "offerSalary", "monthlyNonTaxable", "dependents"]) {
    if (slots[key] === undefined && fallback[key] !== undefined && fallback[key] !== null) slots[key] = fallback[key];
  }
  const missing = [];
  if (slots.annualSalary === undefined && slots.currentSalary === undefined) missing.push("annualSalary");
  if (wantsOffer && slots.offerSalary === undefined) missing.push("offerSalary");
  return { ...slots, wantsOffer, missing };
}

/**
 * Read a benefits question into the profile the benefits tools take.
 *
 * :param text: The visitor's sentence.
 * :param fallback: Values already known, such as from this page's form.
 * :return: The profile fields it found, and what is still missing.
 */
export function readBenefitSlots(text, fallback = {}) {
  const source = String(text || "");
  const slots = {};
  const age = source.match(/(?:만\s*)?(\d{2})\s*(?:세|years? old|yo\b|y\/o)/i) || source.match(/(?:age|나이)\D{0,4}(\d{2})/i) || source.match(/\bI(?:'m| am)\s+(\d{2})\b/i);
  if (age) slots.age = Number(age[1]);
  const rent = source.match(/(?:월세|rent)\D{0,14}(\d[\d,.]*)\s*(만|원|k)?/i);
  if (rent) {
    const unit = rent[2];
    const value = toNumber(rent[1]) * (unit === "만" ? 10000 : unit === "k" ? 1000 : 1);
    if (Number.isFinite(value)) slots.monthlyRent = Math.round(value);
  }
  const children = source.match(/(?:자녀|아이|child(?:ren)?|kids?)\D{0,10}(\d+|one|two|three|four|five)/i)
    || source.match(/(\d+|one|two|three|four|five)\s*(?:children|kids?|자녀)/i);
  if (children) slots.children = toCount(children[1]);
  if (/맞벌이|dual[\s-]income|two incomes|both work/i.test(source)) slots.householdType = "dual_income";
  else if (/외벌이|one[\s-]earner|single income|한 명이 벌/i.test(source)) slots.householdType = "one_earner_couple";
  else if (/1인\s*가구|single household|solo|혼자\s*살|live alone|living alone/i.test(source)) slots.householdType = "single";
  if (/무주택|no home|don'?t own|renter/i.test(source)) slots.ownsHome = false;
  if (/자가|homeowner|own (?:a|my) home|own the home/i.test(source)) slots.ownsHome = true;
  if (/중소기업|SME|small (?:or medium|company)|startup/i.test(source)) slots.employerSize = "sme";
  else if (/대기업|large company|conglomerate|chaebol|big company/i.test(source)) slots.employerSize = "not_sme";

  const amounts = extractAmounts(source);
  // The rent is its own figure; the income is whatever is left.
  const monthlyIncome = monthlyValues(source);
  const incomeCandidates = amounts.filter((entry) => !slots.monthlyRent || entry.amount !== slots.monthlyRent);
  if (incomeCandidates.length === 1) {
    const entry = incomeCandidates[0];
    const value = entry.amount;
    slots.grossAnnual = monthlyIncome.has(value) ? value * 12 : value < 2000000 && !hasMoneyUnit(source) ? value * 10000 : value;
  } else if (incomeCandidates.length > 1) {
    // "48 million, with an offer of 55 million": keep both for the comparison tools.
    slots.grossAnnual = incomeCandidates[0].amount;
    if (incomeCandidates.length === 2) slots.offerAnnual = incomeCandidates[1].amount;
  }

  for (const [key, value] of Object.entries(fallback)) {
    if (slots[key] === undefined && value !== undefined && value !== null) slots[key] = value;
  }
  const missing = [];
  if (slots.age === undefined) missing.push("age");
  if (slots.grossAnnual === undefined) missing.push("grossAnnual");
  return { ...slots, missing };
}

/**
 * Which amounts in a sentence are monthly figures. A month word has to touch the amount:
 * before it ("월 350만", "monthly 3.5M") or after it ("3.5M a month"). That keeps a rent
 * written "600,000 a month" from turning the salary after it into a monthly figure.
 *
 * :param source: The whole sentence.
 * :return: A Set of amounts, in won, that were written per month.
 */
export function monthlyValues(source) {
  const text = String(source || "");
  const values = new Set();
  const add = (digits, unit) => {
    const value = toNumber(digits) * unitFactor(unit);
    if (Number.isFinite(value) && value > 0) values.add(Math.round(value));
  };
  for (const m of text.matchAll(/(?:월급|월세|월|monthly)\s*[₩]?\s*(\d+(?:[.,]\d+)?)\s*(억|만|천|k|m|million)?/gi)) {
    add(m[1], m[2]);
  }
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(억|만|천|k|m|million)?\s*(?:a month|per month|\/\s*month|monthly)/gi)) {
    add(m[1], m[2]);
  }
  return values;
}

function unitFactor(unit) {
  switch (String(unit || "").toLowerCase()) {
    case "억": return 100000000;
    case "만": return 10000;
    case "천": return 1000;
    case "k": return 1000;
    case "m":
    case "million": return 1000000;
    default: return 1;
  }
}

/**
 * A count written as a digit or as an English word.
 *
 * :param value: "2", "two" or anything else.
 * :return: The number, or NaN.
 */
export function toCount(value) {
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const text = String(value ?? "").toLowerCase();
  if (words[text]) return words[text];
  return Number(text);
}

/**
 * Numbers written with separators to a number.
 *
 * :param value: Text such as "4,500".
 * :return: The number.
 */
function toNumber(value) {
  return Number(String(value).replace(/,/g, ""));
}
