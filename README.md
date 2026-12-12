# Payslip Agent — an open agentic website for Korean pay

An agent site you can't get a wrong number from. Ask a salary question in plain language and the
agent answers by calling this site's own payroll engine; the model picks the tool, the tool does the
arithmetic, and every figure in the reply is a tool receipt.

Two sites ship here:

| Site | Folder | What it is |
| --- | --- | --- |
| **Payslip Agent** | `/` | Take-home pay for a Korean salary, a two-offer comparison, and the published rulebook behind both |
| **Benefits Agent** | `/benefits/` | Five Korean benefit schemes checked against a household, published as a second agent network |

The Payslip Agent calls the Benefits Agent's network live, in the visitor's browser, after a consent
card names the origin and the request — the composition the Open Agentic Web profile is built for.

Built against **MVP Profile 0.3** of the [Worldwide Agentic Web specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md),
using the `agentify-website` runtime and build tooling. Nothing here needs a server, a database, an
account or an API key.

---

## Live

| Site | Page | Network URL |
| --- | --- | --- |
| **Payslip Agent** | <https://tlschs10038.github.io/payslip-agent/> | `https://tlschs10038.github.io/payslip-agent/payslip_agent` |
| **Benefits Agent** | <https://tlschs10038.github.io/payslip-agent/benefits/> | `https://tlschs10038.github.io/payslip-agent/benefits/benefits_agent` |
| Benefits Agent, second origin (the peer this network calls) | <https://raw.githack.com/tlschs10038/payslip-agent/main/benefits/> | `https://raw.githack.com/tlschs10038/payslip-agent/main/benefits/benefits_agent` |

GitHub Pages serves every project page of an account from one origin, `tlschs10038.github.io`. Two
sites in one repository therefore share an origin, and the runtime shows a consent card only for a
partner on *another* origin — so on a single-origin deployment the peer call would run with no card.
The peer URL in `payslip_agent.hocon` (the tool and `link_labels`), `links.json` and
`agent-manifest.json` (`allowed_peers`) therefore names the same published files served from a second
origin: raw.githack, a read-only CDN over this public repository, on the same `main` branch. That is
what makes the card appear on the live site.

If that second origin is ever unreachable, the peer call answers with an honest "Failed to fetch"
and nothing else changes. To put the peer back on the same origin instead (and lose the card), write
`https://tlschs10038.github.io/payslip-agent/benefits/benefits_agent` into those three files and
`https://tlschs10038.github.io` into `allowed_peers`, then run the two build commands under
**Build and test**.

## Run it locally

Node 22 or newer. One server is enough, and the peer call is still a cross-origin call: the network's
peer URL is the hosted Benefits Agent above, so the consent card appears exactly as it does on the
live site.

```shell
node .skill/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1
```

Open **http://127.0.0.1:8080/**. Send one of the sample questions, or ask in Korean.

`.skill/` is the build toolchain, not part of the published site.

To work on the Benefits Agent itself, serve that folder on its own port and point the peer URL at it
for the session — one server on 8080, the other on 8081, which is a different origin
(`serve_site.mjs` also sends the CORS headers the public files need, which `python3 -m http.server`
does not):

```shell
node .skill/agentify-website/scripts/serve_site.mjs benefits --port 8081 --open-as 127.0.0.1
```

Then put `http://127.0.0.1:8081/benefits_agent` in `payslip_agent.hocon` and `links.json`, put
`http://127.0.0.1:8081` in `agent-manifest.json`'s `allowed_peers`, and rebuild. Put the hosted URL
back before you publish: the tool name comes from the URL's path, so the build warns until the
"How to work" line names the new tool.

## What a visitor can do

- **Calculator** — annual salary, tax-free meal allowance, dependents, optionally an offer to compare.
  The result panel and the chat run the same functions.
- **Chat** — no key, no cost. The deterministic router answers, and the panel under the chat shows the
  rule it applied and the tools it called.
- **A job offer** — the Payslip Agent compares the two salaries and, when the household details are in
  the message, asks the Benefits Agent. The consent card shows the partner's origin and the first 140
  characters of the request before anything is sent. The Benefits Agent's network then runs **in this
  browser**, on the caller's router and step limit, and answers from its own rulebook.
- **The rulebook** — every rate, bracket and limit the site applies, with its sources. It is a tool
  result, so the agent quotes it rather than remembering it.
- **Your own model** (optional) — ⚙ AI model settings accepts any OpenAI-compatible router and key.
  The same network then runs on your model instead of the deterministic router. The key stays in this
  browser and goes only to the router you choose.

## The deterministic router

`router/deterministic-router.js` is the site's inference engine when no key is set. It speaks the
OpenAI chat-completions protocol to the runtime, but the "model" is a published decision program:

1. it reads the request (English or Korean) and extracts the numbers and choices a tool needs
   (`router/parse.js`);
2. it chooses from the tools the runtime actually offered it, so the same program serves both sites;
3. each tool result comes back and it either calls the next tool or writes the answer out of the
   receipts it now holds.

What that buys: the chat works with no account and no cost, and a figure in an answer can only come
from an engine result. What it costs: it understands the questions in `INTENTS`, not arbitrary ones.
For anything else it says what it cannot do, or asks for the one detail it needs. Add your own key
for open-ended language.

The runtime has two fixed labels for a site that runs without a model key ("mock"). This site's engine
is not a mock, so `site.js` relabels the badge and the settings line after boot and on every re-render,
and the README of each site says so. That is a display correction, not a hidden behaviour: the network,
the router and the receipts are all public files.

## Files

```text
index.html                     the Payslip Agent page (calculator, chat, spec map, rulebook)
styles.css · favicon.svg
js/rules-2026.js               every rate, bracket and limit, with sources and RULES_VERSION
js/payroll.js                  the payroll engine: pure functions, no DOM, no clock
js/format.js                   one formatter for every figure
js/app.js                      the page object: state, operations, rendering
site-actions.js                five registered site actions wrapping the page object
site.js                        boots the runtime, installs the deterministic router, wires the page
router/deterministic-router.js the browser-local inference engine (OpenAI-compatible, SSE)
router/parse.js                request → tool arguments, English and Korean
payslip_agent.hocon            the network source of truth (the agent's instructions live here)
payslip_agent.network.json     built, resolved network — never edit by hand
agent-manifest.json            the public manifest: network, router, peers, actions, links
links.json                     the peer-network binding
bridge/bridge-actions.js       the reads other agent sites may run (rulebook, calculate, compare)
bridge/action-bridge.html      written by the build; other sites load it in a hidden frame
agent-mcp.json · .well-known/  discovery files written by the build
runtime/                      the agentic-web browser runtime, copied unchanged
benefits/                      the second agent site, same layout, its own manifest and network
tests/core.test.mjs            engine, rulebook, parsing and router decisions (26 tests)
tests/e2e.cjs                  drives both sites in Chromium and records console errors + screenshots
screenshots/                   desktop and mobile captures, and e2e-report.json
docs/SUBMISSION.md             the Devpost description, the 2-minute video script, the host checklist
.skill/                        the build toolchain (agentify-website), not part of the published site
```

## Build and test

```shell
# rebuild a network after editing its .hocon or manifest
node .skill/agentify-website/scripts/build_network.mjs payslip_agent.hocon --manifest agent-manifest.json
node .skill/agentify-website/scripts/build_network.mjs benefits/benefits_agent.hocon --manifest benefits/agent-manifest.json

# the checks the build makes before it writes
node .skill/agentify-website/scripts/build_network.mjs payslip_agent.hocon --manifest agent-manifest.json --check

# unit and decision tests
node --test "tests/*.test.mjs"

# a real browser, both sites
node .skill/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1 &
node .skill/agentify-website/scripts/serve_site.mjs benefits --port 8081 --open-as 127.0.0.1 &
node tests/e2e.cjs
```

Results on 2026-12-12 (live deployment):

- **Headers.** Pages sends `Access-Control-Allow-Origin: *` and no `X-Frame-Options` on
  `agent-manifest.json`, `payslip_agent.network.json`, `links.json`, `agent-mcp.json`,
  `.well-known/nsdeploy.json` and `bridge/action-bridge.html`, all 200 — checked with `curl` on the
  live URLs.

- `node --test` — **26 passed, 0 failed** (payroll arithmetic against hand-worked figures, the pension
  clamps, the meal-allowance ceiling, the benefit thresholds, English/Korean parsing, and the router's
  decisions and composed answers).
- `build_network.mjs --check` — no errors. Two warnings are deliberate: no `cruse` block (the
  deterministic router writes plain text, so the CRUSE tool would only add schema tokens), and
  `partner_rules` differs from the template because the partner's link is its page (`/benefits/`),
  not one of this site's read actions.
- `check_partner.mjs` — the Benefits Agent network is callable from `https://tlschs10038.github.io`
  (the live link), and this site's own network is callable by other sites (its bridge shares the
  rulebook and both calculations).
- `tests/e2e.cjs` — run against the live URLs, with `SITE_A` and `SITE_B` set to the two Pages
  addresses: calculator, chat, the consent card naming `raw.githack.com`, the peer answer from the
  second origin, a write to the page, an honest refusal, a Korean question on a phone viewport, and
  the Benefits Agent page, with **no console error, no uncaught page error and no failed request**;
  `desktopOverflow` and `mobileOverflow` are both 0. `screenshots/` and `screenshots/e2e-report.json`
  hold that run.

## The rules

`js/rules-2026.js` holds the 2026 employee rates: national pension 4.75% (base 410,000–6,590,000 a
month, 2026-07-01 to 2027-06-30), health insurance 3.595%, long-term care 13.14% of the health premium,
employment insurance 0.9%, the tax brackets, the earned income deduction and the earned income tax
credit. Every deduction is floored to 10 KRW. Sources are printed on the page and returned by the
`get_payroll_rules` tool.

The model is an estimate, and the page and every answer say so: one workplace, no year-end
adjustments, only the basic personal deduction and the pension premium, and monthly withholding
computed as the annual tax divided by twelve. `benefits/js/benefit-rules.js` carries the five schemes
in the same style, each with its conditions, its ceiling and its official page.

This is planning information, not tax or legal advice. Nothing here is affiliated with a government
body, an insurer or the tax office.

## How this is deployed

GitHub Pages, from this repository's `main` branch, at the `/payslip-agent/` subpath. `.skill/` (the
build toolchain) is not in the repository. `.nojekyll` is, so Pages publishes `.well-known/` instead
of dropping a dot-directory, and serves every file as it is.

What Pages gives this site, and what it does not:

- **CORS.** Pages sends `Access-Control-Allow-Origin: *` on every file, so another agent site can
  read the manifest, the network, `links.json` and the discovery files with no configuration.
- **Framing.** Pages sends no `X-Frame-Options`, so a calling site can load
  `bridge/action-bridge.html` in its hidden frame.
- **HTTPS everywhere**, which a visitor's saved key needs.
- **No custom headers.** The sandbox worker therefore cannot get
  `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
  This site has no coded tools, so the worker is never started; on a host that can set headers, add
  it. Netlify and compatible hosts read this shape from a `_headers` file at the root:

  ```text
  /agent-manifest.json
    Access-Control-Allow-Origin: *
  /payslip_agent.network.json
    Access-Control-Allow-Origin: *
  /links.json
    Access-Control-Allow-Origin: *
  /agent-mcp.json
    Access-Control-Allow-Origin: *
  /.well-known/nsdeploy.json
    Access-Control-Allow-Origin: *
  /.well-known/nsdeploy-agent.json
    Access-Control-Allow-Origin: *
  /runtime/sandbox-worker.js
    Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
  ```

  and the same for `/benefits/`. Under a subpath, prefix each path with it.

To publish the same bundle somewhere else, keep the four rules: the public files need CORS, the peer
URL must name a *different origin* from the page's, the site needs HTTPS, and `.skill/` stays out.

## Known limits

- **The deterministic router is a decision program, not a language model.** It handles pay questions,
  offer comparisons, benefit checks, rulebook questions, "put it on the page" and refusals. Anything
  else gets an honest answer about what the site does, not a guess.
- **The runtime's labels for keyless sites say "mock".** Corrected in the page for honesty; if the
  runtime later gains a first-class browser-local inference flag, drop `relabel()` in `site.js` and the
  `mock: true` line in each manifest.
- **`write` actions run without a dialog** in this patched runtime (the spec asks for a review first).
  `fill_calculator` only rewrites the visible form and the result panel, and the page's Reset undoes it.
- **A partner call costs more than its card estimates**; the deterministic router makes it free, and a
  visitor's own key pays for it. At most one call per partner and four per message, and a partner that
  accepts a connection but never answers leaves the chat waiting.
- **The network file, instructions included, is public.** That is the point, and it is why nothing
  private belongs in it.
- **The live peer is a second origin run by a third party.** raw.githack serves the same commit as
  GitHub Pages, and that is what puts the partner on another origin; the trade is that the peer's
  files come from a service this project does not run. **Live** above has the one-command way back to
  a same-origin peer.
- **On localhost the runtime mirrors saved BYOK keys to a cookie any local port can read**; that only
  matters if a key is saved locally, and never on the hosted site.
