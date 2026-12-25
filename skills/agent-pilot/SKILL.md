---
name: agent-pilot
description: Control browser tabs and web applications through Agent Pilot using either its standalone CLI or MCP tools. Use for browser automation, web testing, screenshots, DOM inspection, DevTools diagnostics, and extension lifecycle tasks.
---

# Agent Pilot

Browser automation bridge backed by a Chrome MV3 extension. Same bridge serves both interfaces:
- [CLI workflow](references/cli.md) — **preferred default** (smaller output, deterministic, CI/shell-friendly).
- [MCP workflow](references/mcp.md) — conversational agents & IDEs without shell access.
- More: [tool-routing.md](references/tool-routing.md), [cli-usage.md](references/cli-usage.md), [setup.md](references/setup.md), [architecture-and-server.md](references/architecture-and-server.md), [batch-flow-example.json](examples/batch-flow-example.json), [codemode-examples.js](examples/codemode-examples.js).

Prefer `agent-pilot` on `PATH`; release bundles also ship `scripts/agent-pilot` (`agent-pilot.exe` on Windows).

## Core safety rules

1. **Tab group isolation:** Only tabs in default `🤖 Agent Pilot` or self-named `🤖 <AgentName>` groups are controllable. Pass `--agent "<name>"` / `AGENT_PILOT_AGENT_NAME` on CLI (or `agentName` on MCP; auto-detected from `initialize` `clientInfo.name`). Empty `tabs` means no controlled tab exists yet—call `open` first.
2. **Explicit `tabId`, background by default & per-group tab reuse:** Each agent/subagent owns its dedicated `🤖 <AgentName>` Chrome Tab Group and reuses tabs strictly inside its own group. Capture `tabId` from `open`/`browser_open_tab` and pass it to subsequent calls. Positive ID = extension tab; negative ID = isolated DevTools context. Never mix them. **Do NOT pass `active: true`** unless the user asks or you are measuring Web Vitals (`FCP`/`LCP`) — background tabs execute DOM/CDP silently without stealing focus. `openTab` / `browser_open_tab` auto-reuses your group's idle tab (pass `newTab: true` / `--new-tab` only for parallel tabs).
3. **Keep-alive by default (cleanup only extras):** Leave your group's primary tab open when done so the next turn/session reuses it without recreating groups — if the user closes that tab/group, `open`/`openTab` automatically recreates it in the same group. Close only extra parallel tabs (`newTab: true`) or isolated headless contexts (`closeContext`), or when the user asks to clean up (`close --tab <id>`, `close <id1> <id2>`, `close --all`, or batch `close`). Closing ungroups the tab first so Chrome dissolves the tab group cleanly.
4. **Extension reload:** Use `extensions reload`; never disable/enable as a reload workaround.
5. **Input engine:** Synthetic DOM is default; use `--via cdp` only for trusted input, cross-origin iframes, canvas/WebGL, background screenshots, tracing, metrics, or heap.

## 1-Page CLI Cheat Sheet

Set env once per shell to avoid repeating flags:

```bash
export AGENT_PILOT_PORT=58765
export AGENT_PILOT_INSTANCE_ID=browser_...   # from GET /health -> clients[0].instanceId
export AGENT_PILOT_AGENT_NAME=MyAgent        # color-coded tab group "🤖 MyAgent"
```

Global `--format json` works on every CLI command (for `screenshot`, `--format webp|png|jpeg` sets image format).

```bash
# 1. Verify bridge once per workflow
curl -sS http://127.0.0.1:${AGENT_PILOT_PORT:-58765}/health

# 2. Tabs & navigation
agent-pilot open http://127.0.0.1:3000 --format json            # add --active for Core Web Vitals (LCP/FCP)
agent-pilot open http://127.0.0.1:3000/page --tab 123           # reuse tab
agent-pilot navigate reload --ignore-cache --tab 123
agent-pilot tabs --format json
agent-pilot close --tab 123                                     # or: close --all

# 3. Known multi-step flows (1 round-trip, no temp file)
agent-pilot batch - --format json <<'EOF'
{"actions":[
  {"type":"open","url":"http://127.0.0.1:3000"},
  {"type":"wait_for","networkIdle":true,"idleMs":500},
  {"type":"click","selector":"#submit","includeSnapshot":true},
  {"type":"screenshot","path":"/tmp/out.webp","format":"webp","quality":75},
  {"type":"close"}
]}
EOF

# 4. Observe & wait (avoid blind sleeps — prefer settle + diff!)
agent-pilot snapshot --tab 123                                  # full baseline; add --screenshot (-s) for SoM image
agent-pilot snapshot --diff --settle --tab 123                  # compact +added/-removed/~changed delta (sticky @refs)
agent-pilot wait --settle --quiet-ms 150 --tab 123              # event-driven DOM quiet window (or --network-idle)
agent-pilot click "@1" --settle --snapshot-diff --tab 123       # click + settle + delta in 1 round-trip
agent-pilot type "#email" "a@b.com" --clear --enter --tab 123
agent-pilot key Ctrl+a Backspace 1 2 3 Enter --selector "#otp" --tab 123

# 5. Evaluate JS & authenticated file download (Excel/CSV/PDF)
agent-pilot evaluate "(el) => el.innerText" --arg "@1" -o /tmp/eval.json --tab 123
agent-pilot evaluate -f ./extract.js -o /tmp/out.json --tab 123
agent-pilot download "#export-link" -o /tmp/report.xlsx --tab 123   # or direct URL; max 20 MiB

# 6. Token-efficient diagnostics (use `check` first!)
agent-pilot check --tab 123                                     # console errors + failed API requests (1 call)
agent-pilot console errors --tab 123
agent-pilot network list --current-nav --errors-only --exclude-static --summary --tab 123
agent-pilot metrics --bring-to-front --gc --tab 123

# 7. Screenshots (omit -o for temp checks -> OS temp dir; pass -o only for long-term files!)
agent-pilot screenshot --mode visible --format webp --quality 75 --tab 123
agent-pilot screenshot --mode full --format webp --quality 75 -o ./evidence/full.webp --tab 123
agent-pilot screenshot -i --som-color amber --tab 123           # Set-of-Marks @1,@2...
```

> **Tip:** Prefer `--format webp --quality 75` and view images at `MediaResolution: medium` first; escalate to `high` only when inspecting tiny text or pixel-level CSS issues. **Storage rule:** Omit `-o`/`path`/`filePath` for temporary test screenshots, videos, and DevTools reports so they auto-save to the OS temp directory (reclaimed on reboot, zero disk clutter); pass an explicit project/destination path only for artifacts kept long-term.

## Screenshot annotations (`OffscreenCanvas`, zero DOM mutation)

Viewport lock border is always hidden in screenshots and screencasts; virtual cursor is hidden by default (`--show-cursor` / `showCursor: true` opts in, and `--cursor-target <target>` / `cursorTarget` aims the pointer for click guides).
Banner: `--step "1/5"`, `--title` / `-c`, `--description` / `--desc`, `--caption-pos bottom|top`.
Overlays (`<target>` = `@ref`, CSS selector, or `x,y[,w,h]`): `--highlight`, `--box "<t>|color|dashed:label"`, `--circle`, `--arrow "<from->to|t>|color:label"`, `--callout "<t>:text|color|top|bottom|left|right"`, `--badge "<n>:<t>:label|color"`, `--icon "<check|error|warn|info|click>:<t>"`, `--redact "<t>"`, `--spotlight`, `--show-cursor`, `--cursor-target "<t>"`, `-i`/`--annotate-interactive` + `--som-color amber|cyan|green|red|purple`.

## Capability notes

- **Heap:** Ordinary extension tabs return `HEAPPROFILER_UNAVAILABLE` when a `.heapsnapshot` `filePath` is requested. Omitting `--file` on `heap baseline`/`diff` falls back to `snapshotMode: "runtime-counters-fallback"`. Probe with `heap capability --tab <id>`; use an isolated negative tab for real V8 `.heapsnapshot` + `devtools heap-analyze`.
- **`data:` URLs:** Extension page capture fails with `DATA_URL_UNSUPPORTED`. Use HTTP/localhost or an isolated DevTools context.
- **Advanced DevTools (CLI & MCP):** `devtools 3p-list|3p-execute`, `webmcp-list|webmcp-execute`, `pwa-probe|pwa-state|pwa-install|pwa-launch|pwa-uninstall`, `video-start|video-stop`, `css`, `ax`, `audit`, `trace-insight`, `workers`, plus `webauthn`, and `recorder start|stop|state|replay|measure|export|import|edit|clear`.
- **MCP:** **Pure-Go Code Mode (`agent-pilot mcp`) is the default** — exposes 2 sandboxed tools (`pilot_search`, `pilot_execute`) instead of 68 schemas (pass `--mode classic` or `AGENT_PILOT_MCP_MODE=classic` only if you need Classic 68-tool mode). In Classic mode, use `browser_run_actions` for sequences, `includeSnapshot: true` on actions, and `includePreserved: false` / `navigationId` / `msgid` on `browser_get_devtools_data`. Authoritative schemas live under `mcp/agent-pilot/`. For **parallel subagents/workers** sharing one login, prefer visible **Chrome Extension Tab Groups** (pass a distinct `agentName` + optional `agentColor` on `pilot_execute` or `pilot.openTab`, NO `createContext`) so the user can watch every agent live in its own colored group and share cookies/reusable tabs without conflict. Use `pilot.createContext({ name })` ONLY when parallel workers need separate cookies/logins on the same domain (RBAC/multi-account; default `headless: false` keeps the window visible, pass `headless: true` only for hidden/CI runs) and always close contexts in `finally`. `pilot.*` calls are synchronous (`try/catch`, not `.catch()`/`.then()`), and return payloads should stay compact. Do not send stateful calls (`screenshot`, `close`) concurrently on the same tab.
- **Promote to Playwright:** Use Agent Pilot (Code Mode or CLI) to explore and verify a flow once; for repeated regression checks, export a `.spec.ts` starter via `recorderStart`/`recorderExport` (field `.playwright`, main-frame scope) or promote the verified script into Playwright (`npx playwright test`) with `expect(...)` assertions and `process.env.*` / `storageState` (replacing `<SENSITIVE_VALUE>`) so subsequent runs cost ~0 LLM tokens.
- **Stale MCP connector:** Compare connector metadata with `GET /health` (`port`, `version`, `clients[].extensionBuildId`); refresh/export schemas before debugging the extension.
