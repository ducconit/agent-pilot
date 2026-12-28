---
name: agent-pilot
description: Control Chrome browser tabs and web applications through Agent Pilot (MCP Code Mode `pilot_search`/`pilot_execute` or standalone `agent-pilot` CLI). Use for browser automation, checking console/network errors, form testing, responsive checks, screenshots, DOM inspection, DevTools/Lighthouse/accessibility audits, and extension lifecycle tasks.
---

# Agent Pilot

Same local bridge serves both interfaces:
- **MCP Code Mode (`pilot_execute`, `pilot_search`) — prefer when MCP tools are present:** runs multi-step JS inside a Pure-Go Sobek sandbox in **1 turn** with zero shell overhead and compact filtered output.
- **Standalone CLI (`agent-pilot`) — prefer in shell/CI or when MCP is unavailable/disconnected:** run single commands with `--format json` or multi-step flows in **1 call** via `agent-pilot batch - --format json`.

References (read only when an everyday pattern below isn't enough): [mcp.md](references/mcp.md), [cli.md](references/cli.md), [cli-usage.md](references/cli-usage.md), [tool-routing.md](references/tool-routing.md), [setup.md](references/setup.md), [architecture-and-server.md](references/architecture-and-server.md), [codemode-examples.js](examples/codemode-examples.js), [batch-flow-example.json](examples/batch-flow-example.json), [subagent-qa-playbook.md](templates/subagent-qa-playbook.md).

## Zero-Preflight & Fast-Fallback Rules

1. **Act on Turn 1:** Do NOT run `curl /health`, `tabs`, `native-host status`, or `cdp status` before opening a page. Call `pilot_execute` or `agent-pilot batch -` / `open` directly — inspect `agent-pilot native-host status` (or `/health` if using WS fallback) only if a call fails.
2. **Instant MCP → CLI fallback:** If `pilot_execute` fails with bridge/extension disconnected (e.g., global MCP points to a different port while `AGENT_PILOT_PORT` is live), **immediately** run **1** `agent-pilot` CLI command (`batch -` or chained `&&`) without retrying MCP or reading extra docs. Note: isolated DevTools tools (`createContext`, `lighthouseAudit`, `accessibilitySnapshot`) work over MCP even when no Chrome extension is attached.
3. **Skip `read_file` on large reports:** `lighthouseAudit` already returns category scores + failing audits inline (`limit: 10`), and `batch` automatically saves screenshots to the OS temp dir and replaces base64 `dataUrl` with `path` + `bytes` — **do NOT pass `omitDataUrls: true` when you want a screenshot file saved**.

## Quick Playbooks (Short Prompts → 1–2 Calls)

### 1. Check page errors + screenshot (*"open X, check errors, screenshot"*)

`openTab` / `open` pre-attaches CDP on `about:blank` before navigating, so initial-load console & network errors (404/500) are captured on the first load with no reload needed.

MCP Code Mode (`pilot_execute`):
```js
const tab = pilot.openTab({ url: "http://127.0.0.1:3000" }); // background, auto-reuses group tab
pilot.waitFor({ tabId: tab.id, networkIdle: true, idleMs: 400 });
const diag = pilot.getDevtoolsData({
  tabId: tab.id,
  type: "errors",
  detail: "summary",
  errorsOnly: true,
  excludeStatic: true,
  includePreserved: false,
  limit: 15
});
const shot = pilot.screenshot({ tabId: tab.id, mode: "visible", format: "webp", quality: 75 });
return {
  tabId: tab.id,
  ok: diag.summary?.ok,
  consoleErrors: (diag.console || []).map((c) => c.text),
  failedRequests: (diag.network || []).map((r) => `${r.method} ${r.status} ${r.url}`),
  screenshot: shot.path
};
```

CLI (1 command, auto-saves `.webp` to OS temp dir and returns `path` + `bytes`, no base64 bloat):
```bash
agent-pilot batch - --format json <<'EOF'
{"actions":[
  {"type":"open","url":"http://127.0.0.1:3000"},
  {"type":"wait_for","networkIdle":true,"idleMs":400},
  {"type":"devtools","devtoolsType":"errors","detail":"summary","errorsOnly":true,"excludeStatic":true,"includePreserved":false,"limit":15},
  {"type":"screenshot","mode":"visible","format":"webp","quality":75}
]}
EOF
```

### 2. Form / click interaction flow (*"go to X, fill email/password, submit, report result"*)

Avoid blind sleeps — use `settle: true` + `snapshotDiff: true` (keeps `@ref` handles sticky):

MCP Code Mode (`pilot_execute`):
```js
const tab = pilot.openTab({ url: "http://127.0.0.1:3000/login" });
pilot.waitFor({ tabId: tab.id, settle: true, quietMs: 150 });
const snap = pilot.snapshot({ tabId: tab.id, format: "text", maxElements: 60 });
// When selectors are known, fill + submit + verify in 1 call:
// const after = pilot.fillForm({
//   tabId: tab.id,
//   fields: [{ selector: "#email", value: "qa@test.com" }, { selector: "#password", value: "secret" }],
//   submitSelector: "button[type=submit]",
//   settle: true,
//   snapshotDiff: true
// });
return { tabId: tab.id, snap };
```

CLI (2 turns max when selectors unknown; 1 `batch -` when known):
```bash
agent-pilot open http://127.0.0.1:3000/login --include-snapshot --settle --format json
# Then 1 batch call with discovered @refs/selectors:
agent-pilot batch - --format json <<'EOF'
{"actions":[
  {"type":"fill_form","fields":[{"selector":"#email","value":"qa@test.com"},{"selector":"#password","value":"secret"}],"submitSelector":"button[type=submit]"},
  {"type":"wait_for","settle":true,"quietMs":150},
  {"type":"snapshot","diff":true}
]}
EOF
```

### 3. Responsive desktop & mobile overflow check (*"check responsive X"*)

Compare `scrollWidth` against **`clientWidth`** (NOT `window.innerWidth`, which Chrome zooms out under `mobile: true` emulation!).

MCP Code Mode (`pilot_execute`):
```js
const viewports = [
  { name: "desktop", width: 1440, height: 900, mobile: false },
  { name: "mobile", width: 390, height: 844, mobile: true }
];
const tab = pilot.openTab({ url: "http://127.0.0.1:3000" });
pilot.waitFor({ tabId: tab.id, networkIdle: true, idleMs: 300 });
const results = [];
for (const vp of viewports) {
  pilot.resizePage({ tabId: tab.id, width: vp.width, height: vp.height, mobile: vp.mobile });
  pilot.waitFor({ tabId: tab.id, settle: true, quietMs: 150 });
  const metrics = pilot.evaluate({
    tabId: tab.id,
    expression: "() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth })"
  });
  const shot = pilot.screenshot({ tabId: tab.id, mode: "visible", format: "webp", quality: 75 });
  results.push({ viewport: vp.name, width: vp.width, ...metrics, screenshot: shot.path });
}
return { tabId: tab.id, results };
```

CLI (1 command, desktop + mobile + overflow metrics + both screenshots):
```bash
agent-pilot batch - --format json <<'EOF'
{"actions":[
  {"type":"open","url":"http://127.0.0.1:3000"},
  {"type":"wait_for","networkIdle":true,"idleMs":300},
  {"type":"cdp","cdpMethod":"Emulation.setDeviceMetricsOverride","cdpParams":{"width":1440,"height":900,"deviceScaleFactor":1,"mobile":false}},
  {"type":"evaluate","expression":"() => ({ vp: 'desktop', scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth })"},
  {"type":"screenshot","mode":"visible","format":"webp","quality":75},
  {"type":"cdp","cdpMethod":"Emulation.setDeviceMetricsOverride","cdpParams":{"width":390,"height":844,"deviceScaleFactor":1,"mobile":true}},
  {"type":"evaluate","expression":"() => ({ vp: 'mobile', scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth })"},
  {"type":"screenshot","mode":"visible","format":"webp","quality":75}
]}
EOF
```

### 4. Performance metrics, Accessibility & Lighthouse (*"measure perf / audit a11y X"*)

- **Quick runtime metrics** (extension tab, add `bringToFront: true` / `--bring-to-front` if FCP/LCP needed): `pilot.performanceMetrics({ tabId, bringToFront: true })` or `agent-pilot metrics --bring-to-front --tab $TAB_ID`.
- **Full Accessibility tree / Lighthouse / real `.heapsnapshot`** (requires **isolated negative tab** — always close context in `finally`; works via MCP even if no extension is connected):

MCP Code Mode (`pilot_execute` — default visible UI `headless: false`; pass `headless: true` only when requested or in headless CI):
```js
const ctx = pilot.createContext({ name: "audit", headless: false });
try {
  const tab = pilot.openTab({ contextId: ctx.contextId, url: "http://127.0.0.1:3000" });
  const lh = pilot.lighthouseAudit({ contextId: ctx.contextId, tabId: tab.id, categories: ["performance", "accessibility"], limit: 10 });
  const vitals = Object.fromEntries(
    ["first-contentful-paint", "largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time"].map((id) => {
      try { const a = pilot.lighthouseAnalyzeAudit({ reportId: lh.reportId, auditId: id }); return [id, a.displayValue || a.numericValue]; }
      catch (_) { return [id, null]; }
    })
  );
  const perf = pilot.performanceMetrics({ contextId: ctx.contextId, tabId: tab.id });
  const ax = pilot.accessibilitySnapshot({ contextId: ctx.contextId, tabId: tab.id, maxElements: 120 });
  const axRoles = {};
  for (const n of (ax.nodes || [])) axRoles[n.role] = (axRoles[n.role] || 0) + 1;
  return { scores: lh.scores, vitals, failingAudits: lh.failingAudits, memory: perf.memory, axNodes: (ax.nodes || []).length, axRoles };
} finally {
  try { pilot.closeContext({ contextId: ctx.contextId }); } catch (_) {}
}
```

CLI (default visible UI `headless: false`; pass `"headless":true` only in headless CI):
```bash
agent-pilot devtools context-create --params '{"name":"audit","headless":false}'   # -> CONTEXT_ID
agent-pilot open http://127.0.0.1:3000 --context $CONTEXT_ID --format json       # -> NEG_TAB_ID
agent-pilot devtools audit --tab $NEG_TAB_ID --params '{"categories":["performance","accessibility"],"limit":10}'
agent-pilot devtools ax --tab $NEG_TAB_ID --params '{"maxElements":120}'
agent-pilot devtools context-close --params "{\"contextId\":\"$CONTEXT_ID\"}"
```

### 5. Annotated screenshots & click guides (`OffscreenCanvas`, zero DOM mutation)

Banner: `--step "1/5"`, `--title` / `-c`, `--description` / `--desc`, `--caption-pos bottom|top`.
Overlays (`<t>` = `@ref`, CSS selector, or `x,y[,w,h]`): `--highlight`, `--box "<t>|color|dashed:label"`, `--circle`, `--arrow "<from->to|t>|color:label"`, `--callout "<t>:text|color|top|bottom|left|right"`, `--badge "<n>:<t>:label|color"`, `--icon "<check|error|warn|info|click>:<t>"`, `--redact "<t>"`, `--spotlight`, `--show-cursor`, `--cursor-target "<t>"`, `-i` / `--annotate-interactive` + `--som-color amber|cyan|green|red|purple`.

## Everyday `pilot.*` SDK Methods (No `pilot_search` Needed)

All `pilot.*` calls are **synchronous** (`try/catch`, never `.then()`/`.catch()`). Sandbox has no `fs`, `net`, `fetch`, or `process`.

| Method | Key params |
| --- | --- |
| `openTab` | `{ url, tabId?, newTab?, contextId?, active?, includeSnapshot?, settle?, agentName?, agentColor? }` → `{ id, reused? }` |
| `navigate` | `{ tabId, url?, action?: "url"\|"back"\|"forward"\|"reload", ignoreCache?, includeSnapshot?, settle? }` |
| `waitFor` | `{ tabId, selector?, text?, state?, settle?, quietMs?, networkIdle?, idleMs?, timeoutMs?, waitMs? }` |
| `snapshot` | `{ tabId, maxElements?, format?: "text"\|"json", diff?, resetBaseline?, settle?, includeScreenshot? }` |
| `click` / `hover` | `{ tabId, selector?, x?, y?, dblClick?, via?: "synthetic"\|"cdp"\|"auto", settle?, snapshotDiff?, includeSnapshot? }` |
| `type` | `{ tabId, selector?, text, clear?, pressEnter?, settle?, snapshotDiff?, includeSnapshot? }` |
| `fillForm` | `{ tabId, fields: [{ selector, value, clear? }], submitSelector?, pressEnter?, settle?, snapshotDiff? }` |
| `pressKey` / `scroll` | `{ tabId, key, keys?, selector?, delayMs? }` / `{ tabId, deltaX?, deltaY? }` |
| `evaluate` | `{ tabId, expression, args?, sourcePath?, filePath? }` |
| `screenshot` | `{ tabId, mode?: "visible"\|"full"\|"region"\|"element", selector?, format?: "webp"\|"png"\|"jpeg", quality?, path? }` → `{ path, bytes }` |
| `getDevtoolsData` | `{ tabId, type?: "all"\|"errors"\|"console"\|"network"\|"performance", detail?: "summary"\|"standard"\|"full", errorsOnly?, excludeStatic?, includePreserved?, msgid?, limit? }` → `{ console, network, performance, summary: { ok, consoleErrors, failedNetworkRequests } }` |
| `listNetworkRequests` | `{ tabId, filterUrl?, method?, resourceType?, includePreserved?, errorsOnly?, excludeStatic?, detail?: "summary"\|"full", limit? }` |
| `resizePage` / `emulate` | `{ tabId, width, height, deviceScaleFactor?, mobile? }` / `{ tabId, colorScheme?, networkConditions?, cpuThrottlingRate? }` |
| `performanceMetrics` | `{ tabId, includeWebVitals?, includeResources?, includeDomHealth?, collectGarbage?, bringToFront? }` → `{ metrics, memory }` |
| `createContext` / `closeContext` | `{ name?, headless? }` → `{ contextId }` / `{ contextId }` |
| `accessibilitySnapshot` / `lighthouseAudit` | `{ tabId, maxElements? }` → `{ nodes, truncated }` / `{ tabId, mode?, device?, categories?, limit?, timeoutMs? }` → `{ scores, failingAudits, reportId, jsonPath }` |
| `lighthouseAnalyzeAudit` | `{ reportId, auditId?, category?, failuresOnly?, pageIdx?, pageSize? }` |
| `closeTab` | `{ tabId }` |

For advanced DevTools (`heap`, `trace`, `css`, `screencast`, `webauthn`, `pwa`, `webmcp`, `3p`, `workers`, `recorder`, `feedback`, `extensions`), call `pilot_search({ query: "<topic>" })` once.

## Compact CLI Reference

Global `--format json` works on every command (`screenshot --format webp|png|jpeg` selects image format). Override bridge port with `--port` / `AGENT_PILOT_PORT`.

| Task | Command |
| --- | --- |
| Open / tabs / reload / close | `open <url> [--tab <id>] [--new-tab] [--format json]`, `tabs`, `navigate reload --ignore-cache --tab <id>`, `close --tab <id>` |
| Batch (1 call) | `batch - --format json <<'EOF' ... EOF` (`actions`: objects using `type`) |
| Observe & interact | `snapshot [--diff --settle \| -s] --tab <id>`, `wait [--settle \| --network-idle \| <sel> \| --text <t>] --tab <id>`, `click <sel\|@ref> [--settle --snapshot-diff --via cdp] --tab <id>`, `type <sel> <text> [--clear --enter] --tab <id>`, `fill <fields.json> --tab <id>`, `key Ctrl+a Enter --selector <sel> --tab <id>` |
| JS eval & download | `evaluate "<fn>" [--arg @1] [-o out.json] --tab <id>`, `download <url\|sel> -o <path> --tab <id>` (max 20 MiB) |
| Errors & perf | `check --tab <id>`, `console errors --tab <id>`, `network list --current-nav --errors-only --exclude-static --summary --tab <id>`, `metrics [--bring-to-front --gc] --tab <id>` |
| Capture & resize | `screenshot [--mode visible\|full\|element] [--format webp --quality 75] [-o path] --tab <id>`, `resize <w> <h> --tab <id>`, `emulate --theme dark --tab <id>` |
| Isolated DevTools | `devtools context-create\|contexts\|context-close\|ax\|css\|audit\|audit-details\|trace-insight\|heap-analyze\|video-start\|video-stop\|workers\|3p-list\|webmcp-list\|pwa-probe` |

## Safety & Efficiency Rules

1. **Visible UI Default & 2-Track Split (Regular Tab vs Incognito Context):** Always keep browser UI visible by default — NEVER pass `headless: true` unless requested or in headless CI. Choose the track explicitly (templates & SDK mini-cheatsheet in [subagent-qa-playbook.md](templates/subagent-qa-playbook.md)):
   - **Track A — Regular Tab (`Tab thường` / Chrome Tab Group, Default):** `pilot.openTab({ url, agentName, agentColor })` (NO `createContext`, NO `active: true` unless asked or measuring Web Vitals `FCP`/`LCP`). Shares your Chrome logins in `🤖 <AgentName>`; leave the primary tab open for cross-turn reuse (close only `newTab: true` extras).
   - **Track B — Incognito / Isolated Context (`Tab ẩn danh`, Visible UI `headless: false`):** `pilot.createContext({ name, headless: false })` → `pilot.openTab({ contextId: ctx.contextId, url })` (negative `tabId`) ONLY for separate cookies/multi-account RBAC, clean unauthenticated flows, or extension-disconnected fallback. Always `closeContext` in `finally`.
2. **Never mix tab IDs:** Positive `tabId` = extension tab; negative `tabId` = isolated DevTools context. Real `.heapsnapshot` files require an isolated negative tab (`heap capability --tab <id>` first); `data:` URLs are unsupported in extension capture.
3. **Anti-error discipline & compact artifacts:** Call `snapshot` before guessing selectors on unfamiliar forms; use `resizePage` (not `setViewport`); check `res.ok` + `content-type` before `res.json()` inside `evaluate`; keep `return < 2 KB`. Omit `path`/`-o` for temporary screenshots/reports (auto-saved to OS temp dir, avoids `Access denied`/dot-dir/`EEXIST`); pass explicit paths only for long-term files. Never return base64; prefer `webp` (`quality: 75`) and inspect images at `MediaResolution: medium` first.
4. **Input & extension lifecycle:** Synthetic DOM input is default; use `--via cdp` / `via: "cdp"` only for trusted input, cross-origin iframes, or canvas/WebGL (compute viewport coordinates from `getBoundingClientRect()`). Native Messaging IPC (`agent-pilot native-host status`) runs portless with automatic WebSocket fallback. Reload unpacked extensions via `extensions reload` (never disable/enable).
5. **No concurrent stateful calls & Round-2+ Playwright gate:** Never run `screenshot`, `close`, `recorder`, or `trace` concurrently on the same tab. Promote repeated Round-2+ regression flows to Playwright via `recorderExport().playwright` → `npx playwright test` (~0 LLM tokens).
