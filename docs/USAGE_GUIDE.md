---
---
<script setup>
import { withBase } from 'vitepress'
</script>

# 📖 Agent Pilot User Guide

Welcome to **Agent Pilot**! Built to replace the default Chrome MCP on Google Antigravity and eliminate ad-hoc Python scripts for browser control and screenshot annotation, Agent Pilot delivers **portless, zero-daemon browser automation**, visual QA proofs, and deep web debugging.

::: warning ⚠️ 100% Vibe Coding Notice & Legal Disclaimer
**Agent Pilot is an experimental open-source tool developed 100% via "vibe coding" using Google Antigravity.** Always test autonomous workflows inside isolated Chrome profiles (`--user-data-dir`) or non-production environments. Provided "AS IS" without warranty or liability.
:::

---

## 1. Installation & Setup

### ⚡ 1-Command Cross-Platform Install (Auto-Detects OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Zero npm dependencies — downloads the matching bundle (`linux-x64` / `darwin-arm64` / `win32-x64`), verifies SHA-256, strips macOS quarantine, installs under `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows), adds `bin/` to `PATH`, registers the **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`), installs the skill, and prints the `extensions/` path + portless MCP Code Mode config.

| OS / Arch | Binary (added to `PATH`) | Chrome Extension (`Load unpacked`) | Primary Transport (Zero Daemon) | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Native Messaging Host (HKCU registry) + IPC | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Notes:** User data dirs (`inbox/`, `artifacts/`) are preserved on upgrade. With Native Messaging registered, **no `systemd`/`launchd`/Task Scheduler daemon or open TCP port `58765` is required**. WebSocket `58765` remains an automatic fallback (`agent-pilot service install` is optional).

### OS Bundle Installers, `npx skills add`, & Source Build

- **OS Release Bundle (Recommended):** Download the archive for your OS ([Ubuntu/Linux](/bundles/README.ubuntu), [macOS](/bundles/README.macos), [Windows](/bundles/README.windows)) and run `./install.sh` or `powershell -ExecutionPolicy Bypass -File .\install.ps1`.
- **Agent Skills bootstrap (`npx skills add`):** `npx skills add https://github.com/ducconit/agent-pilot -g --all` (bundles all 3 OS binaries inside `skills/agent-pilot/scripts/`).
- **Build from Source:** `git clone https://github.com/ducconit/agent-pilot.git && cd agent-pilot && npm run build:cli && ./cli/agent-pilot native-host install --binary ./cli/agent-pilot`.

### Load the Chrome Extension & Verify

1. Open `chrome://extensions` → enable **Developer mode** → click **Load unpacked** → select `~/.agent-pilot/extensions` (`%USERPROFILE%\.agent-pilot\extensions` on Windows).
2. Pin **Agent Pilot (📌)** to your toolbar.
3. Verify Native Messaging IPC connectivity:
   ```bash
   agent-pilot native-host status
   ```

---

## 2. Launching the Side Panel

Agent Pilot uses Chrome's native **Side Panel** as its sole UI control center (there is no separate popup window):
1. Click the pinned **Agent Pilot (📌)** icon in the Chrome toolbar.
2. Or right-click any webpage → **Open Agent Pilot (Side Panel)**.
3. **Keyboard shortcut:** Default is `Ctrl+Shift+P` (Linux/Windows) or `Cmd+Shift+P` (macOS), customizable at `chrome://extensions/shortcuts`.

---

## 3. Feature Walkthrough

### 3.1 Navigation & Quick Controls
- Enter any URL in the Side Panel header bar (e.g. `localhost:3000`) and press **Enter** or **Go**.
- Click 📖 to open or focus the documentation tab without duplicating tabs.
- Click **Attach CDP** when inspecting pages manually.

### 3.2 Real-Time AI Agent Monitor (Native IPC)
Switch to the **🤖 AI Agent** tab in the Side Panel:
- **Transport Status:** Shows live channel state (`Transport: Native IPC` / `WebSocket fallback`), connected socket/port, and active agent sessions.
- **Secret Redaction Filter:** Enabled by default — masks API keys, JWTs, PEM blocks, and sensitive object keys (13 regex patterns + 23 keys) before data reaches any AI model.
- **Live Action Stream:** Displays real-time commands (`open`, `click`, `drag`, `snapshot`, `screenshot`) with copy (📋) and clear (🗑️) controls.
- **Self-Test (🧪):** Verifies tab permissions, content-script availability, and bridge transport health.

### 3.3 DOM Inspector, Computed CSS & Precision Eyedropper
Switch to **🎯 Inspector & Colors**:
- **Inspect Element:** Hover any element to highlight bounds (`W × H`), click to lock and auto-exit inspection mode. View **Overview** (selector, XPath, coordinates, text) and searchable **Computed CSS**.
- **Precision Eyedropper:** Click **🎨 Pick Color** in the Side Panel to open the 11×11 magnifying loupe and copy `HEX`, `RGB`, `RGBA`, `HSL`, or `OKLCH` in 1 click.

### 3.4 Screenshot Studio & Set-of-Marks Annotation
Switch to **📸 Screenshots** or run `agent-pilot screenshot`:
- Capture **Viewport**, **Full Page**, **Element**, or **Region Crop** with auto-copy toggle.
- Add **Set-of-Marks (`-i`, `@1, @2...`)**, `--highlight`, `--arrow`, `--callout`, `--badge`, `--box`, `--circle`, `--redact`, `--step`, `--title`, and `--desc` banners with **zero Python scripts**.

<img :src="withBase('/artifacts/showcase/annotated-som-qa.webp')" alt="Full-page Set-of-Marks annotated screenshot" style="width: 100%; max-width: 820px; border-radius: 8px; margin: 1rem 0;" />

### 3.5 In-Page Feedback Studio
Switch to **✏️ UI Feedback** or click the floating Feedback Studio HUD directly on any page:
- **4 Capture Modes:** Element (with React/Vue/Astro source hint), Region Crop (numbered `#1, #2...` pins), Viewport, and Full Page stitching.
- **3 Export Channels:** **Channel A** live push to agent (`browser_wait_for_feedback`, Native IPC primary / HTTP fallback), **Channel B** persistent inbox (`~/.agent-pilot/inbox/feedback/`), and **Channel C** 1-click clipboard Markdown prompt.

<img :src="withBase('/artifacts/showcase/feedback-studio-hud.png')" alt="Feedback Studio HUD and pinned boxes" style="width: 100%; max-width: 820px; border-radius: 8px; margin: 1rem 0;" />

---

## 4. Standalone Go CLI & MCP Server (`agent-pilot`)

### 4.1 Binary Location & Transport
- Default install path: `~/.agent-pilot/bin/agent-pilot` (Linux/macOS) or `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` (Windows) — added to `PATH` automatically.
- Connects automatically via **Hybrid Native Messaging IPC** (`~/.agent-pilot/bridge.sock`).

### 4.2 Native Messaging Host & Optional Fallback Service
```bash
# Primary (zero TCP port, zero daemon)
agent-pilot native-host install
agent-pilot native-host status
agent-pilot native-host uninstall

# Optional WebSocket 58765 fallback daemon (not required when Native IPC is active)
agent-pilot service install|start|stop|restart|status|uninstall
```

### 4.3 MCP Server Configuration (`stdio`)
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
*(**Pure-Go Code Mode** is the default: 2 tools, `-96.9%` schema. Pass `"args": ["mcp", "--mode", "classic"]` or set `AGENT_PILOT_MCP_MODE=classic` only for all 68 discrete `browser_*` tools.)*

### 4.4 Complete CLI Command Reference

#### Transport, MCP & Extensions
| Command | Description |
| :--- | :--- |
| `native-host <install\|status\|uninstall>` | Register, inspect, or remove Chrome Native Messaging Host (`com.ducconit.agent_pilot`) |
| `mcp [--mode code\|classic]` | Start stdio MCP server (`code` default: `pilot_search`/`pilot_execute`; `classic`: 68 tools) |
| `check` | Run local readiness & transport diagnostics |
| `extensions <list\|reload\|toggle>` | List, reload unpacked extension (`extensions reload`), or toggle extensions |
| `service <install\|start\|stop\|restart\|status\|uninstall>` | Optional WebSocket `58765` fallback daemon |
| `skill install [--agy] [--force]` | Install embedded `agent-pilot` skill tree |
| `server [--port N]` | Run foreground bridge server (primarily WS fallback / custom port) |

#### Page Interaction & Visual QA
| Command | Description |
| :--- | :--- |
| `open <url>` | Open URL in a managed background tab (`--settle`, `--agent-name`, `--agent-id`, `--include-snapshot`) |
| `navigate <url\|back\|forward\|reload>` | Navigate tab (`--ignore-cache`, `--settle`) |
| `click <selector>` | Click element or `--x`/`--y` (`--via auto\|cdp\|synthetic`, `--dblclick`, `--button`) |
| `drag <from> <to>` | Drag selector or `--from-x/--from-y/--to-x/--to-y` (auto-selects CDP for coords; dynamic timeout `25s..120s`) |
| `type <selector> <text>` | Type text (`--clear`, `--enter`) |
| `fill <fields.json>` | Fill multiple fields and optionally submit |
| `scroll [down\|up\|left\|right]` | Scroll page/element (`--dx`, `--dy`) |
| `hover <selector>` | Hover element to trigger tooltips/menus |
| `key <keys...>` | Keys & shortcuts (`Ctrl+a`, `ArrowUp`, `--delay`, `--repeat`) |
| `wait [selector\|text\|ms]` | Wait with `MutationObserver` (`--settle`, `--quiet-ms`, `--settle-timeout`, `--network-idle`) |
| `upload <selector> <files...>` | Upload local files (path-confined) |
| `download` | Retrieve/save validated download artifacts |
| `dialog <accept\|dismiss>` | Handle JS alert/confirm/prompt dialogs |
| `inspect <selector>` | Inspect bounds, XPath, selector, and `--styles` |
| `snapshot` | Interactive `@1, @2` map (`--diff`, `--reset-baseline`, `--settle`, `--format json\|text`) |
| `screenshot` | Borderless capture (`-i`, `--som-color`, `--highlight`, `--arrow`, `--callout`, `--badge`, `--redact`, `--step`, `--title`, `--desc`, opt-in `--show-cursor`, `--cursor-target`) |
| `tabs` / `close [ids...\|--all]` | List or close managed tabs |
| `batch <file\|->` | Execute multi-step JSON workflow in 1 roundtrip |
| `recorder <start\|stop\|replay\|export\|import>` | Record, replay, and export DevTools Recorder JSON (Playwright TS via MCP `browser_recorder_export`) |
| `feedback <list\|wait\|get\|clear>` | Inspect or long-poll Feedback Studio submissions |

#### DevTools, Audits & Diagnostics
| Command | Description |
| :--- | :--- |
| `eval <script>` | Evaluate JS in `MAIN` world (`-f`, `-o`) |
| `console [list\|errors\|clear]` | Inspect console logs & runtime errors |
| `network [list\|get <id>\|clear]` | Inspect HTTP requests/responses |
| `metrics` | Core Web Vitals (LCP, CLS, FCP, TTFB, TBT) & DOM health |
| `trace <start\|stop>` | Record performance timeline trace |
| `heap [snapshot\|baseline\|diff\|gc]` | V8 Heap leak analysis (`--file <path>` for isolated negative tab IDs) |
| `devtools <op>` | Direct DevTools RPC (`status`, `css`, `audit`, `audit-details`, `trace-insight`, `video-start`, `video-stop`, `context-create`, `contexts`, `context-close`, `workers`, `ax`, `emulate`, `heap-capability`, `heap-analyze`, `3p-*`, `webmcp-*`, `pwa-*`) |
| `resize <w> <h>` / `emulate` / `webauthn` / `cdp status` | Viewport sizing, network/CPU/theme emulation, virtual passkeys, CDP check |
| `session <start\|end\|status>` / `busy <on\|off>` | Persistent session cursor & human lock shield |

#### v1.7.0 Token-Saving & Multi-Agent Flags
- `--settle`, `--quiet-ms <ms>`, `--settle-timeout <ms>`: event-driven `MutationObserver` quiet wait.
- `--diff`, `--snapshot-diff`: sticky-ref delta snapshot (`+added`, `-removed`, `~changed`, up to `-71.9%` payload).
- `--show-cursor`, `--cursor-target`: opt-in virtual pointer on screenshots (default `false`; lock border always hidden).
- `--agent`, `--agent-id`, `--agent-name`: assign logical session ID and Chrome Tab Group name (`🤖 <AgentName>`).

### 4.5 Multi-Agent Concurrency & Per-Agent Tab Groups

Multiple AI agents run concurrently inside **one shared Chrome browser** over one shared `~/.agent-pilot/bridge.sock`:
- Each agent receives its own colored Chrome Tab Group (`🤖 <AgentName>`).
- Ownership (`tabOwners`) is persisted in `chrome.storage.session` and strictly blocks cross-session hijacking — even if two sessions share the same group name.
- `runWithTabLock` serializes operations on the **same tab** while separate tabs execute in parallel with zero focus theft.

<img :src="withBase('/artifacts/showcase/snake-multi-agent.webp')" alt="Multi-agent concurrent canvas Snake tournament" style="width: 100%; max-width: 640px; border-radius: 8px; margin: 1rem 0;" />

---

## 5. Related Guides
- [AI Agent & MCP Integration](/ANTIGRAVITY_INTEGRATION) · [Prompt Recipes](/PROMPT_RECIPES) · [Q&A](/QA) · [Troubleshooting](/TROUBLESHOOTING) · [Benchmarks](/BENCHMARKS)
