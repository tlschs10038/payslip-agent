// site-actions.js — the Benefits Agent site's operations, registered with the runtime.
//
// Same pattern as the Payslip Agent: each action wraps a method of the page object, and
// the same pure engine functions are shared with the bridge so other agent sites can run
// them.

import { App } from "./js/benefits-page.js";
import { checkEligibility, compareAtSalaries, rulebook } from "./js/benefits.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.stateAction());
    actions.register(SiteActions.rulebookAction());
    actions.register(SiteActions.checkAction());
    actions.register(SiteActions.compareAction());
  }

  /** What the checker's form holds now. */
  static stateAction() {
    return {
      name: "get_benefit_state",
      description:
        "Read the profile in this page's checker: age, yearly income, household type, children under 18, monthly rent, home ownership and employer type, plus today's date and the rulebook version. Call it before answering a question that refers to what the visitor entered, and again in each turn that needs it: the visitor can also edit the form.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  /** The published rulebook. */
  static rulebookAction() {
    return {
      name: "get_benefit_rulebook",
      description:
        "Read the published rulebook: every scheme this site carries, what each pays, its conditions and its official page, with the rules version and the disclaimer. Call it when a visitor asks what is available, what a scheme requires, or how the site decides.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getRulebook(),
    };
  }

  /** Run every scheme against one profile. */
  static checkAction() {
    return {
      name: "check_eligibility",
      description:
        "Run every scheme in the rulebook against one household profile and return each one's status (likely, need_more_info, not_eligible), the site's reason, a planning estimate in won a year and the official page to check. Age and yearly income are required; the other fields sharpen the answer. Changes nothing on the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["age", "grossAnnual"],
        properties: {
          age: { type: "integer", minimum: 14, maximum: 100, description: "The person's age in years." },
          grossAnnual: { type: "integer", minimum: 0, maximum: 2000000000, description: "Yearly income in Korean won before tax." },
          householdType: { type: "string", enum: ["single", "one_earner_couple", "dual_income"], description: "single for one person living alone or a single earner on their own; one_earner_couple for a couple with one income; dual_income for two incomes." },
          children: { type: "integer", minimum: 0, maximum: 10, description: "Children under 18 in the household." },
          monthlyRent: { type: "integer", minimum: 0, maximum: 20000000, description: "Monthly rent in won. 0 when there is none." },
          ownsHome: { type: "boolean", description: "True when the household owns the home it lives in." },
          employerSize: { type: "string", enum: ["sme", "not_sme", "unknown"], description: "sme for a small or medium-sized company, not_sme for a large one, unknown when the visitor does not know." },
          assetsOver240M: { type: "boolean", description: "True when household assets exceed 240,000,000 KRW, false when they do not, left out when unknown." },
        },
      },
      execute: (args) => App.page.previewCheck(args),
    };
  }

  /** Compare the schemes at two salaries. */
  static compareAction() {
    return {
      name: "compare_benefits_at_salaries",
      description:
        "Compare the schemes at two yearly incomes, holding the rest of the profile fixed: which scheme is gained or lost between them and how the estimates move. Call it for a job offer or a raise. Changes nothing on the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["currentSalary", "offerSalary", "age"],
        properties: {
          currentSalary: { type: "integer", minimum: 0, maximum: 2000000000, description: "Current yearly income in won." },
          offerSalary: { type: "integer", minimum: 0, maximum: 2000000000, description: "Offered yearly income in won." },
          age: { type: "integer", minimum: 14, maximum: 100, description: "Age in years." },
          householdType: { type: "string", enum: ["single", "one_earner_couple", "dual_income"], description: "Household type." },
          children: { type: "integer", minimum: 0, maximum: 10, description: "Children under 18." },
          monthlyRent: { type: "integer", minimum: 0, maximum: 20000000, description: "Monthly rent in won." },
          ownsHome: { type: "boolean", description: "True when the household owns its home." },
          employerSize: { type: "string", enum: ["sme", "not_sme", "unknown"], description: "Employer type." },
          assetsOver240M: { type: "boolean", description: "True when household assets exceed 240,000,000 KRW." },
        },
      },
      execute: (args) => App.page.previewComparison(args),
    };
  }
}

/** The pure operations the bridge shares with calling agent sites. */
export const bridgeOperations = {
  rulebook: () => rulebook(),
  check: (args) => checkEligibility(args),
  compare: (args) => compareAtSalaries(args),
};

export const registerActions = SiteActions.registerActions;
