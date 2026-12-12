// The actions this site shares with the agent sites that call it.
//
// Everything shared here is the published rulebook and arithmetic over the caller's own
// numbers: no visitor's profile is stored, and any agent site may run them.

import { checkEligibility, compareAtSalaries } from "../js/benefits.js";
import { rulebook } from "../js/benefit-rules.js";

class BridgeActions {
  /** These reads return public rules only, so every agent site may call them. */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.rulebookAction());
    actions.register(BridgeActions.checkAction());
    actions.register(BridgeActions.compareAction());
  }

  static rulebookAction() {
    return {
      name: "get_benefit_rulebook",
      description:
        "Read Benefits Agent's published rulebook: every scheme it carries, what each pays, its conditions, its official page, the rules version and the disclaimer. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => rulebook(),
    };
  }

  static checkAction() {
    return {
      name: "check_eligibility",
      description:
        "Run every scheme in Benefits Agent's published rulebook against one household profile: age, yearly income, household type, children under 18, monthly rent, home ownership, employer type and assets. Returns each scheme's status, the reason, a planning estimate and the official page. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["age", "grossAnnual"],
        properties: {
          age: { type: "integer", minimum: 14, maximum: 100, description: "The person's age in years." },
          grossAnnual: { type: "integer", minimum: 0, maximum: 2000000000, description: "Yearly income in Korean won before tax." },
          householdType: { type: "string", enum: ["single", "one_earner_couple", "dual_income"], description: "Household type." },
          children: { type: "integer", minimum: 0, maximum: 10, description: "Children under 18 in the household." },
          monthlyRent: { type: "integer", minimum: 0, maximum: 20000000, description: "Monthly rent in won." },
          ownsHome: { type: "boolean", description: "True when the household owns its home." },
          employerSize: { type: "string", enum: ["sme", "not_sme", "unknown"], description: "Employer type." },
          assetsOver240M: { type: "boolean", description: "True when household assets exceed 240,000,000 KRW." },
        },
      },
      execute: (args) => checkEligibility(args),
    };
  }

  static compareAction() {
    return {
      name: "compare_benefits_at_salaries",
      description:
        "Compare Benefits Agent's schemes at two yearly incomes, holding the rest of the profile fixed: which scheme is gained or lost and how the estimates move. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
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
      execute: (args) => compareAtSalaries(args),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
