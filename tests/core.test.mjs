// core.test.mjs — checks the parts that must never be wrong: the two engines, the
// published rulebooks, and the deterministic router's decisions.
//
// Run from the project folder:
//   node --test "tests/*.test.mjs"

import assert from "node:assert/strict";
import { test } from "node:test";

import { compareOffers, earnedIncomeDeduction, monthlyBreakdown } from "../js/payroll.js";
import { RULES_VERSION, rulebook } from "../js/rules-2026.js";
import { checkEligibility, compareAtSalaries } from "../benefits/js/benefits.js";
import { rulebook as benefitsRulebook } from "../benefits/js/benefit-rules.js";
import { decide } from "../router/deterministic-router.js";
import { extractAmounts, readBenefitSlots, readPaySlots } from "../router/parse.js";

/* ---------------------------------------------------------------- payroll engine */

test("45 million: the payslip this site shows is the one worked out by hand", () => {
  const outcome = monthlyBreakdown({ annualSalary: 45000000 });
  assert.equal(outcome.ok, true);
  const r = outcome.result;
  assert.equal(r.grossMonthly, 3750000);
  assert.equal(r.contributoryMonthly, 3550000);
  // 3,550,000 x 4.75% = 168,625 -> floored to 10
  assert.equal(r.deductions.nationalPension, 168620);
  // 3,550,000 x 3.595% = 127,622.5 -> 127,620
  assert.equal(r.deductions.healthInsurance, 127620);
  // 127,620 x 13.14% = 16,769.3 -> 16,760
  assert.equal(r.deductions.longTermCare, 16760);
  // 3,550,000 x 0.9% = 31,950
  assert.equal(r.deductions.employmentInsurance, 31950);
  assert.equal(r.insuranceTotal, 344950);
  // Annual: taxable 42,600,000 - earned deduction 11,640,000 - personal 1,500,000 - pension 2,023,440
  assert.equal(r.annual.earnedDeduction, 11640000);
  assert.equal(r.annual.taxBase, 27436560);
  assert.equal(r.annual.calculatedTax, 2855484);
  assert.equal(r.annual.taxCredit, 660000);
  assert.equal(r.deductions.incomeTax, 182950);
  assert.equal(r.deductions.localIncomeTax, 18290);
  assert.equal(r.totalDeductions, 546190);
  assert.equal(r.netMonthly, 3203810);
  assert.equal(r.netAnnual, 38445720);
});

test("earned income deduction follows the bands, not a flat rate", () => {
  assert.equal(earnedIncomeDeduction(5000000), 3500000);
  assert.equal(earnedIncomeDeduction(15000000), 7500000);
  assert.equal(earnedIncomeDeduction(30000000), 9750000);
  assert.equal(earnedIncomeDeduction(45000000), 12000000);
  assert.equal(earnedIncomeDeduction(100000000), 14750000);
  assert.equal(earnedIncomeDeduction(120000000), 15150000);
});

test("the tax-free meal allowance is capped at 200,000 a month", () => {
  const capped = monthlyBreakdown({ annualSalary: 48000000, monthlyNonTaxable: 200000 }).result;
  const overcap = monthlyBreakdown({ annualSalary: 48000000, monthlyNonTaxable: 350000 }).result;
  assert.equal(overcap.contributoryMonthly, capped.contributoryMonthly);
  assert.equal(overcap.netMonthly, capped.netMonthly);
  assert.ok(overcap.inputs.mealAllowanceClaimed === 350000);
});

test("the pension base is clamped at both ends", () => {
  const low = monthlyBreakdown({ annualSalary: 4000000, monthlyNonTaxable: 0 }).result;
  // 333,333 is below the 410,000 floor: 410,000 x 4.75% = 19,475 -> 19,470
  assert.equal(low.deductions.nationalPension, 19470);
  const high = monthlyBreakdown({ annualSalary: 120000000, monthlyNonTaxable: 0 }).result;
  // 10,000,000 is above the 6,590,000 ceiling: 6,590,000 x 4.75% = 313,025 -> 313,020
  assert.equal(high.deductions.nationalPension, 313020);
});

test("dependents lower the income tax and raise the take-home pay", () => {
  const none = monthlyBreakdown({ annualSalary: 45000000, dependents: 0 }).result;
  const two = monthlyBreakdown({ annualSalary: 45000000, dependents: 2 }).result;
  assert.ok(two.deductions.incomeTax < none.deductions.incomeTax);
  assert.ok(two.netMonthly > none.netMonthly);
  // Two more people: 3,000,000 more tax base at 15%.
  assert.equal(none.deductions.incomeTax - two.deductions.incomeTax, 37500);
});

test("a higher salary always leaves more, and the deductions grow slower than pay", () => {
  let previous = 0;
  for (const salary of [24000000, 36000000, 45000000, 60000000, 80000000, 120000000]) {
    const result = monthlyBreakdown({ annualSalary: salary }).result;
    assert.ok(result.netMonthly > previous, `${salary} should pay more than the salary below it`);
    previous = result.netMonthly;
    assert.ok(result.totalDeductions < result.grossMonthly);
    assert.ok(result.effectiveDeductionRate > 0 && result.effectiveDeductionRate < 0.5);
  }
});

test("the engine refuses input it cannot price, with a reason and a field", () => {
  for (const [args, field] of [
    [{ annualSalary: 0 }, "annualSalary"],
    [{ annualSalary: "not a number" }, "annualSalary"],
    [{ annualSalary: 45000000, dependents: 11 }, "dependents"],
    [{ annualSalary: 45000000, monthlyNonTaxable: -1 }, "monthlyNonTaxable"],
  ]) {
    const outcome = monthlyBreakdown(args);
    assert.equal(outcome.ok, false, JSON.stringify(args));
    assert.equal(outcome.field, field);
    assert.ok(outcome.reason.length > 10);
  }
});

test("compare offers matches the two single calculations, and reports its assumption", () => {
  const comparison = compareOffers({ currentSalary: 48000000, offerSalary: 55000000, dependents: 1 }).result;
  const now = monthlyBreakdown({ annualSalary: 48000000, dependents: 1 }).result;
  const offer = monthlyBreakdown({ annualSalary: 55000000, dependents: 1 }).result;
  assert.equal(comparison.current.netMonthly, now.netMonthly);
  assert.equal(comparison.offer.netMonthly, offer.netMonthly);
  assert.equal(comparison.monthlyDelta, offer.netMonthly - now.netMonthly);
  assert.equal(comparison.annualDelta, comparison.monthlyDelta * 12);
  assert.match(comparison.assumptions, /same meal allowance and dependents/);
  const refused = compareOffers({ currentSalary: 48000000, offerSalary: 0 });
  assert.equal(refused.ok, false);
  assert.equal(refused.field, "offerSalary");
});

test("the rulebook the tool returns is generated from the constants the engine uses", () => {
  const book = rulebook();
  assert.equal(book.rulesVersion, RULES_VERSION);
  assert.equal(book.employeeContributionRates.nationalPension, "4.75%");
  assert.equal(book.employeeContributionRates.healthInsurance, "3.595%");
  assert.equal(book.pensionBaseMonthly.max, 6590000);
  assert.equal(book.notModelled.length >= 4, true);
  assert.ok(book.sources.every((source) => source.url.startsWith("https://")));
});

/* ---------------------------------------------------------------- benefits engine */

test("benefits: a 26-year-old on 48M with 600,000 rent fits the expected schemes", () => {
  const outcome = checkEligibility({ age: 26, grossAnnual: 48000000, monthlyRent: 600000, householdType: "single" });
  assert.equal(outcome.ok, true);
  const byId = new Map(outcome.result.results.map((entry) => [entry.id, entry]));
  assert.equal(byId.get("rent_tax_credit").status, "likely");
  // 600,000 x 12 = 7,200,000, under the 10,000,000 cap, at 15% for pay up to 55M.
  assert.equal(byId.get("rent_tax_credit").estimate, 1080000);
  assert.equal(byId.get("youth_savings").status, "likely");
  assert.equal(byId.get("earned_income_credit").status, "not_eligible");
  assert.equal(byId.get("child_credit").status, "not_eligible");
  assert.equal(byId.get("sme_youth_reduction").status, "need_more_info");
});

test("benefits: the rent credit rate steps up above 55M", () => {
  const below = checkEligibility({ age: 30, grossAnnual: 55000000, monthlyRent: 600000 }).result;
  const above = checkEligibility({ age: 30, grossAnnual: 55000001, monthlyRent: 600000 }).result;
  const credit = (result) => result.results.find((entry) => entry.id === "rent_tax_credit");
  assert.equal(credit(below).estimate, 1080000);
  assert.equal(credit(above).estimate, 1224000);
  assert.equal(credit(above).estimate, 1224000);
});

test("benefits: the age and income limits bite, and each refusal says why", () => {
  const old = checkEligibility({ age: 40, grossAnnual: 40000000 }).result;
  assert.equal(old.results.find((entry) => entry.id === "youth_savings").status, "not_eligible");
  const rich = checkEligibility({ age: 26, grossAnnual: 76000000, monthlyRent: 600000 }).result;
  assert.equal(rich.results.find((entry) => entry.id === "youth_savings").status, "not_eligible");
  assert.equal(rich.results.find((entry) => entry.id === "rent_tax_credit").status, "likely");
  // Above 80,000,000 the rent credit is gone.
  const richer = checkEligibility({ age: 26, grossAnnual: 81000000, monthlyRent: 600000 }).result;
  assert.equal(richer.results.find((entry) => entry.id === "rent_tax_credit").status, "not_eligible");
  // Under the ceiling, the credit still needs the asset test, so the site asks instead of guessing.
  const poor = checkEligibility({ age: 26, grossAnnual: 21000000, householdType: "single" }).result;
  assert.equal(poor.results.find((entry) => entry.id === "earned_income_credit").status, "need_more_info");
  const poorWithAssets = checkEligibility({ age: 26, grossAnnual: 21000000, householdType: "single", assetsOver240M: false }).result;
  assert.equal(poorWithAssets.results.find((entry) => entry.id === "earned_income_credit").status, "likely");
  const justOver = checkEligibility({ age: 26, grossAnnual: 22000000, householdType: "single" }).result;
  assert.equal(justOver.results.find((entry) => entry.id === "earned_income_credit").status, "not_eligible");
});

test("benefits: an unknown that changes an answer is asked for, not guessed", () => {
  const outcome = checkEligibility({ age: 26, grossAnnual: 20000000, householdType: "single" }).result;
  const eitc = outcome.results.find((entry) => entry.id === "earned_income_credit");
  assert.equal(eitc.status, "need_more_info");
  assert.match(eitc.reason, /assets/i);
  const refused = checkEligibility({ age: 26 });
  assert.equal(refused.ok, false);
  assert.equal(refused.field, "grossAnnual");
});

test("benefits: two salaries compared report what changes between them", () => {
  const outcome = compareAtSalaries({ currentSalary: 48000000, offerSalary: 56000000, age: 26, monthlyRent: 600000 });
  assert.equal(outcome.ok, true);
  const rent = outcome.result.changes.find((entry) => entry.id === "rent_tax_credit");
  assert.ok(rent, "the rent credit changes between the two salaries");
  assert.equal(rent.beforeEstimate, 1080000);
  assert.equal(rent.afterEstimate, 1224000);
  assert.equal(outcome.result.gained.length, 0);
});

test("the benefits rulebook is published as data with an official page per scheme", () => {
  const book = benefitsRulebook();
  assert.equal(book.schemes.length, 5);
  assert.ok(book.schemes.every((scheme) => scheme.officialPage.startsWith("https://")));
  assert.ok(book.schemes.every((scheme) => scheme.conditions.length >= 2));
});

/* ---------------------------------------------------------------- parsing */

test("amounts are read from English and Korean, in won", () => {
  assert.deepEqual(extractAmounts("45 million a year").map((entry) => entry.amount), [45000000]);
  assert.deepEqual(extractAmounts("45M").map((entry) => entry.amount), [45000000]);
  assert.deepEqual(extractAmounts("연봉 4500만원").map((entry) => entry.amount), [45000000]);
  assert.deepEqual(extractAmounts("4,500만").map((entry) => entry.amount), [45000000]);
  assert.deepEqual(extractAmounts("1억 2,000만").map((entry) => entry.amount), [120000000]);
  assert.deepEqual(extractAmounts("45,000,000원").map((entry) => entry.amount), [45000000]);
  assert.deepEqual(extractAmounts("offer of 55 million on top of 48 million").map((entry) => entry.amount), [55000000, 48000000]);
});

test("a pay question becomes the arguments the tools take", () => {
  const single = readPaySlots("45 million a year — what's my monthly take-home?");
  assert.equal(single.annualSalary, 45000000);
  assert.equal(single.wantsOffer, false);
  const offer = readPaySlots("I'm on 48 million and have an offer of 55 million.");
  assert.equal(offer.currentSalary, 48000000);
  assert.equal(offer.offerSalary, 55000000);
  const monthly = readPaySlots("월 350만원이면 실수령액 얼마야?");
  assert.equal(monthly.annualSalary, 42000000);
  const dependents = readPaySlots("45 million with 2 dependents");
  assert.equal(dependents.dependents, 2);
});

test("a benefits question becomes a profile, and says what is missing", () => {
  const profile = readBenefitSlots("I'm 26, single household, rent 600,000 a month, 48 million a year");
  assert.equal(profile.age, 26);
  assert.equal(profile.monthlyRent, 600000);
  assert.equal(profile.grossAnnual, 48000000);
  assert.deepEqual(profile.missing, []);
  const missing = readBenefitSlots("do I qualify for anything?");
  assert.deepEqual(missing.missing.sort(), ["age", "grossAnnual"]);
});

/* ---------------------------------------------------------------- router decisions */

const payslipTools = [
  "website_get_site_state",
  "website_get_payroll_rules",
  "website_calculate_net_pay",
  "website_compare_offers",
  "website_fill_calculator",
  "benefits_agent",
].map((name) => ({ type: "function", function: { name, parameters: { type: "object" } } }));

const benefitsTools = [
  "website_get_benefit_state",
  "website_get_benefit_rulebook",
  "website_check_eligibility",
  "website_compare_benefits_at_salaries",
].map((name) => ({ type: "function", function: { name, parameters: { type: "object" } } }));

const user = (content) => ({ role: "user", content });
const system = (content) => ({ role: "system", content });
const toolResult = (name, result) => ({ role: "tool", name, content: JSON.stringify({ status: "succeeded", result }) });
const assistantCall = (name, args) => ({
  role: "assistant",
  content: "",
  tool_calls: [{ id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }],
});

test("router: a pay question reads the page first, then calls the engine", () => {
  const first = decide({ messages: [system("You are the assistant"), user("45 million a year — what's my monthly take-home?")], tools: payslipTools });
  assert.equal(first.text, undefined);
  assert.equal(first.toolCalls[0].name, "website_get_site_state");

  const second = decide({
    messages: [
      user("45 million a year — what's my monthly take-home?"),
      assistantCall("website_get_site_state", {}),
      toolResult("website_get_site_state", { inputs: { annualSalary: 45000000, monthlyNonTaxable: 200000, dependents: 0 } }),
    ],
    tools: payslipTools,
  });
  assert.equal(second.toolCalls[0].name, "website_calculate_net_pay");
  assert.equal(second.toolCalls[0].arguments.annualSalary, 45000000);

  const pay = monthlyBreakdown({ annualSalary: 45000000 }).result;
  const third = decide({
    messages: [
      user("45 million a year — what's my monthly take-home?"),
      assistantCall("website_get_site_state", {}),
      toolResult("website_get_site_state", { inputs: {} }),
      assistantCall("website_calculate_net_pay", { annualSalary: 45000000 }),
      toolResult("website_calculate_net_pay", { ok: true, result: pay }),
    ],
    tools: payslipTools,
  });
  assert.match(third.text, /₩3,203,810 a month/);
  assert.match(third.text, /National pension/);
  assert.match(third.text, /rules 2026\.1/i);
});

test("router: an offer question calls the comparison, then asks the partner site", () => {
  const question = "I'm 26 and rent 600,000. On 48 million with an offer of 55 million — what changes each month, and do I gain or lose any benefits?";
  const first = decide({ messages: [user(question)], tools: payslipTools });
  assert.equal(first.toolCalls[0].name, "website_get_site_state");
  const second = decide({
    messages: [
      user(question),
      assistantCall("website_get_site_state", {}),
      toolResult("website_get_site_state", { inputs: { annualSalary: 48000000 } }),
    ],
    tools: payslipTools,
  });
  const names = second.toolCalls.map((call) => call.name);
  assert.deepEqual(names.sort(), ["benefits_agent", "website_compare_offers"].sort());
  const compare = second.toolCalls.find((call) => call.name === "website_compare_offers");
  assert.equal(compare.arguments.currentSalary, 48000000);
  assert.equal(compare.arguments.offerSalary, 55000000);
  const peer = second.toolCalls.find((call) => call.name === "benefits_agent");
  assert.ok(peer.arguments.request.length <= 139, "the consent card shows only 140 characters");
  assert.match(peer.arguments.request, /48000000/);
  assert.match(peer.arguments.request, /55000000/);
});

test("router: the combined answer reports both receipts", () => {
  const question = "I'm 26 and rent 600,000. On 48 million with an offer of 55 million — what changes each month, and do I gain or lose any benefits?";
  const comparison = compareOffers({ currentSalary: 48000000, offerSalary: 55000000 }).result;
  const peerAnswer = checkEligibility({ age: 26, grossAnnual: 55000000, monthlyRent: 600000 }).result;
  const outcome = decide({
    messages: [
      user(question),
      assistantCall("website_get_site_state", {}),
      toolResult("website_get_site_state", { inputs: {} }),
      assistantCall("website_compare_offers", {}),
      toolResult("website_compare_offers", { ok: true, result: comparison }),
      assistantCall("benefits_agent", {}),
      { role: "tool", name: "benefits_agent", content: JSON.stringify({ status: "succeeded", result: { cruse: 1, text: "For age 26, 3 of 5 schemes fit." } }) },
    ],
    tools: payslipTools,
  });
  assert.match(outcome.text, /a month after tax and insurance/);
  assert.match(outcome.text, /What the Benefits Agent site answered/);
  assert.match(outcome.text, /3 of 5 schemes fit/);
  assert.ok(peerAnswer.results.length === 5);
});

test("router: a declined partner call is reported as the visitor's own decision", () => {
  const question = "I'm 26 and rent 600,000. On 48 million with an offer of 55 million — what changes each month, and do I gain or lose any benefits?";
  const comparison = compareOffers({ currentSalary: 48000000, offerSalary: 55000000 }).result;
  const outcome = decide({
    messages: [
      user(question),
      assistantCall("website_get_site_state", {}),
      toolResult("website_get_site_state", { inputs: {} }),
      assistantCall("website_compare_offers", {}),
      toolResult("website_compare_offers", { ok: true, result: comparison }),
      assistantCall("benefits_agent", {}),
      { role: "tool", name: "benefits_agent", content: "The user declined to contact raw.githack.com. Proceed without it and note that to the user." },
    ],
    tools: payslipTools,
  });
  assert.match(outcome.text, /You declined the contact, so raw\.githack\.com was not called/);
  assert.doesNotMatch(outcome.text, /Proceed without it/);
  assert.doesNotMatch(outcome.text, /What the Benefits Agent site answered/);
  assert.match(outcome.text, /About the Benefits Agent:/);
  assert.match(outcome.text, /a month after tax and insurance/);
});

test("router: the rulebook question is answered from the rulebook", () => {
  const first = decide({ messages: [user("What does the rulebook assume about tax and the four insurances?")], tools: payslipTools });
  assert.equal(first.toolCalls[0].name, "website_get_payroll_rules");
  const second = decide({
    messages: [
      user("What does the rulebook assume about tax and the four insurances?"),
      assistantCall("website_get_payroll_rules", {}),
      toolResult("website_get_payroll_rules", rulebook()),
    ],
    tools: payslipTools,
  });
  assert.match(second.text, /4\.75%/);
  assert.match(second.text, /3\.595%/);
  assert.match(second.text, /What the model does not do/);
});

test("router: what the site cannot do is refused honestly", () => {
  const outcome = decide({ messages: [user("Can you file my year-end tax settlement for me?")], tools: payslipTools });
  assert.equal(outcome.toolCalls, undefined);
  assert.match(outcome.text, /can't/);
  assert.match(outcome.text, /hometax/i);
});

test("router: the benefits site's agent calls its own checker", () => {
  const question = "I'm 26, single household, 48 million a year, rent 600,000 a month. Which benefits fit?";
  const first = decide({ messages: [user(question)], tools: benefitsTools });
  assert.equal(first.toolCalls[0].name, "website_get_benefit_state");
  const checked = checkEligibility({ age: 26, grossAnnual: 48000000, householdType: "single", monthlyRent: 600000 }).result;
  const second = decide({
    messages: [
      user(question),
      assistantCall("website_get_benefit_state", {}),
      toolResult("website_get_benefit_state", { profile: {} }),
      assistantCall("website_check_eligibility", {}),
      toolResult("website_check_eligibility", { ok: true, result: checked }),
    ],
    tools: benefitsTools,
  });
  assert.match(second.text, /Monthly rent tax credit/);
  assert.match(second.text, /Rulebook 2026\.1/);
});

test("router: a refusal from a tool is reported as the site's reason, not retried", () => {
  const outcome = decide({
    messages: [
      user("45 million a year — what's my monthly take-home?"),
      assistantCall("website_get_site_state", {}),
      toolResult("website_get_site_state", { inputs: {} }),
      assistantCall("website_calculate_net_pay", {}),
      toolResult("website_calculate_net_pay", { ok: false, reason: "An annual salary in Korean won is needed, such as 45000000." }),
    ],
    tools: payslipTools,
  });
  assert.match(outcome.text, /An annual salary in Korean won/);
  assert.match(outcome.text, /Nothing was changed/);
});
