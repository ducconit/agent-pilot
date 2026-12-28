# Agent Pilot MCP Reference

Use the MCP interface for conversational agents and IDEs. The MCP server runs over stdio (`agent-pilot mcp`) while the Go bridge and Chrome extension remain shared local services.

Two MCP server modes are supported:
- **Code Mode (default, Pure Go sandbox, no Node.js):** `agent-pilot mcp` exposes only 2 compact tools — `pilot_search` and `pilot_execute` (~97% smaller `tools/list` schema). Scripts run in an isolated Pure-Go Sobek JS sandbox with only `pilot.*` SDK methods and `console.log`/`warn`/`error` (no `fs`, `net`, `fetch`, `process`, or `require`). Supports loops, conditionals, filtering, `try/catch`, top-level `return`, `pilot.sleep(ms)`, `pilot.call(name, params?)`, `pilot.methods()`, and both sync (`pilot.openTab(...)`) and `await` syntax.
- **Classic Mode (opt-in):** `agent-pilot mcp --mode classic` (or `AGENT_PILOT_MCP_MODE=classic`) exposes all 68 discrete `browser_*` tools. Use only when step-by-step exploratory browsing or per-tool approval UIs are required.

### Code Mode workflow (default)

1. Call `pilot_search({})` for the category index, or `pilot_search({ query: "network" })` / `pilot_search({ names: ["openTab", "snapshot"] })` for exact parameter docs.
2. Run multi-step logic in `pilot_execute` and return only the filtered summary. **1 agent/subagent = 1 dedicated Chrome Tab Group** (`agentName` / `agentColor`): tab reuse is strictly scoped to that group across turns/sessions. Keep tabs in the background (do NOT pass `active: true` unless asked or measuring Web Vitals), leave your group's primary tab open so subsequent runs reuse it (if the user closes it, `pilot.openTab` recreates it automatically), and close only extra `newTab: true` tabs or isolated `contextId`s:

```js
const tab = pilot.openTab({ url: "http://127.0.0.1:3000", agentName: "QA-App" }); // background, auto-reuses group tab
pilot.waitFor({ tabId: tab.id, networkIdle: true });
const diag = pilot.getDevtoolsData({ tabId: tab.id, type: "errors", detail: "summary", errorsOnly: true, includePreserved: false });
return { tabId: tab.id, reused: Boolean(tab.reused), ok: diag.summary?.ok, consoleErrors: diag.summary?.consoleErrors ?? 0, failedRequests: diag.summary?.failedNetworkRequests ?? 0 };
// Leave the group's primary tab open for reuse; close only extra newTab:true tabs or isolated contexts.
```

Guardrails enforced automatically: script size cap (`256 KiB`), hard timeout (`timeoutMs`, default `60000`, max `300000`), tool-call quota (`maxCalls`, default `150`, max `500`), log/output caps, `unclosedTabIds` + `failedCall` reporting on failure, and bridge secret redaction.

Practical Code Mode rules (see [codemode-examples.js](../examples/codemode-examples.js) and [subagent-qa-playbook.md](../templates/subagent-qa-playbook.md) for dual-track Regular Tab vs Incognito Context templates, SDK mini-cheatsheet, and 9 full patterns):
- **Visible UI default & 2-Track split (Regular Tab vs Incognito Context):** Always keep browser UI visible by default — NEVER pass `headless: true` unless the user explicitly asks for headless mode or the run is in headless CI.
  - **Track A — Regular Tab (`Tab thường` / Chrome Tab Group, Default):** For parallel subagents sharing one login, pass a distinct `agentName` and optional `agentColor` on `pilot_execute` or `pilot.openTab` (NO `createContext`, NO `active: true`) so the user can watch every agent live in its own colored group and share cookies/reusable tabs without conflict. Leave the group's primary tab open for reuse.
  - **Track B — Incognito / Isolated Context (`Tab ẩn danh`, Visible UI `headless: false`):** Use `pilot.createContext({ name, headless: false })` ONLY when workers need separate cookies/logins on the same domain (RBAC/multi-account), clean unauthenticated flows, or when the Chrome extension is disconnected. Always pass `ctx.contextId` and close contexts in `finally`.
- **Discover before guessing:** Call `pilot_search({ names: [...] })` when unsure of a method/param or after a bridge upgrade (`resizePage`, not `setViewport`; `evaluate` takes `expression`/`script`). Call `pilot.snapshot({ tabId })` before interacting with unfamiliar forms instead of guessing selectors in retry loops, and prefer `waitFor` / `settle: true` over `pilot.sleep`.
- `pilot.*` calls are synchronous and return plain values, not Promises — wrap failures in `try/catch` (do not call `.catch()` or `.then()`).
- Keep `return` compact (`< 2 KB`): slice `innerText` / error bodies inside JS and return counts, statuses, and screenshot file paths rather than raw page dumps. Inside `pilot.evaluate` `fetch()`, check `res.ok` and `content-type` before calling `res.json()`. On >512 KB overflow, inspect `largestFields` in the error envelope to trim the exact offending key.
- Omit `path` / `filePath` on temporary screenshots and DevTools reports so they auto-save to the OS temp directory (prevents `Access denied`, hidden dot-directory, and `EEXIST` errors).
- After opening a page with HTTP Basic Auth (`openTab({ url, username, password })`), call `pilot.navigate({ tabId, url })` to the credential-free URL before running relative `fetch('/...')` inside `pilot.evaluate` (Chrome rejects relative `fetch` while `location.href` still contains embedded credentials).
- **Round-1 → Round-2+ Regression Gate:** For flows that will run repeatedly, turn on `pilot.recorderStart({ tabId })` during exploration and read `pilot.recorderExport({ tabId }).playwright` (main-frame scope; or promote the passing script directly) into a persistent Playwright `.spec.ts` test; add `expect(...)` assertions and replace `<SENSITIVE_VALUE>` with `process.env.*` / `storageState` so Round-2+ regression reruns cost ~0 LLM tokens.

The generated schemas in `mcp/agent-pilot/` are authoritative. This repository currently exports 68 schema files; clients that show an older count or omit newer actions are using a stale provider cache. `browser_run_actions.actions` is an array of action objects (`{"type":"click",...}`), not an array of strings.

If a call fails with a bridge/extension error or when multiple Chrome instances are connected, query `http://127.0.0.1:<port>/health` and confirm the MCP/bridge port plus `clients[].instanceId`, `clients[].bridgePort`, `clients[].extensionVersion`, and `clients[].extensionBuildId`. If the MCP connector reports a different port or build than `/health`, it is stale or attached to another bridge; select the port explicitly with `agent-pilot mcp --bridge-port <port>` and refresh the connector schema. Every MCP response includes compact `_meta` provenance (`bridgePort`, bridge version, instance, extension version/build when available).

## Minimal workflow

Use `browser_run_actions` for a complete test whenever the steps are known in advance:

```json
{
  "actions": [
    {"action": "open", "url": "http://127.0.0.1:3000"},
    {"action": "wait_for_selector", "selector": "#app"},
    {"action": "fill_form", "fields": [{"selector": "#email", "value": "user@example.com"}]},
    {"action": "click", "selector": "button[type=submit]", "waitForSelector": ".success"},
    {"action": "devtools", "detail": "summary", "errorsOnly": true, "excludeStatic": true},
    {"action": "screenshot", "path": "/tmp/agent-pilot-success.png"},
    {"action": "close"}
  ],
  "stopOnError": true
}
```

For exploratory work, call `browser_open_tab`, save the returned `tabId`, and pass it explicitly to subsequent tools. Do not use `browser_list_tabs` as a required preflight; an empty result is expected when no Agent Pilot tab exists.

For a compact DevTools batch, use action objects:

```json
{
  "actions": [
    {"type": "performance_metrics"},
    {"type": "performance_trace", "action": "start"},
    {"type": "performance_trace", "action": "stop"},
    {"type": "heap_snapshot", "stopOnError": false}
  ]
}
```

## Tool selection

| Need | MCP tool |
| --- | --- |
| Open/navigate/back/forward/reload/close/list | `browser_open_tab` (`agentName`, `agentColor` — auto-populated from `initialize` `clientInfo.name`), `browser_navigate` (`action: "url"\|"back"\|"forward"\|"reload"`, `ignoreCache`, `initScript`, `handleBeforeUnload`), `browser_close_tab`, `browser_list_tabs` (returns `groupTitle`, `groupColor`) |
| Multi-browser instance discovery & routing | `browser_list_instances`, `browser_select_instance` (`instanceId`) |
| Persistent agent session & visual busy lock | `browser_start_session` (`name`), `browser_end_session` (`closeTab`), `browser_set_busy` (`busy`, `action`) |
| Batch action pipeline (multi-step single round-trip) | `browser_run_actions` (`actions: [{type/action, ...}]`, `agentName`, `agentColor`, `stopOnError`, `omitDataUrls`) |
| Find interactive controls / accessibility snapshot | `browser_snapshot` (`diff: true` / `snapshotDiff: true` for sticky-ref deltas, `resetBaseline`, `diffThreshold`, `settle: true`, `quietMs`, `settleTimeoutMs`, `includeScreenshot: true` for SoM) |
| Inspect one element / sample pixel color | `browser_get_element` (`includeStyles`), `browser_pick_color` (`x`, `y`) |
| Evaluate JS with `@ref`/selector args or disk I/O | `browser_evaluate` (`script` or `sourcePath`, `args: ["@1", ...]`, `filePath`, `waitMs`/`sleepMs`, `waitForSelector`, `waitForText`) |
| Fill several form fields / upload files | `browser_fill_form` (`fields`), `browser_upload_file` (`files`, `selector`, `via: "auto"\|"cdp"`) |
| Mouse & keyboard interaction | `browser_click` (`dblClick: true`, `via`), `browser_type` (`clear`, `pressEnter`), `browser_scroll` (`deltaX`, `deltaY`), `browser_hover` (`selector`, `via`), `browser_drag` (`from`, `to`, `fromX`, `fromY`, `toX`, `toY`, `steps`, `holdMs`, `via`), `browser_press_key` (`key`, `selector`, `eventType`, `modifiers`) |
| Wait for DOM state / settle / JavaScript dialogs | `browser_wait_for` (`selector`, `text`, `state`, `settle: true`, `quietMs`, `settleTimeoutMs`, `networkIdle`, `timeoutMs`), `browser_handle_dialog` (`accept`, `promptText`) |
| Device emulation & viewport resizing | `browser_emulate` (`device`, `viewport`, `userAgent`), `browser_resize_page` (`width`, `height`, `deviceScaleFactor`, `mobile`) |
| Isolated multi-tenant browser contexts | `browser_create_context` (`name`), `browser_list_contexts`, `browser_close_context` (`contextId`) |
| Screenshot (`png`/`jpeg`/`webp` + banner/highlight/arrows/badges/icons/SoM, borderless by default) | `browser_screenshot` (`format`, `quality`, `path`, `step`, `title`/`caption`, `description`, `captionPosition`, `highlightSelector`, `arrows`, `callouts`, `badges`, `boxes`, `circles`, `icons`, `redact`, `spotlight`, `showCursor`, `cursorTarget`, `annotateInteractive`, `somColor`, `clip`) |
| Native MP4 screen recording (screencast, borderless by default) | `browser_screencast_start` (`filePath`, `fps`, `showCursor`, `tabId`), `browser_screencast_stop` (`tabId`) |
| Console/network/metrics, HTTP bodies & DevTools health | `browser_devtools_status`, `browser_get_devtools_data` (`msgid`, `includePreserved`, `navigationId`), `browser_list_network_requests`, `browser_get_network_request` (`requestId`, `filePath`), `browser_get_css_styles` (`detail: "summary"\|"computed"\|"rules"\|"full"`) |
| Human UI Feedback Studio (Channel A / Channel B) | `browser_get_pending_feedback` (`limit`, `sessionId`, `clear`), `browser_wait_for_feedback` (`timeout`) |
| Virtual WebAuthn / Passkey testing | `browser_webauthn` (`enable`, `addAuthenticator`, `getCredentials`, `setUserVerified`, `clearCredentials`, `removeAuthenticator`, `disable`) |
| Trace / Web Vitals / heap analysis | `browser_performance_trace`, `browser_performance_metrics`, `browser_heap_capability`, `browser_take_heapsnapshot`, `browser_analyze_heapsnapshot` |
| Advanced DevTools & Service Workers | `browser_lighthouse_audit`, `browser_lighthouse_analyze_audit`, `browser_performance_analyze_insight`, `browser_accessibility_snapshot`, `browser_service_workers` |
| Progressive Web Apps (PWA) | `browser_get_os_app_state`, `browser_install_pwa`, `browser_launch_pwa`, `browser_uninstall_pwa` |
| WebMCP & 3P Developer Tools | `browser_list_webmcp_tools`, `browser_execute_webmcp_tool`, `browser_list_3p_developer_tools`, `browser_execute_3p_developer_tool` |
| Extension lifecycle | `browser_manage_extensions` (`action: "list"\|"setEnabled"\|"toggle"\|"install"\|"reload"\|"triggerAction"\|"uninstall"`) |
| Chrome Recorder flow | `browser_recorder_start/stop/state/replay/measure/export/import/edit/clear` (9 tools: `browser_recorder_start`, `browser_recorder_stop`, `browser_recorder_state`, `browser_recorder_replay`, `browser_recorder_measure`, `browser_recorder_export`, `browser_recorder_import`, `browser_recorder_edit`, `browser_recorder_clear`) |

## Token-efficient observation

Start with the smallest response that answers the question:

```json
{
  "tabId": 123,
  "type": "all",
  "detail": "summary",
  "errorsOnly": true,
  "excludeStatic": true,
  "includePreserved": false,
  "limit": 20
}
```

`browser_get_devtools_data` supports `detail: "summary" | "standard" | "full"`, `errorsOnly`, `excludeStatic`, `filterOrigin`, `includeHeaders`, `includePreserved`, `navigationId`, `msgid`, `limit`, and `clear`. Pass `includePreserved: false` to restrict Console/Network entries to the latest navigation (`navigationId`), or pass `msgid` to inspect a specific Console message's full `args` and stack trace. Use `full` or `includeHeaders` only when drilling into a known failure.

Prefer `browser_snapshot` with a bounded `maxElements` and `waitForSelector` over raw HTML, or pass `includeSnapshot: true` directly on `browser_open_tab`, `browser_navigate`, `browser_click`, `browser_type`, `browser_fill_form`, `browser_upload_file`, `browser_scroll`, `browser_hover`, `browser_drag`, or `browser_press_key` to save a round-trip. Prefer `browser_get_element` with `includeStyles: false`; enable styles only for UI or contrast inspection. Screenshots/videos/DevTools reports default to the OS temp directory (`<os.tmpdir()>/agent-pilot/artifacts/`, cleared on reboot): omit `path`/`filePath`/`outputDirPath` for temporary test checks so disk stays clean, and pass an explicit project or destination path only for long-term evidence/deliverables (supports `format: "png" | "jpeg" | "webp"` and `quality: 1..100`); request `base64: true` only when the image must remain inline. For large `browser_evaluate` outputs, pass `filePath` so the Go bridge writes the JSON result to disk and returns compact metadata (`savedPath`, `bytes`).

## CDP and capability boundaries

- Synthetic DOM actions do not require CDP and are safer for ordinary pages.
- Use `via: "cdp"` for trusted input, cross-origin frames, canvas, and WebGL. Use `via: "auto"` when a synthetic fallback is acceptable.
- CDP-dependent actions can fail if another debugger is attached. Check `browser_devtools_status` only when the requested operation needs CDP.
- HeapProfiler is not available on ordinary extension-debugger tabs. Requesting a raw `.heapsnapshot` `filePath` returns `HEAPPROFILER_UNAVAILABLE`; omitting `filePath` on baseline/diff falls back to `snapshotMode: "runtime-counters-fallback"`. Use an isolated DevTools context when a real `.heapsnapshot` file is required.
- Call `browser_heap_capability` first. Ordinary tabs report `supported:false`; isolated negative-tab IDs report real `snapshot`, `baseline`, `diff`, and `collectGarbage` support. Pass `filePath` to `browser_take_heapsnapshot`, then use `browser_analyze_heapsnapshot` for summary/query/retainers/constructor compare.
- Treat `HEAPPROFILER_UNAVAILABLE` or protocol `-32601` as an explicit capability boundary; do not interpret `runtime-counters-fallback` metrics as a V8 heap graph.
- `browser_get_css_styles` is compact by default (`detail: "summary"`). Use `detail: "computed"` with `groups`/`properties`, `detail: "rules"` with `includeInherited`, or `detail: "full"` only when the complete cascade is needed. The response reports direct rules and inherited sources separately.
- Lighthouse uses a bounded runtime budget inside the per-lane concurrent DevTools worker (`ping`/`cancel` run out-of-band). A timed-out audit cancels only its own lane without killing other agents' concurrent DevTools sessions; the worker is restarted only if it stops responding to `ping`. A timed-out audit should be retried once only after inspecting the returned error. `browser_accessibility_snapshot` uses a separate path and remains callable after audit recovery.
- Extension-backed snapshot/screenshot and batch capture on `data:` URLs return `DATA_URL_UNSUPPORTED`: Chrome does not inject the Agent Pilot content receiver into a `data:` document. Use HTTP/localhost for those operations; the isolated DevTools runtime can inspect `data:` URLs through CDP.
- Native MP4 screencast, PWA install/launch/uninstall, WebMCP and third-party developer-tool discovery/execution are exposed in both MCP and CLI. Availability of PWA/WebMCP remains dependent on the Chrome build/page APIs.
- Chrome Recorder flows are exposed in both MCP and CLI. The extension records navigation, clicks, input changes, Enter keys and settled viewport scroll positions. Import/export preserves the JSON fields; unsupported iframe/target, viewport and advanced assertion steps fail explicitly on replay. Use `browser_recorder_measure` with a positive Chrome tab ID for trace → replay → trace stop in one call; it returns compact trace data by default and accepts `includeEvents: true` for raw event summaries.

## Extension manager actions

`browser_manage_extensions` supports:

```text
list | setEnabled | toggle | install | reload | triggerAction | uninstall
```

Use `reload` for an unpacked extension update. Do not implement reload as `setEnabled(false)` followed by `setEnabled(true)`, because that can drop the bridge connection. `triggerAction` must target the enclosing tab, not a page/webview target.

## Session isolation and cleanup

- Only tabs in the default `🤖 Agent Pilot` group or a self-named per-agent group (`🤖 <AgentName>`) are visible to page tools.
- MCP captures `clientInfo.name` during `initialize` to automatically name and color-code the session's tab group; pass `agentName` / `agentColor` on `browser_open_tab` or `browser_run_actions` to override it. `browser_list_tabs` reports `groupTitle` and `groupColor` per tab.
- Tab ownership (`tabOwners`) is persisted in `chrome.storage.session` across service worker restarts so anonymous callers cannot hijack or bulk-close another agent's tabs.
- Context tabs for isolated sessions use negative IDs; do not confuse context isolation with tab-group isolation.
- Never close another agent's tab. Keep your own group's primary tab open for reuse across turns/sessions (if the user closes it, `browser_open_tab` recreates it in the same group); close mainly extra parallel tabs (`newTab: true`), isolated contexts (`browser_close_context`), or when cleanup is explicitly requested.
- For independent login state, create a browser context and pass its `contextId`; use a fresh snapshot after navigation.

## Setup and schema refresh

Run `agent-pilot mcp` (Code Mode, default, 2 tools) or `agent-pilot mcp --mode classic` (Classic, 68 tools) in the MCP client configuration. If the client exposes an old tool list, rebuild/export the schemas (`--mode classic` is **required** when exporting to `mcp/agent-pilot/` — omitting `--mode classic` defaults to `code` and prunes all 68 Classic schema files!) and refresh the client/provider cache:

```bash
npm run build:cli
./cli/agent-pilot export-mcp --mode classic mcp/agent-pilot
```

See [setup.md](setup.md) for client-specific configuration and [architecture-and-server.md](architecture-and-server.md) for bridge, REST, and concurrency details.

For the complete decision table covering CLI/MCP, positive extension tabs,
negative isolated tabs, page-provided tools, capability errors, and token-safe
defaults, read [tool-routing.md](tool-routing.md).
