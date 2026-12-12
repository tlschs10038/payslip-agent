// benefits-page.js — the Benefits Agent site's page object.
//
// The page's own form and the agent's tools call these same methods. Pure engine in
// js/benefits.js and js/benefit-rules.js; this file only holds state and draws results.

import { checkEligibility, compareAtSalaries, rulebook } from "./benefits.js";

/**
 * Read a number a visitor may have typed with separators.
 *
 * :param text: The input's text.
 * :return: The number, or NaN.
 */
export function parseAmount(text) {
  if (typeof text === "number") return text;
  const cleaned = String(text ?? "").replace(/[^\d.-]/g, "");
  return cleaned ? Number(cleaned) : NaN;
}

export class BenefitsPage {
  constructor() {
    this.version = 0;
    this.lastResult = null;
  }

  today() {
    const now = new Date();
    return {
      iso: now.toISOString().slice(0, 10),
      readable: now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    };
  }

  getState() {
    return {
      today: this.today(),
      rulesVersion: rulebook().rulesVersion,
      currency: "KRW",
      profile: this.readForm(),
      lastResult: this.lastResult,
      version: this.version,
      scope: "Benefit eligibility from the profile fields on this page: age, yearly income, household type, children under 18, monthly rent, home ownership and employer type.",
    };
  }

  getRulebook() {
    return rulebook();
  }

  previewCheck(args = {}) {
    return checkEligibility(args);
  }

  previewComparison(args = {}) {
    return compareAtSalaries(args);
  }

  /**
   * Read the visitor's profile from the form.
   *
   * :return: The profile as numbers and choices.
   */
  readForm() {
    if (typeof document === "undefined") return {};
    const value = (id) => document.getElementById(id)?.value ?? "";
    const household = document.getElementById("householdType");
    return {
      age: parseAmount(value("age")),
      grossAnnual: parseAmount(value("grossAnnual")),
      householdType: household ? household.value : "single",
      children: parseAmount(value("children")) || 0,
      monthlyRent: parseAmount(value("monthlyRent")) || 0,
      ownsHome: document.getElementById("ownsHome")?.checked === true,
      employerSize: value("employerSize") || "unknown",
    };
  }

  /**
   * Check the form and show the result, as the page's own button does.
   *
   * :return: {ok: true, result} or the engine's refusal.
   */
  submitForm() {
    const outcome = checkEligibility(this.readForm());
    if (!outcome.ok) {
      this.showError(outcome.reason);
      return outcome;
    }
    this.clearError();
    this.version += 1;
    this.lastResult = outcome.result;
    this.render(outcome.result);
    return outcome;
  }

  showError(reason) {
    if (typeof document === "undefined") return;
    const node = document.getElementById("form-error");
    if (!node) return;
    node.textContent = reason;
    node.hidden = false;
  }

  clearError() {
    if (typeof document === "undefined") return;
    const node = document.getElementById("form-error");
    if (!node) return;
    node.textContent = "";
    node.hidden = true;
  }

  /**
   * Draw the scheme list for one profile.
   *
   * :param result: A checkEligibility result.
   * :return: Nothing.
   */
  render(result) {
    if (typeof document === "undefined") return;
    const list = document.getElementById("results-list");
    const summary = document.getElementById("results-summary");
    if (summary) {
      summary.textContent = result.likelyCount
        ? `${result.likelyCount} of ${result.results.length} schemes fit — about ₩${Math.round(result.estimatedAnnualTotal).toLocaleString("en-US")} a year in total, before the offices check the details.`
        : `None of the ${result.results.length} schemes in this rulebook fits this profile as entered.`;
    }
    if (!list) return;
    list.textContent = "";
    for (const entry of result.results) {
      const item = document.createElement("li");
      item.className = `scheme ${entry.status}`;
      const head = document.createElement("div");
      head.className = "scheme-head";
      const name = document.createElement("strong");
      name.textContent = `${entry.name} · ${entry.koreanName}`;
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = entry.status === "likely" ? "likely" : entry.status === "need_more_info" ? "need more" : "no";
      head.append(name, badge);
      const reason = document.createElement("p");
      reason.textContent = entry.reason;
      item.append(head, reason);
      if (entry.status === "likely") {
        const amount = document.createElement("p");
        amount.className = "scheme-amount";
        amount.textContent = `About ₩${Math.round(entry.estimate).toLocaleString("en-US")} a year (planning figure)`;
        item.append(amount);
      }
      const link = document.createElement("a");
      link.href = entry.officialPage;
      link.rel = "noopener";
      link.textContent = "Official page";
      item.append(link);
      list.append(item);
    }
  }
}

export class App {
  static page = new BenefitsPage();
}

if (typeof document !== "undefined") {
  const form = document.getElementById("benefit-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    App.page.submitForm();
  });
}
