# Agent Pilot Subagent QA Playbook (Visible UI Default)

Copy-pasteable dual-track guide for orchestrators and QA subagents using **MCP Code Mode (`pilot_execute`)**.

> **Core default:** Always run with **visible browser UI**. Never pass `headless: true` unless the user explicitly asks for headless mode or the script runs in headless CI.

---

## 1. Execution Mode Decision Table

| Track | How to start | Browser & Cookies | `tabId` sign | Tab lifecycle | Best for |
| --- | --- | --- | --- | --- | --- |
| **Track A: Regular Tab (Default)** (`Tab thường` / Chrome Tab Group) | `pilot.openTab({ url, agentName, agentColor })` (NO `createContext`, NO `active: true`) | Shared Chrome profile & existing logins; visible color-coded `🤖 <AgentName>` group | Positive (`> 0`) | Keep primary tab open for cross-turn reuse; only close extra `newTab: true` tabs | Single-account flows & parallel subagents sharing 1 logged-in session |
| **Track B: Incognito / Isolated Context** (`Tab ẩn danh`, Visible UI default) | `const ctx = pilot.createContext({ name, headless: false })` → `pilot.openTab({ contextId: ctx.contextId, url })` | Isolated cookies, `localStorage`, IndexedDB & workers in a visible window | Negative (`< 0`) | Always close `tabId` and `pilot.closeContext({ contextId: ctx.contextId })` in `finally` | Multi-account RBAC, clean unauthenticated checks, or fallback when Chrome extension is disconnected |
| **Headless CI (Opt-in only)** | `pilot.createContext({ name, headless: true })` | Isolated cookies, hidden window | Negative (`< 0`) | Always `closeContext` in `finally` | Explicitly requested headless runs or headless CI runners only |

---

## 2. Compact SDK Mini-Cheatsheet (Paste into Subagent Prompts)

Embedding this block in `define_subagent` / subagent prompts avoids redundant `pilot_search` calls and prevents invented method/parameter errors:

- `pilot.openTab({ url, agentName, agentColor, waitMs, includeSnapshot, settle, contextId, newTab })` → `{ id, reused }` (never pass `active: true` unless asked or measuring Web Vitals)
- `pilot.navigate({ tabId, url, action, ignoreCache, contextId })` (`action`: `"url" | "back" | "forward" | "reload"`)
- `pilot.waitFor({ tabId, selector, text, settle, networkIdle, idleMs, timeoutMs, contextId })` (prefer over `pilot.sleep`)
- `pilot.snapshot({ tabId, maxElements, format, diff, settle, includeScreenshot, contextId })` (call **before** interacting with unfamiliar forms; never guess selectors in retry loops)
- `pilot.click({ tabId, selector, x, y, waitForSelector, waitForText, settle, snapshotDiff, includeSnapshot, via, contextId })`
- `pilot.type({ tabId, selector, text, clear, pressEnter, contextId })` / `pilot.fillForm({ tabId, fields, submitSelector, settle, snapshotDiff, contextId })`
- `pilot.resizePage({ tabId, width, height, mobile, contextId })` (NOT `setViewport`)
- `pilot.evaluate({ tabId, expression, args, contextId })` (param is `expression` or `script`; inside `fetch()`, check `res.ok` and `content-type` before `res.json()`)
- `pilot.screenshot({ tabId, mode: "visible"|"full", format: "webp", quality: 75, contextId })` (omit `path` for temporary checks so images auto-save to OS temp dir without `Access denied`, dot-directory, or `EEXIST` errors)
- `pilot.getDevtoolsData({ tabId, type: "errors", detail: "summary", errorsOnly: true, excludeStatic: true, includePreserved: false, limit: 20, contextId })`
- `pilot.createContext({ name, headless: false })` → `{ contextId }` (property is `ctx.contextId`, NOT `ctx.id`) / `pilot.closeContext({ contextId })`

**Gotchas:**
1. All `pilot.*` calls are **synchronous** — use `try/catch`, never `.then()` / `.catch()`.
2. Call `pilot_search({ names: [...] })` once if unsure of a signature or after a bridge version upgrade; verify the connected MCP server name before calling `pilot_execute`.
3. Keep `return` payloads `< 2 KB` by slicing strings/arrays inside JS (prevents `> 512 KB` output overflow).

---

## 3. Template A — Regular Tab (`Tab thường`, Visible UI Default)

**Prompt snippet for shared-login parallel lanes:**
> Use **Track A (Regular Tab Group)** via `pilot_execute` with `agentName: "<LaneName>"`, `agentColor: "<color>"`, NO `createContext`, and NO `active: true`. Leave your primary group tab open for reuse (close only `newTab: true` extras). Run `pilot.snapshot` before clicking unfamiliar controls, wait via `waitFor({ networkIdle: true })`, omit screenshot `path` for temp checks, inspect every screenshot via `read_file` (`MediaResolution: "medium"` first), and return `< 2 KB`.

```js
// Track A: Regular Tab in dedicated "🤖 QA-Ops" Chrome Tab Group (background, keeps session)
const tab = pilot.openTab({
  url: "http://127.0.0.1:3000/admin/dashboard",
  agentName: "QA-Ops",
  agentColor: "blue",
});
pilot.waitFor({ tabId: tab.id, networkIdle: true, idleMs: 400 });

const snap = pilot.snapshot({ tabId: tab.id, maxElements: 50 });
const diag = pilot.getDevtoolsData({
  tabId: tab.id,
  type: "errors",
  detail: "summary",
  errorsOnly: true,
  excludeStatic: true,
  includePreserved: false,
  limit: 20,
});
// Omit `path` for temp checks -> auto-saves to OS temp dir
const shot = pilot.screenshot({ tabId: tab.id, mode: "visible", format: "webp", quality: 75 });

// Leave primary tab open inside "🤖 QA-Ops" for reuse across turns
return {
  tabId: tab.id,
  reused: Boolean(tab.reused),
  shot: shot.path || shot.savedPath || null,
  snapPreview: String(snap).slice(0, 300),
  consoleErrors: diag.summary?.consoleErrors ?? (diag.console || []).length,
  failedRequests: diag.summary?.failedNetworkRequests ?? (diag.network || []).length,
};
```

---

## 4. Template B — Incognito / Isolated Context (`Tab ẩn danh`, Visible UI `headless: false` Default)

**Prompt snippet for multi-account RBAC / unauthenticated / extension-disconnected lanes:**
> Use **Track B (Incognito / Isolated Context)** with `pilot.createContext({ name: "<lane-name>", headless: false })` so the window stays visible. Read `ctx.contextId` (not `ctx.id`), pass `contextId` to every call, ALWAYS close `tabId` and `ctx.contextId` in `finally`, run `pilot.snapshot` before unfamiliar forms, guard `fetch()` with `content-type` checks, omit screenshot `path` for temp checks, and return `< 2 KB`.

```js
// Track B: Visible Incognito / Isolated Context for RBAC or clean unauthenticated checks
const ctx = pilot.createContext({ name: "qa-rbac-role", headless: false });
let tabId = null;

try {
  const tab = pilot.openTab({
    contextId: ctx.contextId,
    url: "http://127.0.0.1:3000/admin/login",
    agentName: "QA-RBAC",
    agentColor: "purple",
  });
  tabId = tab.id;
  pilot.waitFor({ contextId: ctx.contextId, tabId, networkIdle: true, idleMs: 400 });

  // Snapshot before guessing selectors on unfamiliar forms
  const snap = pilot.snapshot({ contextId: ctx.contextId, tabId, maxElements: 50 });

  // Safe in-page fetch check (never .json() blindly on HTML login redirects)
  const apiProbe = pilot.evaluate({
    contextId: ctx.contextId,
    tabId,
    expression: `async () => {
      const res = await fetch("/admin/api/summary", { headers: { Accept: "application/json" } });
      const ct = res.headers.get("content-type") || "";
      const preview = (await res.text()).slice(0, 140);
      return { status: res.status, isJson: ct.includes("application/json"), preview };
    }`,
  });

  const shot = pilot.screenshot({
    contextId: ctx.contextId,
    tabId,
    mode: "visible",
    format: "webp",
    quality: 75,
  });

  return {
    tabId,
    shot: shot.path || shot.savedPath || null,
    apiProbe,
    snapPreview: String(snap).slice(0, 250),
  };
} finally {
  if (tabId !== null) {
    try { pilot.closeTab({ contextId: ctx.contextId, tabId }); } catch (_) {}
  }
  try { pilot.closeContext({ contextId: ctx.contextId }); } catch (_) {}
}
```

---

## 5. Round-1 → Round-2+ Regression Gate (Playwright Promotion)

- **Round 1 (Explore & Verify):** Use Agent Pilot (`pilot_execute`) to validate business rules, inspect visual UI, and capture DevTools/network health. Optionally record flows via `pilot.recorderStart({ tabId })` → `pilot.recorderExport({ tabId }).playwright`.
- **Round 2+ (Regression Reruns):** Do **not** re-run the full multi-agent LLM wave over the same unchanged matrix. Promote verified flows into persistent Playwright specs (`npx playwright test`) with `expect(...)` assertions and `process.env.*` / `storageState` (~0 LLM tokens per run), reserving Agent Pilot for newly fixed screens or visual spot checks.
