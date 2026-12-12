// app.js — the page object.
//
// One object owns this page's state and its operations. The calculator's own buttons and
// the agent's tools call the same methods, so the chat and the page follow one set of
// rules. Everything that touches the DOM happens inside a method, guarded, so the module
// can also be imported by the Node tests and by a partner site's bridge frame.

import { krw, percent, won } from "./format.js";
import { monthlyBreakdown, compareOffers } from "./payroll.js";
import { DISCLAIMER, LIMITS_OF_THE_MODEL, RATES, RULES_VERSION, SOURCES, rulebook } from "./rules-2026.js";

/**
 * Read a number a visitor may have typed with separators, such as "45,000,000".
 *
 * :param text: The input's text.
 * :return: The number, or NaN.
 */
export function parseAmount(text) {
  if (typeof text === "number") return text;
  const cleaned = String(text ?? "").replace(/[^\d.-]/g, "");
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/**
 * The page object: state, operations and rendering.
 */
export class AppPage {
  constructor() {
    this.version = 0;
    this.lastResult = null;
    this.lastOffer = null;
  }

  /**
   * Today's date, worked out when asked rather than when the page loaded, so a page left
   * open overnight still reports the right day. The model has no clock of its own.
   *
   * :return: An ISO date and a readable date.
   */
  today() {
    const now = new Date();
    const iso = now.toISOString().slice(0, 10);
    const readable = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    return { iso, readable };
  }

  /**
   * What is on the page right now: the inputs, the rules in force and the last result.
   * Copies rather than live objects, and nothing about any other visitor.
   *
   * :return: The page state as plain JSON.
   */
  getState() {
    const inputs = this.readForm();
    return {
      today: this.today(),
      rulesVersion: RULES_VERSION,
      currency: "KRW",
      inputs: {
        annualSalary: Number.isFinite(inputs.annualSalary) ? inputs.annualSalary : null,
        monthlyNonTaxable: Number.isFinite(inputs.monthlyNonTaxable) ? inputs.monthlyNonTaxable : null,
        dependents: Number.isFinite(inputs.dependents) ? inputs.dependents : null,
        offerSalary: Number.isFinite(inputs.offerSalary) ? inputs.offerSalary : null,
      },
      lastResult: this.lastResult ? this.lastResult.result : null,
      lastOffer: this.lastOffer ? this.lastOffer.result : null,
      version: this.version,
      scope: "Employee side of one Korean salary: income tax, local income tax, national pension, health insurance, long-term care and employment insurance.",
    };
  }

  /**
   * The rulebook as the site publishes it: every rate, bracket, limit, what is not
   * modelled, and the sources. This is what the agent quotes when asked how a figure was
   * worked out.
   *
   * :return: The rulebook object.
   */
  getRulebook() {
    return rulebook();
  }

  /**
   * Answer a take-home question without touching the page. A read: the visitor's form and
   * results stay as they are.
   *
   * :param args: {annualSalary, monthlyNonTaxable, dependents}.
   * :return: The payroll result, or the engine's refusal.
   */
  previewPay(args = {}) {
    return monthlyBreakdown(args);
  }

  /**
   * Answer a job-offer question without touching the page.
   *
   * :param args: {currentSalary, offerSalary, monthlyNonTaxable, dependents}.
   * :return: The comparison, or the engine's refusal.
   */
  previewOffer(args = {}) {
    return compareOffers(args);
  }

  /**
   * Put a calculation on the page: fill the form with these values and show the result.
   * A write the visitor can undo by editing the form.
   *
   * :param args: {annualSalary, monthlyNonTaxable, dependents, offerSalary?}.
   * :return: {ok: true, state} with what the page now shows, or a refusal.
   */
  applyInputs(args = {}) {
    const inputs = {
      annualSalary: args.annualSalary,
      monthlyNonTaxable: args.monthlyNonTaxable,
      dependents: args.dependents,
      offerSalary: args.offerSalary,
    };
    const single = monthlyBreakdown(inputs);
    if (!single.ok) {
      return single;
    }
    let offer = null;
    if (Number.isFinite(Number(inputs.offerSalary)) && Number(inputs.offerSalary) > 0) {
      const compared = compareOffers({
        currentSalary: inputs.annualSalary,
        offerSalary: inputs.offerSalary,
        monthlyNonTaxable: inputs.monthlyNonTaxable,
        dependents: inputs.dependents,
      });
      if (!compared.ok) {
        return compared;
      }
      offer = compared.result;
    }
    this.fillForm(inputs);
    this.render(single.result, offer);
    this.version += 1;
    this.clearError();
    return { ok: true, result: single.result, offer, version: this.version };
  }

  /**
   * Work out what the form currently holds and show it, as the page's own Calculate
   * button does. Refuses with the engine's reason when a value is out of range.
   *
   * :return: {ok: true, result, offer} or a refusal.
   */
  submitForm() {
    const inputs = this.readForm();
    return this.applyInputs(inputs);
  }

  /**
   * Put the form back to its first state.
   *
   * :return: Nothing.
   */
  reset() {
    this.fillForm({ annualSalary: 45000000, monthlyNonTaxable: 200000, dependents: 0, offerSalary: null });
    this.lastResult = null;
    this.lastOffer = null;
    this.version += 1;
    this.clearError();
    this.renderEmpty();
  }

  /**
   * The inputs as they stand in the form, parsed to numbers.
   *
   * :return: {annualSalary, monthlyNonTaxable, dependents, offerSalary}.
   */
  readForm() {
    const el = (id) => (typeof document === "undefined" ? null : document.getElementById(id));
    const salary = el("annualSalary");
    const meal = el("monthlyNonTaxable");
    const dependents = el("dependents");
    const offer = el("offerSalary");
    return {
      annualSalary: parseAmount(salary ? salary.value : 45000000),
      monthlyNonTaxable: parseAmount(meal ? meal.value : 200000),
      dependents: parseAmount(dependents ? dependents.value : 0),
      offerSalary: offer && String(offer.value).trim() ? parseAmount(offer.value) : null,
    };
  }

  /**
   * Write inputs into the form without moving focus or submitting it.
   *
   * :param inputs: The values to show.
   * :return: Nothing.
   */
  fillForm(inputs) {
    if (typeof document === "undefined") return;
    const setValue = (id, value) => {
      const node = document.getElementById(id);
      if (node && value !== undefined && value !== null && Number.isFinite(Number(value)) && document.activeElement !== node) {
        node.value = Number(value).toLocaleString("en-US");
      }
    };
    setValue("annualSalary", inputs.annualSalary);
    setValue("monthlyNonTaxable", inputs.monthlyNonTaxable);
    setValue("dependents", inputs.dependents);
    setValue("offerSalary", inputs.offerSalary);
  }

  /**
   * Show a refusal where the form's own error goes, without moving focus.
   *
   * :param reason: The site's reason.
   * :return: Nothing.
   */
  showError(reason) {
    if (typeof document === "undefined") return;
    const node = document.getElementById("form-error");
    if (!node) return;
    node.textContent = reason;
    node.hidden = false;
  }

  /**
   * Clear an earlier refusal.
   *
   * :return: Nothing.
   */
  clearError() {
    if (typeof document === "undefined") return;
    const node = document.getElementById("form-error");
    if (!node) return;
    node.textContent = "";
    node.hidden = true;
  }

  /**
   * Draw one salary's breakdown and, when given, the comparison with an offer.
   *
   * :param result: A monthlyBreakdown result.
   * :param offer: A compareOffers result, or null.
   * :return: Nothing.
   */
  render(result, offer) {
    this.lastResult = { result };
    this.lastOffer = offer ? { result: offer } : null;
    if (typeof document === "undefined") return;
    const setText = (id, text) => {
      const node = document.getElementById(id);
      if (node) node.textContent = text;
    };
    setText("net-monthly", krw(result.netMonthly));
    setText("net-annual", `${krw(result.netAnnual)} a year · gross ${krw(result.grossMonthly)} a month`);
    setText("effective-rate", percent(result.effectiveDeductionRate));

    const body = document.querySelector("#breakdown tbody");
    if (body) {
      body.textContent = "";
      const rows = [
        ["group", "Gross", ""],
        ["", "Monthly pay", krw(result.grossMonthly)],
        ["", "Tax-free meal allowance", krw(result.inputs.monthlyNonTaxable)],
        ["group", "Deductions", ""],
        ["", "National pension (4.75%)", `− ${krw(result.deductions.nationalPension)}`],
        ["", "Health insurance (3.595%)", `− ${krw(result.deductions.healthInsurance)}`],
        ["", "Long-term care (13.14% of health)", `− ${krw(result.deductions.longTermCare)}`],
        ["", "Employment insurance (0.9%)", `− ${krw(result.deductions.employmentInsurance)}`],
        ["", "Income tax (estimated)", `− ${krw(result.deductions.incomeTax)}`],
        ["", "Local income tax (10%)", `− ${krw(result.deductions.localIncomeTax)}`],
        ["total", "Take-home", krw(result.netMonthly)],
      ];
      for (const [kind, label, value] of rows) {
        const tr = document.createElement("tr");
        if (kind) tr.className = kind;
        const th = document.createElement("td");
        th.textContent = label;
        const td = document.createElement("td");
        td.textContent = value;
        if (String(value).startsWith("−")) td.className = "minus";
        tr.append(th, td);
        body.append(tr);
      }
    }
    setText("result-note", result.notes.join(" "));

    const offerBox = document.getElementById("offer-result");
    if (offerBox) {
      if (!offer) {
        offerBox.hidden = true;
        offerBox.textContent = "";
      } else {
        offerBox.hidden = false;
        offerBox.textContent = "";
        const heading = document.createElement("h3");
        heading.textContent = "Compared with the offer";
        const delta = document.createElement("p");
        const up = offer.monthlyDelta >= 0;
        delta.className = `offer-delta ${up ? "up" : "down"}`;
        delta.textContent = `${up ? "+" : "−"}${krw(Math.abs(offer.monthlyDelta))} a month`;
        const sub = document.createElement("p");
        sub.className = "result-note";
        sub.textContent = `${krw(Math.abs(offer.annualDelta))} ${up ? "more" : "less"} a year · ${percent(Math.abs(offer.monthlyDeltaPercent))} of your current take-home. ${offer.assumptions}`;
        const grid = document.createElement("div");
        grid.className = "offer-grid";
        grid.innerHTML = "";
        const cell = (label, value) => {
          const div = document.createElement("div");
          const small = document.createElement("span");
          small.className = "result-label";
          small.textContent = label;
          const b = document.createElement("b");
          b.textContent = value;
          div.append(small, b);
          return div;
        };
        const vs = document.createElement("span");
        vs.className = "vs";
        vs.textContent = "→";
        grid.append(cell("Current", krw(offer.current.netMonthly)), vs, cell("Offer", krw(offer.offer.netMonthly)));
        offerBox.append(heading, delta, sub, grid);
      }
    }
  }

  /**
   * Show the panel as it looks before any calculation.
   *
   * :return: Nothing.
   */
  renderEmpty() {
    if (typeof document === "undefined") return;
    const setText = (id, text) => {
      const node = document.getElementById(id);
      if (node) node.textContent = text;
    };
    setText("net-monthly", "—");
    setText("net-annual", "—");
    setText("effective-rate", "—");
    setText("result-note", "");
    const body = document.querySelector("#breakdown tbody");
    if (body) body.textContent = "";
    const offerBox = document.getElementById("offer-result");
    if (offerBox) {
      offerBox.hidden = true;
      offerBox.textContent = "";
    }
  }

  /**
   * Fill the static parts of the page from the rulebook, so the page cannot drift from the
   * engine: rates, limits, sources, disclaimer and the rules version.
   *
   * :return: Nothing.
   */
  renderRulebook() {
    if (typeof document === "undefined") return;
    const rateRows = [
      ["National pension", `${(RATES.nationalPension * 100).toFixed(2)}%`],
      ["Health insurance", `${(RATES.healthInsurance * 100).toFixed(3)}%`],
      ["Long-term care", `${(RATES.longTermCareOfHealth * 100).toFixed(2)}% of health`],
      ["Employment insurance", `${(RATES.employmentInsurance * 100).toFixed(1)}%`],
    ];
    const ratesBody = document.querySelector("#rates-table tbody");
    if (ratesBody) {
      ratesBody.textContent = "";
      for (const [label, value] of rateRows) {
        const tr = document.createElement("tr");
        const th = document.createElement("td");
        th.textContent = label;
        const td = document.createElement("td");
        td.textContent = value;
        tr.append(th, td);
        ratesBody.append(tr);
      }
    }
    const limits = document.getElementById("limits-list");
    if (limits) {
      limits.textContent = "";
      for (const line of LIMITS_OF_THE_MODEL) {
        const li = document.createElement("li");
        li.textContent = line;
        limits.append(li);
      }
    }
    const sources = document.getElementById("sources-list");
    if (sources) {
      sources.textContent = "";
      for (const source of SOURCES) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = source.url;
        a.rel = "noopener";
        a.textContent = source.label;
        li.append(a);
        sources.append(li);
      }
    }
    const disclaimer = document.getElementById("disclaimer");
    if (disclaimer) disclaimer.textContent = DISCLAIMER;
    const version = document.getElementById("rules-version");
    if (version) version.textContent = RULES_VERSION;
  }
}

/** The one page object this site exposes. */
export class App {
  static page = new AppPage();
}

// Wire the page's own controls. Module scripts are deferred, so the form exists here.
if (typeof document !== "undefined") {
  const form = document.getElementById("pay-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const outcome = App.page.submitForm();
    if (!outcome.ok) {
      App.page.showError(outcome.reason);
    }
  });
  document.getElementById("calc-reset")?.addEventListener("click", () => App.page.reset());
  App.page.renderRulebook();
}
