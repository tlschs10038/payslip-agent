// deterministic-router.js — the inference engine this site ships instead of a paid model.
//
// The Open Agentic Web profile makes inference pluggable: a site may fund a router, a
// visitor may bring a key, and a browser-local engine may take its place. This file is
// that engine. It speaks the OpenAI chat-completions protocol to the runtime, but the
// "model" behind it is a published decision program: it reads the request, chooses the
// tools the runtime offered it, and then writes the answer out of the tool receipts.
//
// What that buys a visitor: the chat works with no key, no account and no cost, and a
// figure in an answer can only come from a tool result. What it costs: the program
// understands the questions in `INTENTS`, not arbitrary ones — say so, and let the visitor
// add their own model key for everything else.
//
// Self-contained on purpose (no imports), so the benefits site runs the same copy.

import { extractAmounts, readBenefitSlots, readPaySlots } from "./parse.js";

export const ROUTER_URL = "https://router.payslip-agent.local/v1";
export const ROUTER_MODEL = "payslip-router-2026.1";

const INTENTS = [
  { id: "decline", test: /(?:file|prepare|submit|settle|fill in).{0,30}(?:tax|신고|settlement|return)|종합소득세|세금\s*신고|invest\s+my|투자\s*해|대출\s*알아|severance|퇴직금\s*계산|real estate|법률\s*자문/i },
  { id: "benefits", test: /지원금|혜택|장려금|감면|공제\s*받|받을 수 있|자격|대상인지|benefit|eligible|eligibility|credit|allowance|qualify|scheme/i },
  { id: "rules", test: /요율|rate|rulebook|규칙|어떻게\s*계산|how (?:is|do you)|assumption|가정|4대보험|insurances?|bracket|세율|why/i },
  { id: "compare", test: /이직|옮기|오퍼|제안|연봉\s*인상|offer|switch(?:ing)? (?:job|to)|new job|moving to|raise|compare|versus|\bvs\b|difference between/i },
  { id: "show", test: /(?:show|put|fill|enter|apply|set).{0,45}(?:page|calculator|form)|계산기|페이지|보여\s*줘/i },
  { id: "pay", test: /실수령|월급|연봉|세후|take[\s-]?home|net pay|after tax|salary|pay|급여|월 수령|얼마/i },
];

/**
 * Turn one chat-completions request into the next step of the conversation: tool calls, or
 * a final answer written from the tool results already in the messages.
 *
 * :param options.messages: OpenAI-format messages the runtime sent.
 * :param options.tools: The tools the runtime offered this agent.
 * :return: {toolCalls: [{name, arguments}], text, decision} — one of text or toolCalls is set.
 */
export function decide({ messages = [], tools = [] } = {}) {
  const toolNames = tools.map((tool) => tool?.function?.name).filter(Boolean);
  const has = (name) => toolNames.includes(name);
  const userTexts = messages.filter((m) => m?.role === "user").map((m) => asText(m.content));
  const lastUser = userTexts[userTexts.length - 1] || "";
  const conversation = userTexts.join(" \n ");
  const results = toolResults(messages);
  const ran = (name) => results.some((result) => result.name === name);
  const resultOf = (name) => results.find((result) => result.name === name);

  const intent = INTENTS.find((entry) => entry.test.test(lastUser))?.id || (/(?:얼마|how much)/.test(lastUser) ? "pay" : "unknown");
  const peerTool = toolNames.find((name) => !name.startsWith("website_") && !name.startsWith("render_"));

  if (has("website_calculate_net_pay")) {
    const earlier = userTexts.slice(0, -1).join(" \n ");
    return planPayslip({ intent, lastUser, earlier, results, ran, resultOf, has, peerTool, toolNames });
  }
  if (has("website_check_eligibility")) {
    return planBenefits({ intent, lastUser, conversation, results, ran, resultOf, has });
  }
  return {
    text: "I can only work with the tools this page gave me, and it gave me none. Try the calculator on the page.",
    decision: { rule: "no_tools", intent },
  };
}

/* ------------------------------------------------------------------ payslip site */

function planPayslip({ intent, lastUser, earlier = "", results, ran, resultOf, has, peerTool }) {
  const stateResult = firstResultJson(resultOf("website_get_site_state"));
  const pageInputs = stateResult?.inputs || {};

  // This message decides what the visitor wants; earlier turns and the page only supply
  // values it leaves out. Otherwise one mention of an offer turns every later question
  // into a comparison.
  const carried = readPaySlots(earlier, {});
  const slots = readPaySlots(lastUser, {
    annualSalary: carried.annualSalary,
    dependents: carried.dependents,
    monthlyNonTaxable: carried.monthlyNonTaxable,
  });
  const wantsBenefits = intent === "benefits" || /지원금|혜택|benefit/i.test(lastUser);
  const comparing = slots.wantsOffer || (intent === "compare" && !!slots.offerSalary);
  // A question that names both an offer and benefits needs both receipts, so it is planned
  // as a comparison that also asks the partner site.
  const effective = comparing ? "compare" : intent;
  const fallback = {
    annualSalary: slots.annualSalary ?? pageInputs.annualSalary ?? undefined,
    currentSalary: slots.currentSalary ?? pageInputs.annualSalary ?? undefined,
    offerSalary: slots.offerSalary ?? pageInputs.offerSalary ?? undefined,
    monthlyNonTaxable: slots.monthlyNonTaxable ?? pageInputs.monthlyNonTaxable ?? undefined,
    dependents: slots.dependents ?? pageInputs.dependents ?? undefined,
  };

  if (effective === "rules") {
    if (!ran("website_get_payroll_rules")) {
      return { toolCalls: [{ name: "website_get_payroll_rules", arguments: {} }], decision: { rule: "rules.read", intent } };
    }
    return { text: answerRules(firstResultJson(resultOf("website_get_payroll_rules"))), decision: { rule: "rules.answer", intent } };
  }

  if (effective === "decline") {
    return { text: declineAnswer(lastUser), decision: { rule: "decline", intent } };
  }

  // Nothing has been read yet: read the page so the sentence can borrow what the visitor
  // already typed, and so the answer can name what is on screen.
  if (!stateResult && !ran("website_get_site_state")) {
    return { toolCalls: [{ name: "website_get_site_state", arguments: {} }], decision: { rule: "state.read", intent } };
  }

  const currentSalary = fallback.currentSalary || fallback.annualSalary;

  if (effective === "benefits" && !slots.annualSalary && !currentSalary && !fallback.offerSalary) {
    return {
      text: "I can check benefits, but I need a yearly income first — yours, or the offer's. For example: “age 26, 48 million a year, rent 600,000, do I qualify for anything?”",
      decision: { rule: "benefits.needs_income", intent },
    };
  }

  if (effective === "benefits" && peerTool) {
    if (!ran(peerTool)) {
      const profile = readBenefitSlots(lastUser, {});
      const income = profile.grossAnnual || currentSalary || slots.annualSalary;
      const request = benefitRequest({ profile, income, offerIncome: undefined });
      return {
        toolCalls: [{ name: peerTool, arguments: { request } }],
        decision: { rule: "benefits.peer", intent, request },
      };
    }
    return { text: answerPeerOnly(resultOf(peerTool)).text, decision: { rule: "benefits.peer_answer", intent } };
  }

  if (effective === "benefits") {
    return {
      text: "This page's own tools price a salary; benefit questions go to the Benefits Agent site, which is not reachable from here right now. Its page still works: /benefits/.",
      decision: { rule: "benefits.no_peer", intent },
    };
  }

  if (comparing) {
    if (!currentSalary || !fallback.offerSalary) {
      const missing = !currentSalary ? "your current annual salary" : "the offer's annual salary";
      return {
        text: `To compare, I need ${missing}. The page has ${pageInputs.annualSalary ? fmtWon(pageInputs.annualSalary) : "no salary"} in the calculator — tell me both and I will work out the difference.`,
        decision: { rule: "compare.needs_inputs", intent, slots: { currentSalary, offerSalary: fallback.offerSalary } },
      };
    }
    const plan = [];
    if (!ran("website_compare_offers")) {
      plan.push({
        name: "website_compare_offers",
        arguments: {
          currentSalary,
          offerSalary: fallback.offerSalary,
          monthlyNonTaxable: fallback.monthlyNonTaxable,
          dependents: fallback.dependents,
        },
      });
    }
    if (wantsBenefits && peerTool && !ran(peerTool) && readBenefitSlots(lastUser, {}).age !== undefined) {
      const profile = readBenefitSlots(lastUser, {});
      plan.push({
        name: peerTool,
        arguments: {
          request: benefitRequest({ profile, income: currentSalary, offerIncome: fallback.offerSalary }),
        },
      });
    }
    if (plan.length) {
      return { toolCalls: plan, decision: { rule: "compare.plan", intent, tools: plan.map((call) => call.name) } };
    }
    const compared = firstResultJson(resultOf("website_compare_offers"));
    if (!compared || compared.ok === false) {
      return { text: refusalText(compared), decision: { rule: "compare.refused", intent } };
    }
    const profile = readBenefitSlots(lastUser, {});
    const benefitsReady = profile.age !== undefined;
    const peerAnswer = wantsBenefits && peerTool && benefitsReady ? answerPeerOnly(resultOf(peerTool), { compact: true }) : null;
    if (intent === "show" && has("website_fill_calculator") && !ran("website_fill_calculator")) {
      return {
        toolCalls: [{
          name: "website_fill_calculator",
          arguments: { annualSalary: currentSalary, offerSalary: fallback.offerSalary, monthlyNonTaxable: fallback.monthlyNonTaxable, dependents: fallback.dependents },
        }],
        decision: { rule: "compare.fill", intent },
      };
    }
    const benefitsPrompt = wantsBenefits && peerTool && !benefitsReady
      ? "For benefits I need your age, and your household and monthly rent if they apply — say them and I will ask the Benefits Agent."
      : "";
    return { text: answerCompare(compared, peerAnswer, benefitsPrompt), decision: { rule: "compare.answer", intent, peer: !!peerAnswer } };
  }

  // A plain pay question.
  const salary = slots.annualSalary || currentSalary;
  if (!salary) {
    return {
      text: "Give me a yearly salary in Korean won and I will work out what lands in your account — for example “45 million a year” or “연봉 4500만원”.",
      decision: { rule: "pay.needs_salary", intent },
    };
  }
  if (!ran("website_calculate_net_pay")) {
    return {
      toolCalls: [{
        name: "website_calculate_net_pay",
        arguments: { annualSalary: salary, monthlyNonTaxable: fallback.monthlyNonTaxable, dependents: fallback.dependents },
      }],
      decision: { rule: "pay.calculate", intent, slots: { annualSalary: salary } },
    };
  }
  const pay = firstResultJson(resultOf("website_calculate_net_pay"));
  if (!pay || pay.ok === false) {
    return { text: refusalText(pay), decision: { rule: "pay.refused", intent } };
  }
  if (intent === "show" && has("website_fill_calculator") && !ran("website_fill_calculator")) {
    return {
      toolCalls: [{
        name: "website_fill_calculator",
        arguments: { annualSalary: salary, monthlyNonTaxable: fallback.monthlyNonTaxable, dependents: fallback.dependents },
      }],
      decision: { rule: "pay.fill", intent },
    };
  }
  return { text: answerPay(pay, { showedOnPage: intent === "show" }), decision: { rule: "pay.answer", intent } };
}

function answerPay(result, { showedOnPage = false } = {}) {
  const d = result.deductions;
  const lines = [
    `${fmtKrw(result.netMonthly)} a month after tax and the four insurances, from ${fmtKrw(result.grossMonthly)} gross — ${fmtKrw(result.netAnnual)} over twelve months.`,
    "",
    "Each month:",
    `· Gross pay ${fmtKrw(result.grossMonthly)}`,
    `· National pension (4.75%) −${fmtKrw(d.nationalPension)}`,
    `· Health insurance (3.595%) −${fmtKrw(d.healthInsurance)}`,
    `· Long-term care (13.14% of health) −${fmtKrw(d.longTermCare)}`,
    `· Employment insurance (0.9%) −${fmtKrw(d.employmentInsurance)}`,
    `· Income tax, estimated −${fmtKrw(d.incomeTax)}`,
    `· Local income tax (10%) −${fmtKrw(d.localIncomeTax)}`,
    `= Take-home ${fmtKrw(result.netMonthly)}`,
    "",
    `Deductions total ${fmtKrw(result.totalDeductions)}, ${fmtPct(result.effectiveDeductionRate)} of gross pay.`,
    "",
    `Worked out by this site's payroll engine, rules ${result.rulesVersion}. ${result.notes[0]} Ask “what does the rulebook assume?” for the rest.`,
  ];
  if (showedOnPage) lines.push("", "I put these figures in the calculator below, so you can change one and watch the result move.");
  return lines.join("\n");
}

function answerCompare(comparison, peerFinding, benefitsPrompt = "") {
  const c = comparison.current;
  const o = comparison.offer;
  const up = comparison.monthlyDelta >= 0;
  const lines = [
    `The offer is worth ${up ? "+" : "−"}${fmtKrw(Math.abs(comparison.monthlyDelta))} a month after tax and insurance — ${up ? "more" : "less"} by ${fmtKrw(Math.abs(comparison.annualDelta))} a year, ${fmtPct(Math.abs(comparison.monthlyDeltaPercent))} of today's take-home.`,
    "",
    `Now (${fmtKrw(c.inputs.annualSalary)}): ${fmtKrw(c.netMonthly)} a month.`,
    `Offer (${fmtKrw(o.inputs.annualSalary)}): ${fmtKrw(o.netMonthly)} a month.`,
    `Gross pay ${comparison.grossMonthlyDelta >= 0 ? "rises" : "falls"} by ${fmtKrw(Math.abs(comparison.grossMonthlyDelta))} a month; deductions ${o.totalDeductions - c.totalDeductions >= 0 ? "rise" : "fall"} by ${fmtKrw(Math.abs(o.totalDeductions - c.totalDeductions))}.`,
    "",
    comparison.assumptions,
    "",
    `Rules ${comparison.rulesVersion}. The monthly withholding is the annual figure divided by twelve, so the year-end settlement can move it.`,
  ];
  if (peerFinding) {
    lines.push(
      "",
      peerFinding.state === "answered"
        ? "What the Benefits Agent site answered — its network ran here, in your browser after your approval:"
        : "About the Benefits Agent:",
      "",
      peerFinding.text,
    );
  }
  if (benefitsPrompt) {
    lines.push("", benefitsPrompt);
  }
  return lines.join("\n");
}

function benefitRequest({ profile, income, offerIncome }) {
  const parts = [];
  if (profile.age !== undefined) parts.push(`age ${profile.age}`);
  parts.push(profile.householdType === "dual_income" ? "two earners" : profile.householdType === "one_earner_couple" ? "one-earner couple" : "single household");
  if (profile.children) parts.push(`${profile.children} child(ren) under 18`);
  if (profile.monthlyRent) parts.push(`rent ${Math.round(profile.monthlyRent)} KRW a month`);
  if (profile.employerSize === "sme") parts.push("SME employer");
  if (profile.employerSize === "not_sme") parts.push("large employer");
  parts.push(`no home`);
  const incomes = offerIncome ? [`income ${Math.round(income)}`, `offer ${Math.round(offerIncome)}`] : [`income ${Math.round(income)}`];
  return `Which benefits fit: ${parts.join(", ")}, ${incomes.join(" and ")} KRW a year?`.slice(0, 139);
}

function answerPeerOnly(result, { compact = false } = {}) {
  const text = peerText(result);
  if (!text) {
    return {
      state: "empty",
      text: "The Benefits Agent did not answer this time. Its page can check the schemes directly: /benefits/.",
    };
  }
  const finding = peerFinding(text);
  if (compact || finding.state !== "answered") return finding;
  return {
    ...finding,
    text: `${finding.text}\n\nThat answer came from another agent site, after your approval, running in this browser. Its rulebook is its own file: /benefits/agent-manifest.json.`,
  };
}

/**
 * Tells a partner's answer apart from the three ways a call ends without one, so the chat says
 * what happened in its own words instead of repeating the runtime's note to the model.
 *
 * :param text: The partner tool's text from peerText().
 * :return: {state, text}, with state "answered", "declined", "skipped" or "error".
 */
function peerFinding(text) {
  const declined = /^The user declined to contact ([^\s]+)/.exec(text);
  if (declined) {
    const host = declined[1].replace(/\.$/, "");
    return {
      state: "declined",
      text: `You declined the contact, so ${host} was not called and nothing was sent. The figures above are this site's own. The Benefits Agent's page checks the same five schemes: /benefits/.`,
    };
  }
  if (/^Skipped\b/.test(text)) {
    return {
      state: "skipped",
      text: "The Benefits Agent call was skipped this turn, so nothing was sent to it. Its page checks the schemes directly: /benefits/.",
    };
  }
  if (/^Error from/.test(text)) {
    return {
      state: "error",
      text: "The Benefits Agent could not be reached this turn, so no finding came back from it. Its page still checks the five schemes: /benefits/.",
    };
  }
  return { state: "answered", text };
}

function answerRules(book) {
  if (!book) {
    return "I could not read the rulebook this time.";
  }
  const rates = book.employeeContributionRates || {};
  const lines = [
    `Rules ${book.rulesVersion} (as of ${book.asOf}) — the employee's side of a Korean salary:`,
    "",
    `- National pension ${rates.nationalPension} of the pension base (${fmtWon(book.pensionBaseMonthly?.min)}–${fmtWon(book.pensionBaseMonthly?.max)} a month)`,
    `- Health insurance ${rates.healthInsurance}`,
    `- Long-term care ${rates.longTermCare}`,
    `- Employment insurance ${rates.employmentInsurance}`,
    `- Income tax: ${(book.incomeTaxBrackets || []).slice(0, 3).map((b) => `${b.rate} up to ${b.upTo === "above" ? "any income" : fmtWon(b.upTo)}`).join(", ")} …`,
    `- Local income tax ${book.localIncomeTax}`,
    "",
    "What the model does not do:",
    ...(book.notModelled || []).slice(0, 3).map((line) => `- ${line}`),
    "",
    book.disclaimer || "",
  ];
  return lines.join("\n");
}

function declineAnswer(text) {
  const what = /세금|tax/i.test(text) ? "file or settle your taxes" : /invest|투자/i.test(text) ? "invest your money" : /loan|대출/i.test(text) ? "arrange a loan" : "do that";
  return [
    `I can't ${what} — this site only has its own payroll engine and no access to the tax office, a bank or your accounts.`,
    "",
    "What it can do: work out take-home pay from a salary, compare two offers after tax, and read the rulebook it uses. For a tax filing, use 홈택스 (hometax.go.kr); the site's sources list is on the page.",
  ].join("\n");
}

/* ------------------------------------------------------------------ benefits site */

function planBenefits({ intent, lastUser, conversation, results, ran, resultOf, has }) {
  if (intent === "rules" && !/eligible|자격|받을/i.test(lastUser)) {
    if (!ran("website_get_benefit_rulebook")) {
      return { toolCalls: [{ name: "website_get_benefit_rulebook", arguments: {} }], decision: { rule: "benefits.rules.read", intent } };
    }
    const book = firstResultJson(resultOf("website_get_benefit_rulebook"));
    return { text: answerBenefitRules(book), decision: { rule: "benefits.rules.answer", intent } };
  }
  if (intent === "decline") {
    return { text: declineAnswer(lastUser), decision: { rule: "decline", intent } };
  }
  const stateResult = firstResultJson(resultOf("website_get_benefit_state"));
  if (!stateResult && !ran("website_get_benefit_state")) {
    return { toolCalls: [{ name: "website_get_benefit_state", arguments: {} }], decision: { rule: "benefits.state.read", intent } };
  }
  const page = Object.fromEntries(
    Object.entries(stateResult?.profile || {}).filter(([, value]) => value !== undefined && value !== null && value !== "" && !(typeof value === "number" && Number.isNaN(value))),
  );
  const slots = readBenefitSlots(conversation, page);
  if (slots.missing.length) {
    const missingText = slots.missing.includes("age") ? "your age" : "a yearly income in Korean won";
    return {
      text: `I need ${missingText} to check the schemes against their limits. For example: “I'm 26, 48 million a year, rent 600,000 a month, single household.”`,
      decision: { rule: "benefits.needs_profile", intent, missing: slots.missing },
    };
  }
  const wantsCompare = /offer|제안|이직|두 연봉|both|raise/i.test(lastUser) && extractAmounts(lastUser).length >= 2;
  if (wantsCompare && has("website_compare_benefits_at_salaries") && !ran("website_compare_benefits_at_salaries")) {
    const incomes = extractAmounts(lastUser).map((entry) => entry.amount).filter((amount) => amount !== slots.monthlyRent);
    const currentSalary = slots.grossAnnual || incomes[0];
    const offerSalary = slots.offerAnnual || incomes.find((amount) => amount !== currentSalary);
    if (currentSalary && offerSalary) {
      // The comparison action takes the two salaries, not a single income.
      const { grossAnnual, ...rest } = profileArgs(slots);
      return {
        toolCalls: [{
          name: "website_compare_benefits_at_salaries",
          arguments: { ...rest, currentSalary, offerSalary },
        }],
        decision: { rule: "benefits.compare", intent },
      };
    }
  }
  if (!ran("website_check_eligibility")) {
    return {
      toolCalls: [{ name: "website_check_eligibility", arguments: profileArgs(slots) }],
      decision: { rule: "benefits.check", intent, profile: profileArgs(slots) },
    };
  }
  const compared = firstResultJson(resultOf("website_compare_benefits_at_salaries"));
  if (compared) {
    if (compared.ok === false) {
      return { text: refusalText(compared), decision: { rule: "benefits.compare_refused", intent } };
    }
    return { text: answerBenefitComparison(compared), decision: { rule: "benefits.compare_answer", intent } };
  }
  const checked = firstResultJson(resultOf("website_check_eligibility"));
  if (!checked || checked.ok === false) {
    return { text: refusalText(checked), decision: { rule: "benefits.refused", intent } };
  }
  return { text: answerBenefits(checked), decision: { rule: "benefits.answer", intent } };
}

function answerBenefitComparison(result) {
  const lines = [
    result.changes.length
      ? `Between ${fmtKrw(result.current.profile.grossAnnual)} and ${fmtKrw(result.offer.profile.grossAnnual)} a year, ${result.changes.length === 1 ? "one scheme moves" : `${result.changes.length} schemes move`} for an age-${result.current.profile.age} household.`
      : `Between ${fmtKrw(result.current.profile.grossAnnual)} and ${fmtKrw(result.offer.profile.grossAnnual)} a year, no scheme in this rulebook changes for an age-${result.current.profile.age} household.`,
    "",
    ...result.changes.map((entry) => `· ${entry.name}: ${entry.before} (${fmtKrw(entry.beforeEstimate)}) → ${entry.after} (${fmtKrw(entry.afterEstimate)})`),
    ...(result.changes.length ? [""] : []),
    ...(result.gained.length ? [`Gained: ${result.gained.join(", ")}.`] : []),
    ...(result.lost.length ? [`Lost: ${result.lost.join(", ")}.`] : []),
    ...(result.changes.length ? [] : ["No scheme is gained or lost at the higher income."]),
    "",
    `Rulebook ${result.rulesVersion}. ${result.disclaimer}`,
  ];
  return lines.join("\n");
}

function profileArgs(slots) {
  const args = {
    age: slots.age,
    grossAnnual: slots.grossAnnual,
    householdType: slots.householdType || "single",
    children: slots.children || 0,
    monthlyRent: slots.monthlyRent || 0,
  };
  if (slots.ownsHome !== undefined) args.ownsHome = slots.ownsHome;
  if (slots.employerSize) args.employerSize = slots.employerSize;
  if (slots.assetsOver240M !== undefined) args.assetsOver240M = slots.assetsOver240M;
  return args;
}

function answerBenefits(result) {
  const marks = { likely: "fits", need_more_info: "needs one more detail", not_eligible: "no" };
  const lines = [
    `${result.likelyCount} of ${result.results.length} schemes in this site's rulebook fit an age-${result.profile.age} household on ${fmtKrw(result.profile.grossAnnual)} a year.`,
    "",
    ...result.results.map((entry) => {
      const amount = entry.status === "likely" ? ` — about ${fmtKrw(entry.estimate)} a year` : "";
      return `· ${entry.name} (${entry.koreanName}): ${marks[entry.status] || entry.status}${amount}`;
    }),
    "",
    ...result.results
      .filter((entry) => entry.status === "likely" || entry.status === "need_more_info")
      .map((entry) => `— ${entry.name}: ${entry.reason}`),
    "",
    `Rulebook ${result.rulesVersion}. ${result.disclaimer}`,
  ];
  return lines.join("\n");
}

function answerBenefitRules(book) {
  if (!book) return "I could not read the benefits rulebook this time.";
  return [
    `Rulebook ${book.rulesVersion} (as of ${book.asOf}) carries ${book.schemes.length} schemes:`,
    "",
    ...book.schemes.map((scheme) => `- **${scheme.name}** (${scheme.koreanName}) — ${scheme.pays}`),
    "",
    book.disclaimer || "",
  ].join("\n");
}

/* ------------------------------------------------------------------ helpers */

/**
 * The tool results that arrived after the visitor's last message: the receipts this turn.
 *
 * :param messages: OpenAI-format messages.
 * :return: A list of {name, content, json}.
 */
function toolResults(messages) {
  // Only this turn's receipts: a result from an earlier turn is stale, and treating it as
  // "already ran" would answer a new question with the old numbers.
  let start = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") {
      start = index + 1;
      break;
    }
  }
  const out = [];
  for (const message of messages.slice(start)) {
    if (message?.role === "tool") {
      out.push({ name: message.name || "", content: asText(message.content), json: safeJson(message.content) });
    }
  }
  return out;
}

/**
 * The payload of a runtime tool receipt: {status, result} is unwrapped to result.
 *
 * :param entry: One entry from toolResults().
 * :return: The JSON object, or null.
 */
function firstResultJson(entry) {
  if (!entry) return null;
  let payload = entry.json;
  if (!payload) return null;
  if (payload.status === "succeeded" && payload.result !== undefined) payload = payload.result;
  // A site action returns {ok, result}; the composer wants the result.
  if (payload && payload.ok === true && payload.result !== undefined) return payload.result;
  return payload;
}

/**
 * The text a peer network answered with, from a runtime receipt.
 *
 * :param entry: The peer tool's entry from toolResults().
 * :return: The answer text, or "".
 */
function peerText(entry) {
  if (!entry) return "";
  const json = entry.json;
  const payload = json?.result ?? json;
  if (typeof payload === "string") return payload;
  if (payload && typeof payload.text === "string") return payload.text;
  const raw = entry.content || "";
  const parsed = safeJson(raw);
  if (parsed?.result?.text) return parsed.result.text;
  if (/declined|Skipped|Error from/.test(raw)) return raw;
  return raw.length < 1200 ? raw : `${raw.slice(0, 1200)}…`;
}

function refusalText(payload) {
  const reason = payload?.reason || payload?.error || "The site refused that request.";
  return `${reason} Nothing was changed.`;
}

function asText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join(" ");
  }
  return content === undefined || content === null ? "" : String(content);
}

function safeJson(value) {
  if (typeof value === "object" && value !== null) return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

function fmtKrw(amount) {
  const value = Math.round(Number(amount) || 0);
  return `${value < 0 ? "−" : ""}₩${Math.abs(value).toLocaleString("en-US")}`;
}

function fmtWon(amount) {
  if (amount === null || amount === undefined) return "—";
  return `${Number(amount).toLocaleString("en-US")} KRW`;
}

function fmtPct(fraction) {
  return `${(Number(fraction || 0) * 100).toFixed(1)}%`;
}

/* ------------------------------------------------------------------ transport */

/**
 * Install the engine as the runtime's model endpoint. The runtime calls
 * `${baseUrl}/chat/completions` through `fetch`; this answers that call in the page.
 * Nothing leaves the browser in this mode.
 *
 * :param options.onDecision: Called with each decision, for the page's audit panel.
 * :return: {uninstall, calls} — the saved fetch, and every decision made.
 */
export function installDeterministicRouter({ onDecision } = {}) {
  if (typeof window === "undefined" || typeof window.fetch !== "function") {
    return { uninstall: () => {}, calls: [] };
  }
  const calls = [];
  const originalFetch = window.fetch.bind(window);
  const handler = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input?.url || "";
    if (!url.startsWith(ROUTER_URL)) {
      return originalFetch(input, init);
    }
    if (/\/models(?:\?|$)/.test(url)) {
      return jsonResponse({ object: "list", data: [{ id: ROUTER_MODEL, object: "model", owned_by: "payslip-agent" }] });
    }
    if (!/\/chat\/completions/.test(url)) {
      return jsonResponse({ error: { message: `The deterministic router has no ${url}.` } }, 404);
    }
    let body = {};
    try {
      body = JSON.parse(typeof init.body === "string" ? init.body : "{}");
    } catch {
      body = {};
    }
    let outcome;
    try {
      outcome = decide({ messages: body.messages || [], tools: body.tools || [] });
    } catch (error) {
      outcome = { text: `The deterministic router could not read this request: ${error?.message || error}`, decision: { rule: "error" } };
    }
    const record = { ...outcome.decision, at: new Date().toISOString(), toolCalls: (outcome.toolCalls || []).map((call) => call.name) };
    calls.push(record);
    try {
      onDecision?.(record);
    } catch {
      /* the panel is not worth failing a turn for */
    }
    return sseResponse(outcome);
  };
  window.fetch = handler;
  return {
    calls,
    uninstall() {
      window.fetch = originalFetch;
    },
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "X-Nsdeploy-LLM-Route": "deterministic" },
  });
}

/**
 * Answer one chat completion as a server-sent event stream: text deltas, or tool calls.
 *
 * :param outcome: A decide() result.
 * :return: The Response the runtime reads.
 */
function sseResponse(outcome) {
  const chunks = [];
  const first = { id: "chatcmpl-det", object: "chat.completion.chunk", model: ROUTER_MODEL, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] };
  chunks.push(first);
  if (outcome.toolCalls?.length) {
    outcome.toolCalls.forEach((call, index) => {
      chunks.push({
        id: "chatcmpl-det",
        object: "chat.completion.chunk",
        model: ROUTER_MODEL,
        choices: [{
          index: 0,
          delta: {
            tool_calls: [{
              index,
              id: `call_${index}_${call.name}`,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.arguments || {}) },
            }],
          },
          finish_reason: null,
        }],
      });
    });
    chunks.push({ id: "chatcmpl-det", object: "chat.completion.chunk", model: ROUTER_MODEL, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
  } else {
    const text = outcome.text || "";
    const pieces = text.match(/[\s\S]{1,220}/g) || [""];
    for (const piece of pieces) {
      chunks.push({ id: "chatcmpl-det", object: "chat.completion.chunk", model: ROUTER_MODEL, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] });
    }
    chunks.push({ id: "chatcmpl-det", object: "chat.completion.chunk", model: ROUTER_MODEL, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
  }
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "X-Nsdeploy-LLM-Route": "deterministic" },
  });
}
