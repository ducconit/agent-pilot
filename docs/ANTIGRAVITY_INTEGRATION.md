# 🤖 AI Agent Integration Guide (Skills + CLI & MCP)

**Agent Pilot** works universally with any AI coding agent supporting **Agent Skills + CLI** or **Model Context Protocol (MCP)**: **Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Cline / Roo Code**, **OpenCode**, **Codex**, **Aider**, and **Zed**.

---

## 1. Portless Hybrid Native Messaging IPC (Default)

From **v2.0.0**, all AI clients (Antigravity, Claude, Cursor, parallel subagents, and CLI invocations) share **one portless Unix IPC socket** (`~/.agent-pilot/bridge.sock`, mode `0600`) managed by the Chrome **Native Messaging Host** (`com.ducconit.agent_pilot`).

- **Zero open TCP port `58765`** required in normal operation.
- **Zero `systemd` / `launchd` / Task Scheduler daemon** required.
- **Multi-profile Chrome failover:** First profile holds an OS `flock`/`LockFileEx` Master lock; additional profiles wait in Relay mode and auto-promote if Master closes.
- **Automatic WebSocket fallback:** If Native Messaging is disabled (`AGENT_PILOT_TRANSPORT=ws`) or you pass a custom port (`AGENT_PILOT_PORT=58766`), traffic routes over TCP/WS transparently.

Verify setup anytime:
```bash
agent-pilot native-host status
```

---

## 2. Dual Integration Modes

### Mode A: Pure-Go MCP Server (Code Mode Default)

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "agent-pilot",
      "args": ["mcp"]
    }
  }
}
```
*(No `AGENT_PILOT_PORT` env needed — connects over `~/.agent-pilot/bridge.sock` automatically. On GUI apps without shell `PATH`, replace `"agent-pilot"` with the absolute binary path `~/.agent-pilot/bin/agent-pilot` or `C:\\Users\\<User>\\.agent-pilot\\bin\\agent-pilot.exe`.)*

| MCP Mode | Command | Tools Exposed | `tools/list` Size | Best For |
| :--- | :--- | :---: | :---: | :--- |
| **Code Mode (Default)** | `agent-pilot mcp` | 2 (`pilot_search`, `pilot_execute`) | **2,077 B (`-96.9%`)** | Everyday automation, loops, multi-step QA, minimal token cost |
| **Classic Mode (Opt-in)** | `agent-pilot mcp --mode classic` | 68 (`browser_*`) | 67,620 B | Clients needing per-tool approval prompts |

Code Mode runs JavaScript inside an embedded Pure-Go `grafana/sobek` sandbox (zero Node.js; `256 KiB` script cap, `timeoutMs` default `60000` max `300000`, `maxCalls` default `150` max `500`, automatic `bridge.SanitizeData` redaction).

### Mode B: Agent Skills + Standalone CLI

```bash
# Install across detected AI tools via skills.sh
npx skills add https://github.com/ducconit/agent-pilot -g --all

# Or directly from the CLI binary
agent-pilot skill install --force
agent-pilot skill install --agy --force   # Antigravity (~/.gemini/config/skills)
```

| AI Agent / Tool | Config File / Command |
| :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` and/or `~/.gemini/config/skills/agent-pilot` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot mcp` |
| **Claude Desktop** | `claude_desktop_config.json` |
| **Cursor** | `.cursor/mcp.json` or `~/.cursor/mcp.json` |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` |
| **Cline / Roo Code / Zed** | IDE MCP JSON settings |
| **OpenCode / Codex / Aider** | `npx skills add ...` or project MCP config |

---

## 3. Parallel Multi-Agent Tab Groups (`🤖 <AgentName>`)

Multiple IDE windows or subagents can automate **one shared Chrome browser simultaneously**:
- **MCP:** Pass `agentName` (and optional `agentColor`) in `pilot_execute({ agentName: "UI-QA", agentColor: "blue", code: ... })` or via MCP `initialize` `clientInfo.name`.
- **CLI:** Pass `--agent-name "UI-QA"` (and `--agent-id "ui-qa"` to reuse the same session across separate shell commands) or set `AGENT_PILOT_AGENT_NAME` / `AGENT_PILOT_AGENT_ID`.
- **Strict Isolation:** `tabOwners` in `chrome.storage.session` prevents cross-session tab hijacking (even inside the same group name); `runWithTabLock` serializes actions per tab while distinct tabs run concurrently.

```js
// Example: 1-turn Code Mode flow with settle + sticky-ref snapshot diff
const tab = pilot.openTab({ url: "http://127.0.0.1:3000", settle: true, quietMs: 80 });
const base = pilot.snapshot({ tabId: tab.id, format: "json", resetBaseline: true });
const save = base.elements.find((e) => (e.label || "").includes("Save"));
const after = pilot.click({ tabId: tab.id, selector: save.ref, settle: true, snapshotDiff: true });
return { tabId: tab.id, settledMs: after.settleResult?.waitedMs, delta: after.snapshot };
```

---

## 4. Communication Topology

```mermaid
flowchart TB
    AGY["Google Antigravity<br/>(~/.gemini/config/mcp_config.json)"] -->|stdio MCP<br/>Code Mode| IPC["~/.agent-pilot/bridge.sock<br/>(0600, zero TCP port)"]
    CC["Claude Code / Cursor<br/>(Parallel Session)"] -->|stdio MCP / CLI| IPC
    IPC --> NMH["Go Native Messaging Host<br/>(com.ducconit.agent_pilot)"]
    NMH <-->|4-byte LE + AP_NATIVE_CHUNK| EXT["Chrome MV3 Extension"]
    EXT --> G1["🤖 Antigravity Group<br/>(runWithTabLock)"]
    EXT --> G2["🤖 Claude Group<br/>(runWithTabLock)"]
    EXT -.->|WS fallback<br/>127.0.0.1:58765| WS["Optional Daemon / Custom Port"]
```

---

## 5. In-Page Bridge API (`window.__AGENT_PILOT__`) — Loopback Scope

Static content-script injection in `extensions/manifest.json` is scoped strictly to **loopback origins (`http://localhost/*` and `http://127.0.0.1/*`)** to minimize attack surface. Tabs opened or adopted by Agent Pilot receive **dynamic runtime injection** on navigation across remote origins as well.

```javascript
await window.__AGENT_PILOT__.moveMouse(500, 300, 350);
await window.__AGENT_PILOT__.click(500, 300);
await window.__AGENT_PILOT__.type("#username-field", "admin@example.com");
const info = await window.__AGENT_PILOT__.getElement("#submit-button");
const color = await window.__AGENT_PILOT__.pickColor();
```

---

## 6. Classic MCP Key Tools & Full Reference

Key tools (accessible directly in Classic Mode or via `pilot.<method>()` in Code Mode): `browser_open_tab`, `browser_list_tabs`, `browser_navigate`, `browser_click`, `browser_drag` (dynamic timeout `25s..120s`), `browser_type`, `browser_scroll`, `browser_snapshot` (`diff`), `browser_screenshot` (`annotateInteractive`, `showCursor`), `browser_get_devtools_data`, `browser_run_actions`, `browser_recorder_export`, `browser_lighthouse_audit`, `browser_get_pending_feedback`, `browser_wait_for_feedback`.

See [API & Message Reference](API_REFERENCE.md) and [Advanced DevTools](DEVTOOLS.md) for the complete catalog.
