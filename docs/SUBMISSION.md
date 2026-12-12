# Submission pack — Open Agentic Web Challenge

The site is published (see §3). Everything here is a draft for the Devpost form: the entrant reviews
it, records the video in their own voice, and submits.

Deadline: **2027-01-12 01:00 KST** (2027-01-11 16:00 UTC). Registration is done (participant
`tlschs10038`, hackathon 32026).

---

## 1. Project name

**Payslip Agent** — take-home pay, answered by an agent that cannot guess.

## 2. Elevator pitch (the tagline field)

> An open agentic website for Korean pay: agents answer salary and benefit questions by calling a
> deterministic payroll engine, and one agent site asks another for the benefits — no server, no API
> key, every figure a receipt.

## 3. Project URL

- **Payslip Agent** — <https://tlschs10038.github.io/payslip-agent/> · network URL
  `https://tlschs10038.github.io/payslip-agent/payslip_agent`
- **Repository** — <https://github.com/tlschs10038/payslip-agent> (public, MIT-style docs, GitHub Pages
  from `main` at the repository root)
- **Second agent site, Benefits Agent** — <https://tlschs10038.github.io/payslip-agent/benefits/> ·
  network URL `https://tlschs10038.github.io/payslip-agent/benefits/benefits_agent`
- **The peer the Payslip Agent calls** (same files, second origin, so the consent card runs on the live
  site) — `https://raw.githack.com/tlschs10038/payslip-agent/main/benefits/benefits_agent`

## 4. Description (paste into the "About" field)

**The problem.** Salary calculators are the most-used personal-finance pages in Korea, and the
questions people actually ask — "what changes if I take this offer?", "do I lose any benefits?" — need
two data sources and arithmetic that must not be wrong. Putting a language model in front of that is
how people end up with a confident, wrong number.

**What this is.** Payslip Agent is an open agentic website, built to the Worldwide Agentic Web MVP
Profile 0.3. The site publishes its agent network as plain data (`agent-manifest.json`,
`payslip_agent.network.json`), runs it in the visitor's browser, and exposes its own payroll engine as
five registered site actions. The agent chooses a tool; the tool does the arithmetic; the answer is
written out of the tool's receipt. The rulebook — the 2026 employee contribution rates, the tax
brackets, the deductions and the limits — is itself a tool result, so the agent quotes it instead of
remembering it.

**The second site.** Benefits are a different site with a different rulebook: the Benefits Agent at
`/benefits/` publishes its own manifest and network. Ask about a job offer on the Payslip Agent and it
loads that network into your browser — after a consent card names the origin and the first 140
characters of the request — and answers with both receipts: what the offer pays each month, and which
schemes move with the income. The partner runs on the caller's router and step limit, and reaches only
the reads its bridge shares.

**No key, no cost.** The profile makes inference pluggable. This site ships a deterministic router: a
published decision program that speaks the OpenAI chat-completions protocol, reads the request in
English or in Korean, picks the tool the runtime offered it, and composes the answer from receipts.
Judges can test the whole thing without an account or a key. A visitor who wants open-ended language
can add their own router and key in ⚙ AI model settings, and the same network runs on that model.

**Shared with the community.** The bridge on the Payslip Agent shares two reads with any agent site:
`calculate_net_pay` and `compare_offers`, plus the rulebook. Another site can show Korean take-home
pay without copying our rules, and its agent will get the same numbers ours does.

**What is deliberately narrow.** This is the employee side of one Korean salary: one workplace, no
year-end adjustments, only the basic personal deduction and the pension premium. Every answer says so,
the page lists what is not modelled, and the site never pretends to file a tax return or read an
employer's system.

## 5. "How we built it"

- **Data as the source of truth.** `js/rules-2026.js` holds every rate, bracket and limit with its
  source; the engine, the rulebook tool and the page's assumptions panel all read that one file.
- **Two pure engines.** `js/payroll.js` and `benefits/js/benefits.js` take arguments and return plain
  JSON — no DOM, no clock, no network — so the same code runs in the page, in a partner site's hidden
  bridge frame, and in Node tests.
- **The site's own functions as tools.** Five site actions wrap the page object; the calculator's
  buttons call the same methods, so the chat and the page cannot disagree.
- **A deterministic router instead of a paid model.** ~700 lines: intent rules, English/Korean slot
  extraction (만/억/million, "월 350만원", "two dependents"), a planner over the tool list, and a
  composer that writes the answer from receipts. It streams SSE in the OpenAI wire format, so the
  runtime cannot tell it from a provider.
- **Peer composition.** The network names the Benefits Agent's network URL as a tool; the runtime
  fetches the partner's manifest and network, checks the caller's `allowed_peers`, shows a consent
  card, loads the partner's bridge, and runs its front agent with only the request text.
- **Built and checked with the community toolchain:** the `agentify-website` skill's runtime, network
  builder and partner checker; 26 Node tests; a Chromium run of both sites that fails on any console
  error and captures the screenshots.

## 6. "Challenges we ran into"

- **Keeping the router honest.** A rule-based planner is easy to make over-eager: one mention of an
  offer turned every later question into a comparison. The fix was to scope intent and slots to the
  current message and let earlier turns carry only values — the same discipline the runtime's
  turn-scoped tool results already enforce.
- **Numbers that look right but are not.** Floating-point noise pushed an exact 31,950 into 31,940
  after the payslip's 10-won flooring; every figure is now floored with an epsilon, and the test suite
  pins the whole payslip for 45,000,000 KRW to hand-worked figures.
- **Labels the runtime owns.** The runtime calls a keyless site "mock". Rather than hide it, the page
  relabels the badge and the settings line, and the README explains why.
- **A partner that cannot ask questions.** A peer network answers once. The Payslip Agent therefore
  asks for the age and rent itself when a benefit question arrives without them, instead of sending a
  request the Benefits Agent would have to answer with another question.

## 7. "What we learned"

- A deterministic tool surface makes an agent trustworthy in a way prompts cannot: the model cannot
  invent a rate it never received.
- Composition is the part of the agentic web that is visibly different from a chatbot demo — two
  origins, a consent decision, two rulebooks and one answer.
- Pluggable inference is worth designing for: the same network runs on a rule program today and on a
  hosted model tomorrow.

## 8. "What's next"

- The full 22-scheme benefit filter and the year-end settlement module from the same rulebook.
- A published conformance test others can run against any agent site.
- An A2A agent card (`.well-known/agent-card.json`) alongside the nsdeploy discovery files.

## 9. Built with

`JavaScript` · `HTML/CSS` · `Node.js` · `Open Agentic Web MVP Profile 0.3` · `nsdeploy browser runtime`
· `neuro-san HOCON network` · `agentify-website toolchain` · `Server-sent events` · `Intl` ·
`Playwright` (tests only)

## 10. Screenshots to upload

| File | What it shows |
| --- | --- |
| `screenshots/desktop-home.png` | The calculator and the result panel |
| `screenshots/desktop-chat.png` | The offer answer with the Benefits Agent's finding, and the audit panel of the router's decisions |
| `screenshots/desktop-consent.png` | The consent card naming the partner origin and the request |
| `screenshots/desktop-benefits.png` | The Benefits Agent site and its checker |
| `screenshots/mobile-home.png` | The same page on a phone |
| `screenshots/mobile-chat.png` | A Korean question answered on a phone |

## 11. Video (under 2 minutes, the entrant's own voice)

The rules require the entrant to explain it, not an AI voice. Record the screen, speak over it, and
keep it under two minutes — judges are not required to watch past that. A script that fits in ~110
seconds:

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:12 | The home page, top | "This is Payslip Agent, an open agentic website for Korean pay. I'll show you it answers salary and benefit questions without a model key, and why the numbers can be trusted." |
| 0:12–0:30 | Calculator, type 45,000,000, press Calculate | "The site publishes its own payroll engine — the 2026 pension, health, care and employment rates, the tax brackets. The calculator and the agent call the same functions. Forty-five million a year leaves about 3.2 million a month." |
| 0:30–0:50 | Chat: "45 million a year — what's my monthly take-home?" | "Here's the agent. This site ships a deterministic router — a published decision program that speaks the model protocol. It reads the question, calls the tool, and writes the answer from the receipt. No key, no cost, and the number can only come from the engine." |
| 0:50–1:10 | Chat: the offer question; consent card; answer | "Now a job offer. It compares the two salaries, and because the question is about benefits, it asks a second agent site — the Benefits Agent. There's the consent card: which origin, what request. It runs that site's network here, in my browser, and comes back with its finding." |
| 1:10–1:25 | Audit panel under the chat | "Every turn shows what the router decided: which rule, which tool. The agent network itself, the instructions and the tool schemas are public files — you can read exactly what the agent is told." |
| 1:25–1:40 | Ask "Can you file my year-end tax settlement?" | "It refuses what it can't do instead of improvising. And if I add my own model key here, the same network runs on that model — the same tools, the same receipts." |
| 1:40–1:55 | Benefits Agent site, then `/benefits/agent-manifest.json` | "The second site is a real agent site: its own manifest, its own network, its own rulebook. Another site can call this one too — the bridge shares the rulebook and both calculations with anyone." |

## 12. Host checklist before submitting

Done on 2026-12-12:

1. ~~Deploy the folder to a static host.~~ **GitHub Pages**, `main` → root, at `/payslip-agent/`.
   `.skill/` (the build toolchain) is not in the repository; `.nojekyll` is, so `.well-known/` is
   published.
2. ~~Send the CORS and CSP headers.~~ Pages sends `Access-Control-Allow-Origin: *` on every file
   (checked with `curl` on the live URLs), so any agent site can read the public files, and it sends
   no `X-Frame-Options`, so a caller can frame `bridge/`. Pages cannot set custom headers, so the
   sandbox worker's CSP is not sent; this site has no coded tools and never starts that worker.
   A host that can set headers should add it (README → "How this is deployed").
3. ~~Deploy the Benefits Agent on its own host or subdomain, replace the peer URL, rebuild, re-run
   `check_partner.mjs`.~~ The Benefits Agent is published twice from the same repository: at
   `/benefits/` on the Pages host, and on a second origin (raw.githack over the same public
   repository), which is what `payslip_agent.hocon`, `links.json` and `allowed_peers` name. That is
   what makes the consent card appear on the live site. `check_partner.mjs` on the hosted network URL
   reports `OK: … can be called from https://tlschs10038.github.io` and lists the four reads the
   bridge shares.
4. ~~Open the hosted site on a phone and on a desktop, run each sample question, and confirm the
   consent card appears before the partner is contacted.~~ Done in Chromium against the live URLs on
   2026-12-12: every sample question, the card naming `raw.githack.com` before any contact, the peer
   answer from the second origin, a write to the page, a refusal, a Korean question at 390×844, no
   console error, no failed request, no horizontal overflow. Screenshots and
   `screenshots/e2e-report.json` are from that run.

Left for the entrant:

5. Fill in the Devpost form with the URLs above, upload the screenshots, and paste the description.
6. Record the video in the entrant's own voice (no AI voice), under two minutes, and upload it to
   YouTube as public.
7. Mozilla Otari is not used — the site has no default paid router — so the Otari account question does
   not apply.
