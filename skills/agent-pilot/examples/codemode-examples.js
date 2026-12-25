// Agent Pilot MCP Code Mode (`agent-pilot mcp`, default) Examples
//
// Each snippet is the `code` body passed to `pilot_execute`.
// Rules for fast, token-efficient scripts:
//   1. Keep tabs in background (do NOT pass `active: true` unless asked or measuring Web Vitals).
//   2. 1 agent/subagent = 1 dedicated Chrome Tab Group (`agentName` + optional `agentColor`).
//      Tab reuse is strictly scoped to that group across turns/sessions. Leave your group's
//      primary tab open when done (do NOT wrap it in `finally { pilot.closeTab(...) }`);
//      if the user closes it, `pilot.openTab` automatically recreates it in the same group.
//      Only close extra `newTab: true` tabs or isolated `contextId`s (`pilot.closeContext` in `finally`).
//   3. Filter, slice, and summarize inside JS so `return` stays compact (< 2 KB).
//   4. Save screenshots to disk (`format: "webp", quality: 75`) and return paths, not base64.
//   5. `pilot.*` calls are synchronous (use `try/catch`, not `.catch()`/`.then()`); no `fs`/`fetch`/`process`.
//   6. For separate logins/RBAC or heavy parallel visual captures, isolate each worker with
//      `pilot.createContext({ name, headless: true })`.

// ============================================================================
// 1. Multi-route health sweep + conditional screenshot on failure
// ============================================================================
/*
const baseUrl = "http://127.0.0.1:3000";
const routes = ["/", "/orders", "/reports", "/settings"];
const tab = pilot.openTab({ url: baseUrl, agentName: "QA-Sweep", waitMs: 800 });
const failures = [];

for (const route of routes) {
  pilot.navigate({ tabId: tab.id, url: baseUrl + route });
  pilot.waitFor({ tabId: tab.id, networkIdle: true, idleMs: 500 });
  const diag = pilot.getDevtoolsData({
    tabId: tab.id,
    type: "all",
    detail: "summary",
    errorsOnly: true,
    excludeStatic: true,
    includePreserved: false,
    limit: 10
  });
  const consoleErrs = diag.consoleErrors || diag.console || [];
  const netErrs = diag.failedRequests || diag.network || [];
  if (consoleErrs.length > 0 || netErrs.length > 0) {
    const shotPath = `fail-${route.replace(/\W+/g, "_") || "home"}.webp`;
    pilot.screenshot({ tabId: tab.id, mode: "visible", format: "webp", quality: 75, path: shotPath });
    failures.push({
      route,
      consoleCount: consoleErrs.length,
      networkCount: netErrs.length,
      firstError: String(consoleErrs[0]?.text || netErrs[0]?.url || "").slice(0, 180),
      screenshot: shotPath
    });
  }
}
// Leave the group's primary tab open for reuse on the next turn/session.
return { tabId: tab.id, reused: Boolean(tab.reused), checked: routes.length, failed: failures.length, failures };
*/

// ============================================================================
// 2. HTTP Basic Auth + clean URL navigate before in-page fetch() checks
//    (Chrome blocks relative `fetch('/api/...')` if location.href still carries
//    embedded `user:pass@` credentials from the initial openTab.)
// ============================================================================
/*
const baseUrl = "https://staging.example.com";
const tab = pilot.openTab({
  url: baseUrl + "/admin/dashboard",
  agentName: "QA-Admin",
  username: "demo_user",
  password: "demo_password",
  waitMs: 1000
});

// Re-navigate to credential-free URL so Chrome allows relative fetch() in evaluate.
pilot.navigate({ tabId: tab.id, url: baseUrl + "/admin/dashboard", waitMs: 1000 });
pilot.waitFor({ tabId: tab.id, networkIdle: true, idleMs: 500 });

const endpoints = ["/admin/api/summary", "/admin/api/orders", "/admin/api/reports"];
const apiStatus = pilot.evaluate({
  tabId: tab.id,
  expression: `async (paths) => {
    const out = {};
    for (const p of paths) {
      const r = await fetch(p, { headers: { Accept: "application/json" } });
      const body = (await r.text()).slice(0, 160);
      out[p] = { status: r.status, preview: r.status >= 400 ? body : "ok" };
    }
    return out;
  }`,
  args: [endpoints]
});
return { tabId: tab.id, apiStatus };
*/

// ============================================================================
// 3. Exploratory snapshot -> conditional interaction -> graceful try/catch
// ============================================================================
/*
const tab = pilot.openTab({ url: "http://127.0.0.1:3000/login", agentName: "QA-Login" });

pilot.waitFor({ tabId: tab.id, networkIdle: true, idleMs: 400 });
const snap = pilot.snapshot({ tabId: tab.id, maxElements: 50 });

if (!snap.includes("Sign in")) {
  return { tabId: tab.id, alreadyLoggedIn: true, snippet: snap.slice(0, 300) };
}

pilot.fillForm({
  tabId: tab.id,
  fields: [
    { selector: "#email", value: "qa@example.com" },
    { selector: "#password", value: "test-pass" }
  ]
});

let submitError = null;
try {
  pilot.click({ tabId: tab.id, selector: "button[type=submit]", waitForText: "Dashboard" });
} catch (err) {
  submitError = String(err.message || err).slice(0, 200);
}

const afterText = pilot.evaluate({
  tabId: tab.id,
  expression: "() => (document.body.innerText || '').trim().slice(0, 300)"
});
return { tabId: tab.id, submitError, afterText };
*/

// ============================================================================
// 4. Responsive multi-viewport screenshot sweep (compact paths returned)
// ============================================================================
/*
const url = "http://127.0.0.1:3000/pricing";
const viewports = [
  { name: "desktop", width: 1440, height: 900, mobile: false },
  { name: "tablet", width: 768, height: 1024, mobile: true },
  { name: "mobile", width: 390, height: 844, mobile: true }
];
const tab = pilot.openTab({ url, agentName: "QA-Responsive", waitMs: 800 });
const shots = [];

for (const vp of viewports) {
  pilot.resizePage({ tabId: tab.id, width: vp.width, height: vp.height, mobile: vp.mobile });
  pilot.sleep(300);
  const outPath = `pricing-${vp.name}.webp`;
  pilot.screenshot({
    tabId: tab.id,
    mode: "visible",
    format: "webp",
    quality: 75,
    title: `Pricing (${vp.name} ${vp.width}x${vp.height})`,
    path: outPath
  });
  const hasOverflow = pilot.evaluate({
    tabId: tab.id,
    expression: "() => document.documentElement.scrollWidth > window.innerWidth"
  });
  shots.push({ viewport: vp.name, hasHorizontalOverflow: Boolean(hasOverflow), path: outPath });
}
return { tabId: tab.id, shots };
*/

// ============================================================================
// 5. Dynamic dispatch via `pilot.call()` + `await` compatibility
// ============================================================================
/*
const tab = await pilot.openTab({ url: "http://127.0.0.1:3000", agentName: "QA-Metrics" });
const metrics = await pilot.call("performanceMetrics", { tabId: tab.id });
const tabs = await pilot.call("browser_list_tabs");
console.log("open agent tabs:", tabs.length);
return {
  tabId: tab.id,
  openTabs: tabs.length,
  availableSdkMethods: pilot.methods().length,
  jsHeapUsedMB: metrics.jsHeapUsedMB ?? null,
  nodes: metrics.nodes ?? null
};
*/

// ============================================================================
// 6. Record flow & export Playwright (.spec.ts) starter for ~0-token reruns
//    After export: add `expect(...)` assertions + runtime error guards, and
//    replace `<SENSITIVE_VALUE>` with `process.env.*` or `storageState`.
//    (Main-frame steps only; iframe targets are rejected by Playwright export.)
// ============================================================================
/*
const tab = pilot.openTab({ url: "http://127.0.0.1:3000/orders", agentName: "QA-Recorder", waitMs: 600 });
pilot.recorderStart({ tabId: tab.id, title: "Create Order Flow" });
pilot.click({ tabId: tab.id, selector: "[data-testid=new-order]" });
pilot.type({ tabId: tab.id, selector: "#customer-name", text: "QA Test", clear: true });
pilot.click({ tabId: tab.id, selector: "button[type=submit]", waitForText: "Created" });
pilot.recorderStop({ tabId: tab.id });

const exported = pilot.recorderExport({ tabId: tab.id });
return {
  tabId: tab.id,
  stepCount: exported.recorder?.steps?.length ?? 0,
  exportErrors: exported.exportErrors ?? {},
  playwright: exported.playwright
};
*/

// ============================================================================
// 7. Parallel subagent worker using an isolated headless context
//    Pass a distinct `agentName` / `agentColor` per worker (or at top-level
//    `pilot_execute({ agentName, agentColor, code })`).
// ============================================================================
/*
const ctx = pilot.createContext({ name: "qa-worker-ops", headless: true });
let tabId = null;
try {
  const tab = pilot.openTab({
    contextId: ctx.contextId,
    url: "http://127.0.0.1:3000/admin/dashboard",
    agentName: "QA-Ops",
    agentColor: "blue"
  });
  tabId = tab.id;
  pilot.waitFor({ contextId: ctx.contextId, tabId, networkIdle: true, idleMs: 500 });
  pilot.screenshot({
    contextId: ctx.contextId,
    tabId,
    mode: "visible",
    format: "webp",
    quality: 75,
    overwrite: true,
    path: "qa-ops-dashboard.webp"
  });
  return { tabId, ok: true };
} catch (err) {
  return { ok: false, error: String(err.message || err).slice(0, 200) };
} finally {
  if (tabId !== null) {
    try { pilot.closeTab({ contextId: ctx.contextId, tabId }); } catch (_) {}
  }
  try { pilot.closeContext({ contextId: ctx.contextId }); } catch (_) {}
}
*/

// ============================================================================
// 8. Parallel subagents with dedicated Chrome Tab Groups & keep-alive reuse
//    Call pilot_execute once per subagent with distinct `agentName`/`agentColor`.
//    Each worker reuses its own group's tab across turns/sessions; if the user
//    closes a tab or group, the next openTab recreates it in that same group.
// ============================================================================
/*
// Subagent A: pilot_execute({ agentName: "QA-Ops", agentColor: "blue", code: ... })
const opsTab = pilot.openTab({ url: "http://127.0.0.1:3000/admin/dashboard", waitMs: 600 });
const opsSnap = pilot.snapshot({ tabId: opsTab.id, maxElements: 40 });
// Leave opsTab open inside "🤖 QA-Ops" so the next QA-Ops run reuses it.
return { group: "🤖 QA-Ops", tabId: opsTab.id, reused: Boolean(opsTab.reused), preview: opsSnap.slice(0, 200) };

// Subagent B (runs concurrently): pilot_execute({ agentName: "QA-Sales", agentColor: "purple", code: ... })
const salesTab = pilot.openTab({ url: "http://127.0.0.1:3000/admin/sales/orders", waitMs: 600 });
const salesSnap = pilot.snapshot({ tabId: salesTab.id, maxElements: 40 });
// Leave salesTab open inside "🤖 QA-Sales" so the next QA-Sales run reuses it.
return { group: "🤖 QA-Sales", tabId: salesTab.id, reused: Boolean(salesTab.reused), preview: salesSnap.slice(0, 200) };
*/
