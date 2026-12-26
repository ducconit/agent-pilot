# Agent Pilot CLI Reference

Use the standalone `agent-pilot` binary as the preferred interface when the
agent can run local commands: it is compact, deterministic, easy to script,
and measured output is typically much smaller than the equivalent MCP JSON-RPC
responses. It is suitable for shell, CI, test harnesses, and repetitive browser
workflows. It talks to the same local bridge as the MCP server and does not
require Node.js at runtime. Set `AGENT_PILOT_PORT` when the bridge is not on the
default port, or select it per command with `--port`/`--bridge-port`.

Use MCP when the host cannot spawn the binary, needs MCP schema discovery, or
requires an IDE/conversational tool lifecycle. Otherwise prefer CLI `batch`
for known sequences and `--format json` for individual commands.

## Fast path

```bash
# Start or verify Native Messaging Host & IPC socket (zero TCP port; service optional for WS fallback)
agent-pilot native-host status

# Always create a controlled tab first; capture the returned tab id
agent-pilot open http://127.0.0.1:3000

# Multi-agent isolation: name your own color-coded tab group (🤖 <AgentName>; default 🤖 Agent Pilot)
export AGENT_PILOT_PORT=58765 AGENT_PILOT_INSTANCE_ID=browser_... AGENT_PILOT_AGENT_NAME=Codex
agent-pilot open http://127.0.0.1:3000 --format json
agent-pilot check --tab 123                                     # console errors + failed API requests
agent-pilot wait --settle --quiet-ms 150 --tab 123              # MutationObserver quiet window
agent-pilot wait --network-idle --idle-ms 500 --tab 123
agent-pilot download "#export-link" -o /tmp/report.xlsx --tab 123
agent-pilot snapshot --diff --settle --tab 123                  # compact sticky-ref delta (+added/-removed/~changed)
agent-pilot snapshot --screenshot --tab 123 -o /tmp/som.png --format json
agent-pilot screenshot -i --som-color amber -o /tmp/som.png --tab 123
agent-pilot screenshot --mode full --format webp --quality 75 -o /tmp/full.webp --tab 123

# Machine-readable interaction output (add --settle --snapshot-diff or --include-snapshot for 1-round-trip updates)
agent-pilot open http://127.0.0.1:3000 --include-snapshot --format json
agent-pilot open http://127.0.0.1:3000/dashboard --tab 123 --format json
agent-pilot click '#submit' --tab 123 --settle --snapshot-diff --format json
agent-pilot click '#row-1' --dblclick --tab 123 --format json
agent-pilot key Ctrl+a Backspace 1 2 3 Enter --selector '#otp' --delay 25 --tab 123 --format json
agent-pilot navigate reload --ignore-cache --tab 123 --format json
agent-pilot evaluate "(el, v) => el.dataset.id + ':' + v" --arg "@1" --arg "ok" -o /tmp/eval.json --tab 123
agent-pilot screenshot -o /tmp/step-1.png --step "1/3" --title "Submit form" --desc "Clicked submit button" --highlight "@1" --caption-pos bottom --tab 123
agent-pilot close --tab 123 --format json
agent-pilot close 123 124 --format json
agent-pilot close --all --format json
agent-pilot emulate --theme dark --format json

# Prefer explicit targeting in multi-agent/browser sessions
agent-pilot snapshot --tab 123 --port 58766 --instance-id browser_... --format json
agent-pilot fill fields.json --tab 123 --port 58766 --instance-id browser_...
agent-pilot click '#submit' --tab 123 --port 58766 --instance-id browser_...

# Compact diagnostics
agent-pilot devtools status --tab 123

# Leave your group's primary tab open for reuse; close extra parallel tabs or when asked
agent-pilot close --tab 123
```

### Chrome Recorder flows

Use the extension-backed Recorder lifecycle for a compact, agent-controlled
user flow. The CLI is the preferred interface for recording because it keeps
the flow JSON on disk instead of returning a large step payload on every
browser action:

```bash
agent-pilot recorder start --tab 123 --title "Checkout flow"
agent-pilot click "[data-testid=add]" --tab 123
agent-pilot recorder stop --tab 123
agent-pilot recorder export --tab 123 --format json > checkout.recorder.json
agent-pilot recorder replay --file checkout.recorder.json --format json
agent-pilot recorder measure --file checkout.recorder.json --tab 123 --format json
```

`recorder import`, `state`, `edit`, and `clear` support JSON editing without
opening DevTools. `recorder export --tab 123 --format json` returns
`{ recorder, batch, playwright }`, where `.playwright` is a ready-to-edit
`.spec.ts` starter using Playwright locator precedence (`getByTestId` →
`getByRole` → `getByPlaceholder` → `locator`). For regression flows run
repeatedly, add `expect(...)` assertions, attach runtime error guards, and
replace any `<SENSITIVE_VALUE>` placeholders with `process.env.*` /
`storageState` before running via `npx playwright test` (~0 LLM tokens per
rerun). `recorder measure` combines trace start, flow replay and trace stop in
one CLI command. It requires a positive Chrome tab ID and returns a compact
trace by default; add `--include-events` for the full event summary. Imported
iframe/target, viewport, and advanced assertion steps remain in the exported
JSON but fail explicitly when the extension cannot replay them (Playwright
export is likewise limited to main-frame steps).

If `tabs` returns an empty list, it normally means no tab has been opened or granted to the `🤖 Agent Pilot` group (or your self-named `🤖 <AgentName>` group). Use `open`, or ask the user to move an existing tab into that group / attach it from the side panel. `agent-pilot tabs` prints `[groupTitle]` per tab (`groupTitle`/`groupColor` in `--format json`).

`--agent` / `--agent-name` (`AGENT_PILOT_AGENT_NAME`) isolates an agent's tabs into a deterministic color-coded Chrome Tab Group (`🤖 <AgentName>`, default `🤖 Agent Pilot`). `--agent-id` (`AGENT_PILOT_AGENT_ID`) sets the logical owner ID used for `tabOwners` isolation and owner-scoped `close --all`; when `--agent` is set without `--agent-id`, it auto-derives `agent:<lower>`.

`--port` is an alias for `--bridge-port` and applies to every browser command, including `tabs`, `open`, `cdp`, and `batch`. `--instance-id` pins dispatch to one connected Chrome process; an unknown explicit instance fails closed instead of falling back to the active browser. `AGENT_PILOT_INSTANCE_ID` provides the same pin for scripts that cannot add a flag.

## Choose the execution engine

- `snapshot`, `inspect`, `fill`, `type`, `scroll`, `wait`, and normal `evaluate` use the synthetic DOM path and do not need a debugger.
- `click` and `drag` are synthetic by default (coordinate-only `drag` auto-selects CDP and scales timeout dynamically `25s..120s`). Add `--via cdp` for cross-origin iframes, canvas, WebGL, or trusted input; use `--via auto` when fallback is desirable.
- `screenshot` of a background tab, `dialog`, `emulate`, `resize`, `network`, `trace`, `metrics`, and `heap` require CDP.
- Check availability with `agent-pilot cdp status --tab <id>` only before a CDP-dependent operation.

Never silently replace an explicit `--via cdp` failure. The command should report `CDP_UNAVAILABLE`; switch to synthetic input only when the task permits it.

## Batch for fewer round-trips

Put a complete test in a JSON file and run it once:

```json
{
  "actions": [
    {"action": "open", "url": "http://127.0.0.1:3000"},
    {"action": "wait_for_selector", "selector": "#app"},
    {"action": "fill_form", "fields": [{"selector": "#email", "value": "user@example.com"}]},
    {"action": "click", "selector": "button[type=submit]", "waitForSelector": ".success"},
    {"action": "screenshot", "path": "/tmp/agent-pilot-success.png"},
    {"action": "close"}
  ]
}
```

```bash
agent-pilot batch flow.json --format json
# Or stream JSON via stdin without creating a temp file:
agent-pilot batch - --format json <<'EOF'
{"actions":[{"type":"open","url":"http://127.0.0.1:3000"},{"type":"wait_for","networkIdle":true},{"type":"close"}]}
EOF
```

Batch `actions` must contain objects. For DevTools use `{ "type": "performance_metrics" }`, `{ "type": "performance_trace", "action": "start" }`, `{ "type": "performance_trace", "action": "stop" }`, or `{ "type": "heap_snapshot" }`; unsupported heap capture reports `HEAPPROFILER_UNAVAILABLE` rather than a fake fallback.

Use inline `waitMs`, `waitForSelector`, `waitForText`, or `includeSnapshot` (`--include-snapshot`) on navigation and interaction commands instead of a separate sleep/wait/snapshot command. Batch screenshots (`format: "png" | "jpeg" | "webp"`, `quality: 1..100`) and batch `evaluate` steps with `filePath` (restricted to the workspace or `/tmp`) are written to disk and return file paths rather than raw payloads unless explicitly requested.

## Screenshot annotations (text banner, arrows, callouts, badges, shapes & icons)

`agent-pilot screenshot` (and batch/MCP `screenshot` steps) can draw a step/title/description banner, highlight boxes, circles, directional arrows, text callouts, numbered step badges, vector status icons, spotlight dimming, and redactions directly onto the output image (`OffscreenCanvas`) without modifying page DOM:

- **Text banner flags**:
  - `--step <n|1/7>` (`step`): Step badge rendered on the banner (e.g. `STEP 1/7`).
  - `--title <text>` or `-c` / `--caption <text>` (`title` / `caption`): Bold banner heading.
  - `--description <text>` or `--desc <text>` (`description` / `subtitle`): Multi-line explanation (auto-wrapped up to 3 lines).
  - `--caption-pos <bottom|top>` (`captionPosition: "bottom" | "top"`): Place banner at the bottom (default) or top of the image.
- **Shapes, arrows, badges & icons** (repeatable flags or `;`-separated; `<target>` accepts `@ref`, CSS selector, or `x,y[,w,h]`; colors: `cyan`, `red`, `green`, `amber`, `purple`, `pink`, `#hex`):
  - `--highlight <selector|@ref>` (`highlightSelector` / `highlight`): Primary cyan highlight box.
  - `--box "<target>[|color][|dashed][:label]"` (`boxes`): Extra rectangles (e.g. `--box "@1|red|dashed:Trường bắt buộc"`).
  - `--circle "<target>[|color][|dashed][:label]"` (`circles`): Circle/ellipse around target (e.g. `--circle "#bell|amber:Thông báo"`).
  - `--arrow "<from->to|target>[|color][:label]"` (`arrows`): Vector arrow with white halo pointing to `<target>` or from `<from>` to `<to>` (e.g. `--arrow "@1->@2|cyan:Tiếp theo"` or `--arrow "#submit|red:Bấm vào đây"`).
  - `--callout "<target>:<text>[|color][|top|bottom|left|right]"` (`callouts`): Callout text box + arrow pointing to target edge (e.g. `--callout "@3:Bấm Đăng nhập|green|top"`).
  - `--badge "<n>:<target>[:label][|color]"` (`badges`): Numbered circular step badge (`1`, `2`, `3`...) at top-left of target (e.g. `--badge "1:@1:Nhập Email" --badge "2:@2:Nhập Mật khẩu"`).
  - `--icon "<check|error|warn|info|click>:<target>[:label][|color]"` (`icons`): Vector status icon or click-ripple cursor on target (e.g. `--icon "check:@1:Hợp lệ"` `--icon "error:#email:Sai định dạng"` `--icon "click:@3"`).
  - `--redact "<target>"` (`redact`): Permanently mask sensitive DOM elements or `x,y,w,h` coordinates with a solid `#0f172a` `[REDACTED]` block.
  - `--spotlight` (`spotlight: true`): Dim the surrounding page (`rgba(15, 23, 42, 0.56)`) while keeping all highlighted/annotated elements bright.
  - `--show-cursor` (`showCursor: true`) / `--cursor-target <target>` (`cursorTarget`): Viewport lock border is always hidden in captures/videos and the cursor is hidden by default. Enable `--show-cursor` to draw a crisp pointer cursor at `--cursor-target`, `--highlight`, or the last virtual cursor position (great for click-guide screenshots).
  - **Set-of-Marks (SoM) Interactive Overlay**: `--annotate-interactive` / `-i` (`annotateInteractive: true`) with optional `--som-color <amber|cyan|green|red|purple>` (`somColor`) automatically draws `@1`, `@2`, `@3`... badge pills and bounding boxes on interactive viewport elements. Or pass `agent-pilot snapshot --screenshot` / `-s` (`includeScreenshot: true`) to receive both the compact snapshot and SoM screenshot in one call.

## Compact DevTools & Virtual WebAuthn workflow

```bash
agent-pilot devtools status --tab 123
agent-pilot check --tab 123
agent-pilot console errors --tab 123
agent-pilot network list --current-nav --errors-only --exclude-static --summary --tab 123
agent-pilot webauthn add --protocol ctap2 --transport internal --tab 123
agent-pilot webauthn credentials --id <authenticatorId> --tab 123
agent-pilot metrics --bring-to-front --gc --tab 123
agent-pilot trace start --tab 123
agent-pilot trace stop --tab 123
agent-pilot heap capability --tab 123       # probe before doing heap work
agent-pilot heap baseline --tab -123 --file /tmp/base.heapsnapshot
agent-pilot heap diff --tab -123 --file /tmp/current.heapsnapshot
agent-pilot devtools heap-analyze --params '{"action":"summary","filePath":"/tmp/base.heapsnapshot"}'
agent-pilot devtools heap-analyze --params '{"action":"compare","baseFilePath":"/tmp/base.heapsnapshot","currentFilePath":"/tmp/current.heapsnapshot"}'
```

Heap support is explicit: call `heap capability` first. On ordinary extension-debugger tabs, requesting a raw `.heapsnapshot` via `--file` fails with `HEAPPROFILER_UNAVAILABLE`; omitting `--file` on `heap baseline`/`heap diff` falls back to `snapshotMode: "runtime-counters-fallback"` (tracking `jsHeapUsedMB`, `liveDomElements`, `detachedOrUncollectedNodes`, `documents`, and `jsEventListeners` deltas). Create an isolated context (`agent-pilot devtools context-create`), open its negative tab, and pass `--file` to capture a real `.heapsnapshot`; isolated tabs support baseline/diff and the saved file can be analyzed with `devtools heap-analyze`.

The `devtools` command also exposes the MCP-only operations that do not have a
separate top-level CLI command: `3p-list`, `3p-execute`, `webmcp-list`,
`webmcp-execute`, `pwa-probe`, `pwa-state`, `pwa-install`, `pwa-launch`, and
`pwa-uninstall`. Pass their MCP-shaped arguments through `--params`.

Extension-backed snapshot/screenshot operations on `data:` URLs return `DATA_URL_UNSUPPORTED` because Chrome does not inject the Agent Pilot content receiver into a `data:` document. Use an HTTP/localhost page for those operations. The isolated DevTools runtime can still inspect `data:` URLs for CDP/AX/CSS/video/heap operations.

The full DevTools bridge is available through CLI aliases as well as MCP:

```bash
agent-pilot devtools 3p-list --tab 123
agent-pilot devtools 3p-execute --tab 123 --params '{"toolName":"name","input":{}}'
agent-pilot devtools webmcp-list --tab 123
agent-pilot devtools webmcp-execute --tab 123 --params '{"toolName":"name","input":{}}'
agent-pilot devtools pwa-probe
agent-pilot devtools pwa-state --params '{"manifestId":"https://example.test/manifest.webmanifest"}'
agent-pilot devtools pwa-install --params '{"manifestId":"https://example.test/manifest.webmanifest"}'
agent-pilot devtools pwa-launch --params '{"manifestId":"https://example.test/manifest.webmanifest"}'
agent-pilot devtools pwa-uninstall --params '{"manifestId":"https://example.test/manifest.webmanifest"}'
agent-pilot devtools video-start --tab -123 --params '{"filePath":"/tmp/test.mp4","fps":10}'
agent-pilot devtools video-stop --tab -123
```

These operations use Chrome's native/private DevTools runtime. PWA commands still depend on a Chrome build exposing the browser-scoped PWA CDP domain; WebMCP and third-party tools depend on the page exposing those APIs.

CSS inspection is progressive to keep responses close to Chrome MCP's compact default:

- `agent-pilot devtools css --params '{"selector":"#app"}'` returns a compact summary with selected computed values and direct/inherited rule sources.
- Add `"detail":"computed"` plus `"groups":["layout","typography"]` or `"properties":["display","color"]` for targeted computed CSS.
- Add `"detail":"rules","includeInherited":true` for paginated cascade declarations, or `"detail":"full"` only for the complete payload.

For the complete command list and flags, see [cli-usage.md](cli-usage.md).

## Service and MCP commands

```bash
agent-pilot service install
agent-pilot service status
agent-pilot service restart
agent-pilot mcp                         # Default: Pure-Go Code Mode (2 tools: pilot_search, pilot_execute)
agent-pilot mcp --mode classic --bridge-port 58766   # Opt-in Classic mode (68 tools) on custom port
agent-pilot export-mcp mcp/agent-pilot --mode classic
agent-pilot export-mcp ~/.gemini/antigravity/mcp/agent-pilot --mode code
```

Use the generated files in `mcp/agent-pilot/` when configuring or validating an MCP client. If a client shows fewer capabilities than those schemas, refresh its provider/tool cache before debugging the extension.

For the complete decision table covering CLI/MCP, positive extension tabs,
negative isolated tabs, page-provided tools, capability errors, and token-safe
defaults, read [tool-routing.md](tool-routing.md).

## Extension lifecycle

Use the MCP extension manager or the corresponding bridge method to reload an unpacked extension. Avoid a disable/enable cycle: it can terminate the extension WebSocket and make the CLI appear broken until the bridge reconnects.
