# ❓ Questions & Answers (Q&A)

This document answers the most frequently asked questions regarding **Agent Pilot**, covering architecture, Hybrid Native Messaging IPC, AI assistant integration, and practical Web QA workflows.

::: info Stability First Notice
Agent Pilot is feature-complete for end-to-end browser automation, visual QA/QC, and deep web debugging. Future work focuses on stability, security, and browser/OS compatibility.
:::

---

## 1. General & Architecture Questions

### Q1: What makes Agent Pilot different from standard Chrome MCP?

Standard Chrome MCP servers often launch a separate browser window, steal active mouse/keyboard focus, emit verbose DOM trees, and require AI agents to write ad-hoc Python scripts (`Pillow`/`OpenCV`) to annotate screenshots.

**Agent Pilot** solves this with:
1. **Zero Focus Stealing & Per-Agent Tab Groups**: Runs inside your existing Chrome profile in isolated background tab groups (`🤖 <AgentName>`), preserving cookies and logins.
2. **Portless Hybrid Native Messaging IPC**: Connects via `~/.agent-pilot/bridge.sock` (`0600`) with zero open TCP port and zero `systemd`/`launchd` daemon required (automatic WebSocket `58765` fallback).
3. **Extreme Token Efficiency**: Default Pure-Go MCP Code Mode (`-96.9%` schema), sticky-ref snapshot diffs (up to `-71.9%` multi-turn payload), and event-driven `MutationObserver` auto-settle.
4. **Built-in Visual QA & Diagnostics**: Native Set-of-Marks annotated screenshots (`-i`), Chrome-native MP4 video recording (zero FFmpeg), Lighthouse audits, V8 Heap diffing, and Playwright export.

---

### Q2: Hybrid Native Messaging IPC vs. WebSocket `58765` fallback — which should I use?

- **Native Messaging IPC (Primary, default):** Zero open TCP ports, zero background daemon (`systemd`/`launchd`/Task Scheduler), OS `flock`/`LockFileEx` Master/Relay failover across Chrome profiles, and peer UID + symlink verification before dialing. Registered automatically by `npx -y github:ducconit/agent-pilot install` or `agent-pilot native-host install`.
- **WebSocket `127.0.0.1:58765` (Automatic fallback):** Used only when Native Messaging is unavailable, disabled (`AGENT_PILOT_TRANSPORT=ws`), or when you explicitly target a custom port (`AGENT_PILOT_PORT=58766` for isolated E2E suites).

---

### Q3: MCP Code Mode vs. Classic Mode — what is the difference?

- **Code Mode (Default, `agent-pilot mcp`):** Embeds a Pure-Go `grafana/sobek` JS sandbox exposing just **2 tools** (`pilot_search`, `pilot_execute`). Cuts `tools/list` schema by **96.9%** (`67,620 B` → `2,077 B`) and executes loops, filtering, conditionals, and `try/finally` cleanup in a single turn with zero Node.js.
- **Classic Mode (Opt-in, `agent-pilot mcp --mode classic` or `AGENT_PILOT_MCP_MODE=classic`):** Exposes all **68 discrete `browser_*` tools**. Use only when your client needs per-tool approval dialogs.

---

### Q4: How does Agent Pilot achieve major context token reductions?

Four mechanisms stack together:
1. **MCP Code Mode (`-96.9%` schema):** Only 2 tools advertised instead of 68.
2. **Sticky-Ref DOM/AX Snapshot Diffs (`--diff` / `snapshotDiff: true`):** Returns only `+added`, `-removed`, `~changed` elements while keeping `@1, @2` refs sticky across DOM mutations (**up to `-71.9%`** multi-turn payload).
3. **Event-Driven Auto-Settle (`--settle` / `settle: true`):** Waits for `MutationObserver` quiet windows instead of polling or blind sleeps.
4. **Compact Batch Execution & CLI:** Runs multi-step flows in 1 call (`agent-pilot batch - --format json` or `pilot_execute`), auto-saving screenshots to disk instead of dumping base64 into context.

---

### Q5: Does Agent Pilot require paid subscriptions or separate API keys?

**No.** Agent Pilot is 100% free and open-source under the Apache License 2.0. The Go CLI/Native Host, Chrome extension, and embedded DevTools runtime run completely locally with zero telemetry.

---

### Q6: Which browsers are supported?

Google Chrome (Manifest V3) is the primary target, alongside Chromium-based browsers supporting Manifest V3, Native Messaging, and Side Panel:
- **Google Chrome** (v116+ recommended)
- **Brave Browser**
- **Microsoft Edge**
- **Chromium / Chrome for Testing**

*(Note: Branded Google Chrome 137+ disables `--load-extension` CLI flag for automation launches; load unpacked via `chrome://extensions` for interactive use, or use Playwright Chrome for Testing in automated CI suites.)*

---

### Q7: Can Agent Pilot test authenticated pages or 2FA sessions?

**Yes.** Because it runs inside your existing Chrome profile, it inherits your cookies, session storage, and logged-in state. Always test against isolated profiles or non-production accounts before granting autonomous control.

---

## 2. Concurrency & Input Questions

### Q8: When should I use `--via cdp` instead of synthetic DOM events?

Use `--via cdp` (or `--via auto`) when:
1. Interacting with cross-origin `<iframe>` elements.
2. Drawing or dragging inside HTML5 `<canvas>`, WebGL scenes, or drag-and-drop boards (coordinate-only `page.drag` automatically selects CDP and scales timeout `25s..120s`).
3. Hardware-level trusted input events (`isTrusted: true`) are required.

---

### Q9: Can multiple AI agents run in parallel inside ONE browser?

**Yes.** Pass a distinct `agentName` (MCP) or `--agent-name` / `--agent-id` (CLI). Agent Pilot puts each agent in its own colored Chrome Tab Group (`🤖 <AgentName>`), tracks ownership strictly in `chrome.storage.session` (`tabOwners` prevents cross-session tab hijacking), and serializes operations **per tab** via `runWithTabLock` while distinct tabs execute concurrently.

---

## 3. Web QA & Testing Workflows

### Q10: How do I export a recorded interaction session to Playwright TypeScript?

- **CLI (`agent-pilot recorder export`):** Outputs **Chrome DevTools Recorder JSON** (for importing into DevTools Recorder or piping to tools):
  ```bash
  agent-pilot recorder export > flow.json
  ```
- **MCP (`browser_recorder_export` / `pilot.recorderExport().playwright`):** Returns ready-to-run **Playwright TypeScript** code directly:
  ```js
  const exp = pilot.recorderExport();
  return exp.playwright;
  ```

---

### Q11: How do I diagnose Memory Leaks using V8 Heap Snapshots?

On live extension tabs, use `agent-pilot heap snapshot`; on **isolated DevTools contexts (negative tab IDs)**, pass `--file <path>` (or `filePath` in MCP):

```bash
# 1. Capture baseline snapshot on an isolated tab (-1)
agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/baseline.heapsnapshot","setBaseline":true}'

# 2. Repeat the suspected leaking user flow, then capture & diff
agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/after.heapsnapshot","compareBaseline":true}'
```

For quick capture on a regular managed tab, use `agent-pilot heap snapshot --file /tmp/baseline.heapsnapshot --tab 12345`.

---

### Q12: How do I record an MP4 workflow video (and is the virtual cursor enabled by default)?

Video recording uses **Chrome's native `Page.startScreenRecording` encoder** (zero FFmpeg required). The lock border is always hidden, and **`showCursor` defaults to `false`** (opt-in via `"showCursor": true`):

```bash
# Start recording (clean borderless video, cursor opt-in)
agent-pilot devtools video-start --tab 12345 --params '{"fps":15,"showCursor":true}'

# Perform workflow actions
agent-pilot click "@1" --settle --tab 12345
agent-pilot type "@2" "test message" --enter --tab 12345

# Stop recording and write the MP4 file
agent-pilot devtools video-stop --tab 12345
```

---

### Q13: How do I capture an annotated screenshot with Set-of-Marks (`-i`)?

```bash
agent-pilot screenshot -o bug-report.webp --mode full --format webp \
  -i --som-color cyan \
  --highlight "#checkout-btn" \
  --callout "#checkout-btn:Overlaps footer|amber" \
  --step "1/3" --title "Issue #402: Checkout Overlap" --tab 12345
```
