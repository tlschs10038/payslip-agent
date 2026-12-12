// site-actions.js — this website's operations, registered with the agent runtime.
//
// agent-manifest.json loads this module through "actions.module"; only the names in
// "actions.agentTools" become model tools, called website_<name>. Each one wraps a method
// of the page object in js/app.js, so the assistant and the page's own buttons run the
// same code and follow the same rules. No business rule lives in this file.
//
// The free functions at the bottom take no page object, so the partner bridge
// (bridge/bridge-actions.js) shares the same code with other agent sites.

import { App } from "./js/app.js";
import { compareOffers, monthlyBreakdown } from "./js/payroll.js";
import { rulebook } from "./js/rules-2026.js";

class SiteActions {
  /**
   * Register this site's actions.
   *
   * :param actions: The runtime registry facade with register(definition).
   */
  static registerActions(actions) {
    actions.register(SiteActions.stateAction());
    actions.register(SiteActions.rulebookAction());
    actions.register(SiteActions.calculateAction());
    actions.register(SiteActions.compareAction());
    actions.register(SiteActions.fillAction());
  }

  /** The page's own state: what the visitor typed and what is on screen. */
  static stateAction() {
    return {
      name: "get_site_state",
      description:
        "Read what is on this page right now: the salary, meal allowance and dependents in the calculator, the last result, today's date and the rules version. Call it before answering a question that refers to what the visitor sees, and again in each turn that needs it: the visitor can also edit the form.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  /** The published rulebook: every rate and bracket the engine applies. */
  static rulebookAction() {
    return {
      name: "get_payroll_rules",
      description:
        "Read the rulebook this site's payroll engine applies: the employee contribution rates, the pension base, the income tax brackets, the earned income deduction and tax credit, what the model does not include, and the sources. Call it when a visitor asks how a figure was worked out, what rate applies, or what the estimate assumes.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getRulebook(),
    };
  }

  /** Take-home pay for one salary. */
  static calculateAction() {
    return {
      name: "calculate_net_pay",
      description:
        "Work out monthly take-home pay for one annual salary in Korean won: income tax and local income tax (estimated from the annual tax), national pension, health insurance, long-term care and employment insurance, with the tax-free meal allowance applied. Returns the breakdown, the net monthly and yearly amounts and the effective deduction rate. It changes nothing on the page. Use the visitor's numbers, or the page's own values when the visitor refers to them.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["annualSalary"],
        properties: {
          annualSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "Yearly salary in Korean won before tax, such as 45000000." },
          monthlyNonTaxable: { type: "integer", minimum: 0, maximum: 1000000, description: "Tax-free meal allowance a month in won. The site caps the tax-free part at 200,000. Leave out when the visitor did not say." },
          dependents: { type: "integer", minimum: 0, maximum: 10, description: "People claimed besides the visitor, such as a spouse or children. Leave out when the visitor did not say." },
        },
      },
      execute: (args) => App.page.previewPay(args),
    };
  }

  /** Two salaries compared after tax. */
  static compareAction() {
    return {
      name: "compare_offers",
      description:
        "Compare two yearly salaries after tax and the four insurances: monthly and yearly take-home for each, the difference, and its percentage of the current take-home. Both salaries use the same meal allowance and dependents. Call it for a job offer, a raise or any 'what if I earned X' question, and give both amounts. It changes nothing on the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["currentSalary", "offerSalary"],
        properties: {
          currentSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "The visitor's current yearly salary in won." },
          offerSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "The offered yearly salary in won." },
          monthlyNonTaxable: { type: "integer", minimum: 0, maximum: 1000000, description: "Tax-free meal allowance a month in won, applied to both. Leave out when the visitor did not say." },
          dependents: { type: "integer", minimum: 0, maximum: 10, description: "People claimed besides the visitor, applied to both." },
        },
      },
      execute: (args) => App.page.previewOffer(args),
    };
  }

  /** Put a calculation on the visible page. */
  static fillAction() {
    return {
      name: "fill_calculator",
      description:
        "Put these numbers into the calculator on the page and show the result panel, so the visitor can see and edit them. Call it only when the visitor asks for the figures on the page, such as 'show me' or 'put that in the calculator'. It changes the form and the result panel, which the visitor can undo by editing or pressing Reset. Returns what the page now shows.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["annualSalary"],
        properties: {
          annualSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "Yearly salary in won to put in the form." },
          monthlyNonTaxable: { type: "integer", minimum: 0, maximum: 1000000, description: "Tax-free meal allowance a month in won." },
          dependents: { type: "integer", minimum: 0, maximum: 10, description: "People claimed besides the visitor." },
          offerSalary: { type: "integer", minimum: 1200000, maximum: 2000000000, description: "Yearly salary in won for the offer field. Leave out to clear it." },
        },
      },
      execute: (args) => App.page.applyInputs(args),
    };
  }
}

// The pure operations the partner bridge shares. No page, no DOM: a bridge frame has none.
export const bridgeOperations = {
  /** The rulebook, as published. */
  rulebook: () => rulebook(),
  /** Take-home pay for one salary. */
  calculate: (args) => monthlyBreakdown(args),
  /** Two salaries compared. */
  compare: (args) => compareOffers(args),
};

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
