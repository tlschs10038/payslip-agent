// The actions this site shares with other agent sites, through its action bridge.
//
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// What is shared here is the calculation itself, not anything about a visitor: the same
// engine, the same published rulebook. Any agent site may call it, which is the point —
// another site can show Korean take-home pay without copying our rules.

import { compareOffers, monthlyBreakdown } from "../js/payroll.js";
import { rulebook } from "../js/rules-2026.js";

class BridgeActions {
  /**
   * Every site on the web may run these reads: they return the rulebook and arithmetic on
   * numbers the caller supplies, and nothing about a visitor or this page.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.rulebookAction());
    actions.register(BridgeActions.calculateAction());
    actions.register(BridgeActions.compareAction());
  }

  /** The published rulebook. */
  static rulebookAction() {
    return {
      name: "get_payroll_rules",
      description:
        "Read Payslip Agent's published rulebook: employee contribution rates, the pension base, income tax brackets, the earned income deduction and tax credit, what the model leaves out, and the sources. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => rulebook(),
    };
  }

  /** Take-home pay for one salary, worked out by the same engine this site uses. */
  static calculateAction() {
    return {
      name: "calculate_net_pay",
      description:
        "Work out monthly and yearly take-home pay for one yearly salary in Korean won, with income tax, local income tax, the national pension, health insurance, long-term care and employment insurance, using Payslip Agent's published rulebook. Returns the breakdown and the effective deduction rate. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["annualSalary"],
        properties: {
          annualSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "Yearly salary in Korean won before tax." },
          monthlyNonTaxable: { type: "integer", minimum: 0, maximum: 1000000, description: "Tax-free meal allowance a month in won." },
          dependents: { type: "integer", minimum: 0, maximum: 10, description: "People claimed besides the worker." },
        },
      },
      execute: (args) => monthlyBreakdown(args),
    };
  }

  /** Two salaries compared after tax. */
  static compareAction() {
    return {
      name: "compare_offers",
      description:
        "Compare two yearly salaries in Korean won after tax and the four insurances, using Payslip Agent's rulebook. Returns both take-home figures, the monthly and yearly difference and its percentage. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["currentSalary", "offerSalary"],
        properties: {
          currentSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "Current yearly salary in won." },
          offerSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "Offered yearly salary in won." },
          monthlyNonTaxable: { type: "integer", minimum: 0, maximum: 1000000, description: "Tax-free meal allowance a month in won, applied to both." },
          dependents: { type: "integer", minimum: 0, maximum: 10, description: "People claimed besides the worker, applied to both." },
        },
      },
      execute: (args) => compareOffers(args),
    };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
