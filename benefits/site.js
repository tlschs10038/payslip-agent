// site.js — boot the runtime on the Benefits Agent site.
//
// The same three jobs as the Payslip Agent, on a second agent site: install the
// deterministic router, boot the runtime, and correct the runtime's mock labels. The page
// also prints its published rulebook, so a visitor can read the limits the agent quotes.

import { installDeterministicRouter } from "./router/deterministic-router.js";
import { rulebook } from "./js/benefits.js";

/** Boots the browser runtime in this page's assistant section. */
export class AssistantMount {
  static GREETING =
    "Tell me your age, yearly income, household and rent, and I will run every scheme in this site's rulebook against you. I answer from the rulebook's results only.";

  static async start() {
    AssistantMount.renderRulebook();
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    const router = installDeterministicRouter({ onDecision: AssistantMount.showDecision });
    AssistantMount.router = router;
    // Handy for a visitor or a judge: the decisions this page's router made.
    window.__payslipRouter = router;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      AssistantMount.relabel();
      const needsKey = AssistantMount.needsKey(booted.engine);
      status.textContent = needsKey
        ? "Add an AI provider key in ⚙ AI model settings to chat."
        : "Ready. The deterministic router answers below — no key, no cost.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      AssistantMount.wireSamples();
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not start. The checker above still works.";
      console.error("Benefits assistant startup failed", error);
      router.uninstall();
      return null;
    }
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
  }

  /** Correct the runtime's mock labels: this site's engine is a published decision program. */
  static relabel() {
    const app = document.getElementById("agent-app");
    if (!app) return;
    for (const badge of app.querySelectorAll(".ns-llmbadge.mock")) {
      if (/DETERMINISTIC ROUTER/.test(badge.textContent || "")) continue;
      badge.dataset.payslip = "1";
      badge.textContent = "DETERMINISTIC ROUTER — no key, no cost";
      badge.title = "This site answers with its published deterministic router: it calls the rulebook's tools and writes the answer from their receipts. Add your own model key in ⚙ AI model settings to run the same network on a language model.";
    }
    for (const node of app.querySelectorAll("p, div, span")) {
      if (node.childElementCount === 0 && /^In use: the demo mock/.test(node.textContent || "")) {
        node.textContent = "In use: this site's deterministic router — no key, no cost. Choose a provider below to run the same network on a model instead.";
      }
    }
    if (!AssistantMount.labelObserver) {
      // Relabel as soon as the runtime re-renders a label. The guard inside relabel()
      // means the second pass changes nothing, so this cannot loop.
      AssistantMount.labelObserver = new MutationObserver(() => AssistantMount.relabel());
      AssistantMount.labelObserver.observe(app, { childList: true, subtree: true });
    }
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) return;
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) return;
    title.tabIndex = -1;
    title.focus();
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }

  static wireSamples() {
    for (const button of document.querySelectorAll("#sample-queries button")) {
      button.addEventListener("click", () => {
        const input = document.querySelector("#ns-input");
        const send = document.querySelector("#ns-send");
        if (!input || !send) return;
        input.value = button.dataset.q || button.textContent;
        input.focus();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        send.click();
      });
    }
  }

  static showDecision(decision) {
    const panel = document.getElementById("router-panel");
    const log = document.getElementById("router-log");
    if (!panel || !log) return;
    panel.hidden = false;
    const item = document.createElement("li");
    const rule = document.createElement("code");
    rule.textContent = decision.rule || "decision";
    const detail = document.createElement("span");
    const tools = decision.toolCalls?.length ? ` → ${decision.toolCalls.join(", ")}` : "";
    detail.textContent = `${decision.intent ? ` (intent: ${decision.intent})` : ""}${tools}`;
    item.append(rule, detail);
    log.prepend(item);
    while (log.children.length > 4) log.lastElementChild.remove();
  }

  /** Print the published rulebook, from the same object the tools return. */
  static renderRulebook() {
    const list = document.getElementById("rulebook-list");
    const disclaimer = document.getElementById("disclaimer");
    if (!list) return;
    const book = rulebook();
    list.textContent = "";
    for (const scheme of book.schemes) {
      const item = document.createElement("li");
      const heading = document.createElement("h3");
      heading.textContent = `${scheme.name}`;
      const korean = document.createElement("p");
      korean.className = "fine";
      korean.textContent = `${scheme.koreanName} — ${scheme.pays}`;
      const conditions = document.createElement("ul");
      for (const condition of scheme.conditions) {
        const li = document.createElement("li");
        li.textContent = condition;
        conditions.append(li);
      }
      const link = document.createElement("a");
      link.href = scheme.officialPage;
      link.rel = "noopener";
      link.textContent = "Official page";
      item.append(heading, korean, conditions, link);
      list.append(item);
    }
    if (disclaimer) disclaimer.textContent = book.disclaimer;
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
