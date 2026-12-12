// site.js — boot the Open Agentic Web runtime in this page.
//
// Three jobs:
//  1. Install the site's deterministic router before the runtime starts, so the chat works
//     with no key. The runtime's model endpoint is a URL this page answers itself.
//  2. Boot the runtime and point it at this folder, so the manifest, the network, the
//     actions and the peer links all load from here.
//  3. Wire the page's own touches: sample questions, the audit panel that shows what the
//     router decided, and honest labels for the two places the runtime assumes a mock.

import { installDeterministicRouter } from "./router/deterministic-router.js";

/** Boots the browser runtime in the page's assistant section. */
export class AssistantMount {
  static GREETING =
    "Ask me what a salary really pays. I read this page, call its payroll engine, and answer with the figures it returns. Ask about a job offer and I will also ask the Benefits Agent site — you approve that contact first.";

  /**
   * Start the assistant: install the deterministic router, boot the runtime, and label it.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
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
      // The calculator must keep working when the assistant does not.
      status.textContent = "The assistant could not start. The calculator above still works.";
      console.error("Assistant startup failed", error);
      router.uninstall();
      return null;
    }
  }

  /**
   * Whether the chat would need a visitor key. The site pays in no mode here: either the
   * deterministic router answers, or the visitor's own key does.
   *
   * :param engine: The runtime engine.
   * :return: True when a key is required and missing.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's first chat message with this site's greeting.
   *
   * :return: Nothing.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Say what actually answers, where the runtime would call it a mock. The runtime has two
   * fixed labels for a site that runs without a model key; this site's engine is a real,
   * published decision program, so the labels are corrected here rather than left wrong.
   *
   * :return: Nothing.
   */
  static relabel() {
    const app = document.getElementById("agent-app");
    if (!app) return;
    for (const badge of app.querySelectorAll(".ns-llmbadge.mock")) {
      if (/DETERMINISTIC ROUTER/.test(badge.textContent || "")) continue;
      badge.dataset.payslip = "1";
      badge.textContent = "DETERMINISTIC ROUTER — no key, no cost";
      badge.title = "The site answers with its published deterministic router: a decision program that calls the site's tools and writes the answer from their receipts. Add your own model key in ⚙ AI model settings to run the same network on a language model.";
    }
    for (const node of app.querySelectorAll("p, div, span")) {
      if (node.childElementCount === 0 && /^In use: the demo mock/.test(node.textContent || "")) {
        node.textContent = "In use: this site's deterministic router — no key, no cost. Choose a provider below to run the same agent network on a model instead.";
      }
    }
    // The runtime re-renders on settings changes; watch for its labels coming back.
    if (!AssistantMount.labelObserver) {
      // Relabel as soon as the runtime re-renders a label. The guard inside relabel()
      // means the second pass changes nothing, so this cannot loop.
      AssistantMount.labelObserver = new MutationObserver(() => AssistantMount.relabel());
      AssistantMount.labelObserver.observe(app, { childList: true, subtree: true });
    }
  }

  /**
   * Ask the visitor, with the runtime's consent card, before contacting a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows.
   * :return: "allow", "always" or "decline".
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title and focus it, unless the visitor is
   * typing in the page's own form.
   *
   * :return: Nothing.
   */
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

  /** Put focus back in the chat input when a dialog or card left it on the page body. */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }

  /**
   * Send one of the page's sample questions as if the visitor typed it.
   *
   * :return: Nothing.
   */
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

  /**
   * Write one router decision into the page's audit panel. This is the point of the
   * deterministic mode: every answer shows the rule that picked the tool.
   *
   * :param decision: {rule, intent, toolCalls, slots, ...} from the router.
   * :return: Nothing.
   */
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
    const intent = decision.intent ? ` (intent: ${decision.intent})` : "";
    detail.textContent = `${intent}${tools}`;
    item.append(rule, detail);
    log.prepend(item);
    while (log.children.length > 4) {
      log.lastElementChild.remove();
    }
  }
}

// Boot only in a browser.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
