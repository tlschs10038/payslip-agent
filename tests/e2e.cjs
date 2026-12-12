// e2e.cjs — drives both sites in a real browser and records what a visitor sees.
//
// Run from the project folder, with both sites served:
//   node .skill/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1
//   node .skill/agentify-website/scripts/serve_site.mjs benefits --port 8081 --open-as localhost
//   NODE_PATH=<playwright install> LD_LIBRARY_PATH=<chromium libs> node tests/e2e.cjs
//
// It fails on any console error or uncaught page error, and writes the screenshots the
// submission needs.

const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const OUT = path.join(__dirname, "..", "screenshots");
const A = process.env.SITE_A || "http://127.0.0.1:8080/";
const B = process.env.SITE_B || "http://127.0.0.1:8081/";

const problems = [];

function watch(page, label) {
  page.on("console", (message) => {
    if (message.type() === "error") {
      const text = message.text();
      // The runtime logs one harmless Chrome hint about the API key field's form.
      if (/Password field is not contained in a form/.test(text)) return;
      problems.push(`[${label}] console error: ${text}`);
    }
  });
  page.on("pageerror", (error) => problems.push(`[${label}] page error: ${error.message}`));
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (/favicon/.test(url)) return;
    problems.push(`[${label}] request failed: ${url} (${request.failure()?.errorText})`);
  });
}

async function waitReady(page, timeout = 20000) {
  await page.waitForFunction(
    () => /Ready/.test(document.querySelector("#assistant-status")?.textContent || ""),
    {},
    { timeout },
  );
}

async function waitForBot(page, needle, timeout = 20000) {
  await page.waitForFunction(
    (text) => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].some((node) => node.textContent.includes(text)),
    needle,
    { timeout },
  );
}

async function ask(page, question) {
  await page.fill("#ns-input", question);
  await page.click("#ns-send");
}

async function lastBot(page) {
  return page.evaluate(() => {
    const nodes = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")];
    return nodes.length ? nodes[nodes.length - 1].textContent : "";
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const report = {};
  const step = (name) => console.log(`· ${name}`);

  // ---- desktop: payslip site
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
  const page = await desktop.newPage();
  watch(page, "payslip");
  step("desktop: loading");
  await page.goto(A, { waitUntil: "networkidle" });
  await waitReady(page);
  step("desktop: runtime ready");
  await page.waitForTimeout(400);

  report.statusLine = await page.textContent("#assistant-status");
  report.badge = await page.textContent("#agent-app .ns-llmbadge, #agent-app .ns-llmbadge.mock").catch(() => "");

  // the calculator works on its own
  await page.click("#calc-submit");
  await page.waitForFunction(() => (document.querySelector("#net-monthly")?.textContent || "").includes("₩"));
  report.calculator = {
    net: await page.textContent("#net-monthly"),
    annual: await page.textContent("#net-annual"),
    rate: await page.textContent("#effective-rate"),
  };
  step(`desktop: calculator ${report.calculator.net}`);
  await page.screenshot({ path: path.join(OUT, "desktop-home.png"), fullPage: true });
  step("desktop: home screenshot");

  // chat: a plain take-home question
  await ask(page, "45 million a year — what's my monthly take-home?");
  await waitForBot(page, "₩3,203,810 a month");
  step("desktop: pay answer");
  report.payAnswer = await lastBot(page);

  // chat: a job offer, which must ask the second agent site
  await ask(page, "I'm 26 and rent 600,000. On 48 million with an offer of 55 million — what changes each month, and do I gain or lose any benefits?");
  await page.waitForSelector("#ns-msgs .ns-consent", { timeout: 20000 });
  report.consentCard = await page.textContent("#ns-msgs .ns-consent");
  await page.screenshot({ path: path.join(OUT, "desktop-consent.png"), fullPage: false });

  const allow = page.locator("#ns-msgs .ns-consent button", { hasText: /Allow/i }).first();
  await allow.click();
  await waitForBot(page, "Benefits Agent site answered");
  step("desktop: offer + peer answer");
  report.offerAnswer = await lastBot(page);

  // the audit panel shows the rules the router applied
  report.routerLog = await page.textContent("#router-log");

  await page.locator("#assistant").screenshot({ path: path.join(OUT, "desktop-chat.png") });

  // chat: put figures on the page (a write action)
  await ask(page, "Put 38 million with two dependents in the calculator.");
  await waitForBot(page, "put these figures in the calculator");
  step("desktop: write answer");
  await page.waitForTimeout(500);
  report.pageAfterWrite = {
    salary: await page.inputValue("#annualSalary"),
    dependents: await page.inputValue("#dependents"),
    net: await page.textContent("#net-monthly"),
  };

  // chat: a question the site must decline
  await ask(page, "Can you file my year-end tax settlement for me?");
  await waitForBot(page, "own payroll engine");
  step("desktop: decline answer");
  report.declineAnswer = await lastBot(page);

  // the runtime's keyless label stays corrected after turns and re-renders
  report.badgeAfterTurns = await page.textContent("#agent-app .ns-llmbadge");
  if (!/DETERMINISTIC ROUTER/.test(report.badgeAfterTurns)) {
    problems.push(`[payslip] the keyless label was not corrected: ${report.badgeAfterTurns}`);
  }

  // no horizontal overflow on desktop
  report.desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  // ---- mobile: payslip site
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const phone = await mobile.newPage();
  watch(phone, "payslip-mobile");
  await phone.goto(A, { waitUntil: "networkidle" });
  await waitReady(phone);
  step("mobile: runtime ready");
  await phone.click("#calc-submit");
  await phone.waitForTimeout(400);
  await phone.screenshot({ path: path.join(OUT, "mobile-home.png"), fullPage: true });
  report.mobileOverflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await ask(phone, "연봉 4500만원이면 월 실수령액 얼마야?");
  await waitForBot(phone, "₩3,203,810");
  step("mobile: korean answer");
  report.koreanQuery = await lastBot(phone);
  await phone.screenshot({ path: path.join(OUT, "mobile-chat.png"), fullPage: true });

  // ---- benefits site
  const benefitsPage = await desktop.newPage();
  watch(benefitsPage, "benefits");
  await benefitsPage.goto(B, { waitUntil: "networkidle" });
  await waitReady(benefitsPage);
  step("benefits: runtime ready");
  await benefitsPage.click("#check-submit");
  await benefitsPage.waitForSelector("#results-list .scheme");
  report.benefits = {
    summary: await benefitsPage.textContent("#results-summary"),
    firstScheme: await benefitsPage.textContent("#results-list .scheme"),
  };
  await benefitsPage.screenshot({ path: path.join(OUT, "desktop-benefits.png"), fullPage: true });
  await ask(benefitsPage, "I'm 26, single household, 48 million a year, rent 600,000 a month. Which benefits fit?");
  await waitForBot(benefitsPage, "Rulebook 2026.1");
  step("benefits: answer");
  report.benefitsAnswer = await lastBot(benefitsPage);

  // ---- peer reachable as a network, the way a caller reads it
  const spec = await browser.newPage();
  const manifestResponse = await spec.goto(`${B}agent-manifest.json`);
  const networkResponse = await spec.goto(`${B}benefits_agent.network.json`);
  const ownManifest = await (await breakFetch(`${A}agent-manifest.json`)).json();
  report.specFiles = {
    benefitsManifestStatus: manifestResponse.status(),
    benefitsNetworkStatus: networkResponse.status(),
    payslipNetworks: ownManifest.networks.map((network) => network.name),
    payslipTools: ownManifest.actions.agentTools,
  };

  await browser.close();

  report.problems = problems;
  fs.writeFileSync(path.join(OUT, "e2e-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (problems.length) {
    console.error(`\n${problems.length} problem(s) recorded.`);
    process.exit(1);
  }
  console.log("\nNo console or page errors. Screenshots in screenshots/.");
})().catch(async (error) => {
  console.error("E2E FAILED:", error.message);
  console.error(JSON.stringify(problems, null, 2));
  process.exit(1);
});

process.on("unhandledRejection", (error) => {
  console.error("E2E FAILED (rejection):", error?.message || error);
  console.error(JSON.stringify(problems, null, 2));
  process.exit(1);
});

async function breakFetch(url) {
  return fetch(url, { headers: { Origin: "http://example.com" } });
}
