<div align="center">

![Agent Pilot Banner](assets/banner.svg)

# 🚀 Agent Pilot
### Universal AI Agent Browser Controller • Hybrid Native IPC • Skills + CLI & MCP

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-blue?style=flat-square&logo=googlechrome)](extensions/manifest.json)
[![Documentation](https://img.shields.io/badge/Docs-VitePress-06b6d4?style=flat-square&logo=vitepress)](https://ducconit.github.io/agent-pilot/)
[![Status: Public Beta](https://img.shields.io/badge/Status-Public%20Beta-amber?style=flat-square&logo=statuspage)](#)
[![CDP Protocol](https://img.shields.io/badge/Engine-Chrome%20DevTools%20Protocol-06b6d4?style=flat-square)](docs/CDP_GUIDE.md)
[![Transport: Native IPC](https://img.shields.io/badge/Transport-Native%20Messaging%20IPC-10b981?style=flat-square)](docs/ARCHITECTURE.md)
[![Cross-Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blueviolet?style=flat-square)](#)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square)](LICENSE)
[![100% Vibe Coded](https://img.shields.io/badge/100%25-Vibe%20Coded-purple?style=flat-square&logo=visualstudiocode)](#disclaimer)
[![Built with Antigravity](https://img.shields.io/badge/Built%20with-Google%20Antigravity-4285F4?style=flat-square&logo=google)](#disclaimer)

[English](README.md) • [Tiếng Việt](README.vi.md) • [Documentation](https://ducconit.github.io/agent-pilot/) • [Contributing](CONTRIBUTING.md)

<p align="center">
  <b>Agent Pilot</b> is a lightweight, portless, zero-daemon browser controller built for any <b>AI Coding Agent or Automation Tool</b> supporting <b>Agent Skills + Command Line (CLI)</b> or <b>Model Context Protocol (MCP)</b> (Google Antigravity, Claude Code, Cursor, Windsurf, Cline, OpenCode, Codex, Aider).
</p>

</div>

> [!WARNING]
> ### ⚠️ 100% Vibe Coding Notice & Legal Disclaimer
>
> **Agent Pilot is an experimental open-source project created 100% via "vibe coding" using Google Antigravity.**
>
> - **AI-Authored Codebase**: Every single component (Go CLI binary, Native Messaging Host, Manifest V3 Chrome extension, MCP protocol server, embedded DevTools runtime, and automated tests) was generated, iterated, and refactored autonomously by AI agents driven by prompt engineering.
> - **Exercise Caution**: While the repository includes automated unit/E2E test suites, linting, and dual-layer secret sanitization (13 regex patterns and 23 sensitive property keys), AI-generated code may contain unexpected edge cases or behavioral quirks. **Always test in sandboxed, isolated browser profiles or non-production environments** before granting autonomous control over sensitive web accounts or production infrastructure.
> - **Disclaimer of Liability**: This software is provided **"AS IS"**, without warranty of any kind, express or implied. In no event shall the authors, contributors, or maintainers be liable for any claims, damages, data loss, browser corruption, financial loss, or unauthorized actions performed by autonomous AI agents through this controller. Use entirely at your own risk.

---

## 🎯 Project Origin & Architecture Overview

**Agent Pilot** was built to **replace the default Chrome MCP on Google Antigravity** and eliminate the need for **AI agents to generate ad-hoc Python scripts just to interact with the browser or annotate screenshots** during web testing.

With **v2.0.0**, Agent Pilot uses **Hybrid Native Messaging + Unix IPC Socket** (`~/.agent-pilot/bridge.sock`, zero open TCP port, zero `systemd`/`launchd` daemon required) with automatic **Master/Relay failover** across multiple Chrome profiles and automatic **WebSocket `58765` fallback** for legacy/custom-port workflows.

```mermaid
flowchart LR
    Agent1["AI Agent A<br/>(MCP Code Mode / CLI)"] -->|pilot_execute / batch| IPC["Unix IPC Socket<br/>(~/.agent-pilot/bridge.sock, 0600)"]
    Agent2["AI Agent B<br/>(Parallel Session)"] -->|agentName / CLI flag| IPC
    IPC -->|4-byte LE + chunking<br/>zero TCP port| NMH["Go Native Host<br/>(Master + OS flock)"]
    NMH <-->|Chrome Native Messaging| Ext["Chrome MV3 Extension<br/>(SW + CDP + Content Scripts)"]
    Ext -->|🤖 Agent A| TabA["Tab Group A<br/>(runWithTabLock)"]
    Ext -->|🤖 Agent B| TabB["Tab Group B<br/>(runWithTabLock)"]
    Ext -.->|Fallback if no IPC| WS["WS/HTTP Fallback<br/>(127.0.0.1:58765)"]
    NMH --> DevTools["Embedded DevTools Runtime<br/>(Lighthouse, Heap Diff, MP4)"]
```

---

## ✨ Complete Feature Catalog

| Category | Capabilities |
| :--- | :--- |
| **Transport & Multi-Agent Isolation** | **Hybrid Native Messaging IPC** (`~/.agent-pilot/bridge.sock`, >96B hashed `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock`), Master/Relay failover across Chrome profiles, automatic WS `58765` fallback; per-agent Chrome Tab Groups (`🤖 <AgentName>`), strict non-hijacking `tabOwners` in `chrome.storage.session`, per-tab `runWithTabLock` serialization. |
| **Token-Efficient Control** | Default **Pure-Go MCP Code Mode** (`pilot_search` & `pilot_execute`, **-96.9% schema** vs 68 Classic tools, zero Node.js); **Sticky-ref DOM/AX snapshot diffs** (`diff` / `snapshotDiff`, up to **-71.9%** multi-turn payload); event-driven `MutationObserver` **auto-settle** (`settle: true`); single-roundtrip **Batch Execution**; Shadow DOM & `<canvas>` drag/draw support (`page.drag` dynamic timeout `25s..120s`). |
| **Visual QA & Media** | **Borderless Annotated Screenshots** (viewport, full-page, element) with Set-of-Marks badges (`-i`, `@1, @2...`), highlights, arrows, callouts, badges, redactions, QA report banners (virtual cursor **opt-in** via `--show-cursor` / `--cursor-target`); **Borderless MP4 Video Recording** via Chrome's native encoder (zero FFmpeg; `showCursor: false` default). |
| **Recorder, Replay & Playwright** | Record user/AI interactions, replay flows deterministically (`flow.replay`), export JSON via CLI (`recorder export`) and **Playwright TypeScript** test specs via MCP (`browser_recorder_export` / `pilot.recorderExport().playwright`). |
| **DevTools, Audits & Memory** | Embedded Node.js DevTools runtime (`puppeteer-core`, `lighthouse`): Core Web Vitals (LCP/CLS/INP), **Lighthouse audits**, **Accessibility snapshots**, **CSS inspection**, **Performance Traces**, **V8 Heap Snapshot Diff** (ReDoS-safe regex), **Isolated Browser Contexts** (work even without extension attached), **WebAuthn** & **WebMCP** probes. |
| **In-Page Feedback Studio** | Pin visual bug boxes & callouts directly on the live page, sample pixel-accurate colors with loupe/eyedropper, annotate inline, and send structured feedback directly to the AI agent (Native IPC primary, HTTP fallback, local inbox). |
| **Security & Hardening** | Dual-layer **Secret Redaction** (13 regex patterns + 23 sensitive keys in both Go & JS); OS lockfile Master election + peer UID & symlink checks before socket dial; `/api` CSWSH guard (`IsWebSocketOriginAllowed` + `application/json`); explicit content-script action allowlist; 48 MiB native chunk reassembly cap; symlink-safe upload/screenshot/download/DevTools path confinement. |

---

## 🖼️ Real-World Showcase

All screenshots below were captured directly by **Agent Pilot** running over **Hybrid Native Messaging IPC** (zero open TCP port `58765`, zero `systemd`). Live MP4 gameplay recordings are embedded on the [VitePress Documentation](https://ducconit.github.io/agent-pilot/) site and [Benchmarks page](docs/BENCHMARKS.md).

| Annotated Set-of-Marks QA (`-i` + Callouts + Banner) | Complex UI + `<canvas>` Studio (6/6 Tasks Passed) |
| :---: | :---: |
| ![Annotated Set-of-Marks Screenshot](assets/showcase/annotated-som-qa.webp) | ![Complex UI and Canvas Studio 6/6](assets/showcase/complex-ui-canvas.webp) |
| **3-Agent Concurrent `<canvas>` Snake Tournament** | **In-Page Feedback Studio HUD & Pinned Boxes** |
| ![Multi-Agent Snake Arena](assets/showcase/snake-multi-agent.webp) | ![Feedback Studio HUD](assets/showcase/feedback-studio-hud.png) |

### ⚖️ Agent Pilot vs. Standard Chrome MCP

| Capability | Standard Chrome MCP | 🚀 Agent Pilot |
| :--- | :--- | :--- |
| **Transport & Daemon** | Local process / single MCP session. | **Portless Native Messaging IPC** (`bridge.sock`, zero TCP port, zero `systemd`) with Master/Relay failover + WS `58765` fallback. |
| **Connection Modes & Token Cost** | MCP-only; large tool schemas & verbose DOM dumps. | **Pure-Go MCP Code Mode** (`-96.9%` schema, 2 tools) + **Skills + CLI** (>50% savings) + Sticky-ref **Snapshot Diff** (up to `-71.9%`). |
| **Visual QA & Annotations** | Plain screenshots; AI often writes ad-hoc Python scripts. | **Built-in Annotated Screenshots** (Set-of-Marks `@1, @2`, highlights, arrows, callouts, QA banners) — zero Python scripts. |
| **Browser Session & Concurrency** | Often launches separate profile or steals focus. | Uses your existing Chrome profile in background **per-agent Tab Groups** (`🤖 <AgentName>`) with strict non-hijacking ownership. |
| **Video, Replay & Playwright** | One-off commands only. | Native `.mp4` video capture (zero FFmpeg; cursor opt-in `showCursor: true`), **Action Replay**, and **Playwright** export. |
| **Debugging & Security** | Basic DOM/console/network inspection. | Native **Lighthouse**, **Core Web Vitals**, **V8 Heap Diff**, **Feedback Studio**, and **dual-layer secret redaction**. |

### 🧭 Future Direction

> **Stability First**: Agent Pilot already covers the end-to-end toolkit for Web Testing, QA/QC, and Debugging. **Ongoing focus is stability, security, and browser/OS compatibility** rather than speculative feature expansion.

---

## 🚀 Quick Start & Installation

### ⚡ 1-Command Cross-Platform Install (Auto-Detects OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Zero npm dependencies. Downloads the matching GitHub Release bundle (`linux-x64`, `darwin-arm64`, `win32-x64`), verifies SHA-256 against `checksums.txt`, strips macOS quarantine, installs under `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows), adds `bin/` to `PATH`, registers the **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`, with background daemon only as fallback), installs the skill, and prints the `extensions/` path + portless MCP Code Mode snippet.

| OS / Arch | Binary (added to `PATH`) | Chrome Extension (`Load unpacked`) | Primary Transport (Zero Daemon) | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Native Messaging Host (HKCU registry) + IPC | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Notes:** User data dirs (`inbox/`, `artifacts/`) inside `~/.agent-pilot` are preserved on upgrade. No `systemd`/`launchd`/Task Scheduler daemon or open TCP port `58765` is required when Native Messaging Host is registered; WebSocket `58765` remains available as an automatic fallback (`agent-pilot service install` is optional). Supports `--dry-run`, `--dir <path>`, `--bin-dir <path>`, `--no-path`, `--no-service`, and `--no-skill`.

### 🤖 1-Prompt Auto-Install via AI Agent (MCP Code Mode — Default)

**🐧 Linux / Ubuntu (`linux-x64`):**
```text
Install Agent Pilot on Linux/Ubuntu and configure MCP (Code Mode is default, portless Native IPC):
1. Run `npx -y github:ducconit/agent-pilot install` (if `npx` is unavailable, download `agent-pilot-*-linux.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, and run `./install.sh` without sudo unless required).
2. Verify `~/.agent-pilot/bin/agent-pilot --version` and `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`, e.g. `~/.gemini/config/mcp_config.json`, Claude Desktop, or Cursor) with `"command": "<absolute path to ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Verify over stdio that `agent-pilot mcp` advertises exactly `pilot_search` and `pilot_execute`.
5. Print the exact unpacked extension path (`~/.agent-pilot/extensions`) so I can load it in `chrome://extensions`.
```

**🍎 macOS (Apple Silicon `darwin-arm64`):**
```text
Install Agent Pilot on macOS and configure MCP (Code Mode is default, portless Native IPC):
1. Run `npx -y github:ducconit/agent-pilot install` (it automatically strips Gatekeeper quarantine and adds `~/.agent-pilot/bin` to PATH). If `npx` is unavailable, download `agent-pilot-*-macos.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, run `xattr -dr com.apple.quarantine` on it, and run `./install.sh`.
2. Verify `~/.agent-pilot/bin/agent-pilot --version` and `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<absolute path to ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Verify over stdio that `agent-pilot mcp` advertises exactly `pilot_search` and `pilot_execute`.
5. Print the exact unpacked extension path (`~/.agent-pilot/extensions`) so I can load it in `chrome://extensions`.
```

**🪟 Windows (`win32-x64`, PowerShell):**
```text
Install Agent Pilot on Windows (PowerShell) and configure MCP (Code Mode is default, portless Native IPC):
1. Run `npx -y github:ducconit/agent-pilot install` (if `npx` is unavailable, download `agent-pilot-*-windows.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, and run `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
2. Verify `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" --version` and `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" native-host status`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<escaped absolute path to %USERPROFILE%\\.agent-pilot\\bin\\agent-pilot.exe>"`, `"args": ["mcp"]`.
4. Verify over stdio that `agent-pilot.exe mcp` advertises exactly `pilot_search` and `pilot_execute`.
5. Print the exact unpacked extension path (`%USERPROFILE%\.agent-pilot\extensions`) so I can load it in `chrome://extensions`.
```

---

### Manual Installation Options

1. **🌟 OS-Specific Release Bundle (Recommended)**: Download the bundle for your OS and run `./install.sh` or `.\install.ps1`.
   - 🐧 Ubuntu / Linux: [docs/bundles/README.ubuntu.md](docs/bundles/README.ubuntu.md)
   - 🍎 macOS: [docs/bundles/README.macos.md](docs/bundles/README.macos.md)
   - 🪟 Windows: [docs/bundles/README.windows.md](docs/bundles/README.windows.md)
2. **⚡ Quick Install for AI Agents (`npx skills add`)**: Multi-platform skill package (includes binaries for all 3 OSes in `skills/agent-pilot/scripts/`):
   ```bash
   npx skills add https://github.com/ducconit/agent-pilot -g --all
   ```
3. **🛠️ Build from Source Code**:
   ```bash
   git clone https://github.com/ducconit/agent-pilot.git
   cd agent-pilot
   npm run build:cli
   ./cli/agent-pilot native-host install --binary ./cli/agent-pilot
   ```

After installing, load `~/.agent-pilot/extensions` (`%USERPROFILE%\.agent-pilot\extensions` on Windows) in `chrome://extensions` with **Developer mode** enabled and verify:
```bash
agent-pilot native-host status
```

### MCP Server Configuration (`stdio`)

**Pure-Go Code Mode is the default** — exposes `pilot_search` and `pilot_execute` (**-96.9% schema**, zero Node.js, zero TCP port):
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
*(Pass `"args": ["mcp", "--mode", "classic"]` or set `AGENT_PILOT_MCP_MODE=classic` only if you need all 68 discrete `browser_*` tools.)*

---

## 💻 CLI Cheat Sheet

```bash
# Check Native Messaging Host & IPC socket status (zero TCP port)
agent-pilot native-host status

# Open tab in background inside a dedicated Tab Group (no focus stealing)
agent-pilot open "http://localhost:3000" --settle --agent-name "QA-Bot" --format json

# Extract compact interactive snapshot (@1, @2...) and sticky-ref diff
agent-pilot snapshot --tab 12345
agent-pilot snapshot --tab 12345 --diff

# Virtual click & keyboard typing
agent-pilot click "@1" --settle --tab 12345
agent-pilot type "@2" "test@example.com" --enter --tab 12345

# Borderless annotated screenshot with Set-of-Marks (-i), callout & QA banner
agent-pilot screenshot -o qa_step1.webp --format webp -i --callout "@1:Click Login|amber" --step "1/4" --title "Login Check"

# Record MP4 video via Chrome native encoder (no FFmpeg)
agent-pilot devtools video-start --tab 12345 --params '{"fps":15,"showCursor":false}'
agent-pilot devtools video-stop --tab 12345

# Low-level CDP inspection & reload unpacked extensions
agent-pilot console errors --tab 12345
agent-pilot extensions reload
```

---

## 📚 Technical Documentation

- 🏛️ **[System Architecture (ARCHITECTURE.md)](docs/ARCHITECTURE.md)**: Hybrid Native IPC + Master/Relay failover diagrams, multi-agent Tab Group isolation, and security boundaries.
- 🌿 **[Developer Guide (DEVELOPER_GUIDE.md)](docs/DEVELOPER_GUIDE.md)**: Operational flow, repository layout, verified test commands, and contribution workflow.
- 🤖 **[AI Agent & MCP Integration](docs/ANTIGRAVITY_INTEGRATION.md)**: Portless multi-session setup for Antigravity, Claude Code, Cursor, Codex, and OpenCode.
- ⚡ **[CDP Protocol Guide](docs/CDP_GUIDE.md)**: Chrome DevTools Protocol, `reconcileDebuggerState`, trusted drag/input, and overlay suppression.
- 🔬 **[Advanced DevTools Features](docs/DEVTOOLS.md)**: Isolated contexts, Lighthouse audits, V8 heap diff, traces, WebAuthn, and MP4 recording.
- 📖 **[Full Usage Guide (USAGE_GUIDE.md)](docs/USAGE_GUIDE.md)**: End-user feature guide, Side Panel, CLI commands, and Feedback Studio.
- 💡 **[Prompt Recipes](docs/PROMPT_RECIPES.md)**: Copy-paste prompts for UI QA, `<canvas>`, parallel multi-agent runs, and audits.
- ❓ **[Q&A](docs/QA.md)** · 🔍 **[Troubleshooting](docs/TROUBLESHOOTING.md)** · 📊 **[Benchmarks](docs/BENCHMARKS.md)** · 📦 **[OS Bundles](docs/BUNDLE_README.md)** · 📋 **[API Reference](docs/API_REFERENCE.md)**

---

## 🤝 Contributing

- 🛠️ [Contributing Guide (CONTRIBUTING.md)](CONTRIBUTING.md)
- 📜 [Code of Conduct (CODE_OF_CONDUCT.md)](CODE_OF_CONDUCT.md)
- 🛡️ [Security Policy (SECURITY.md)](SECURITY.md)

---

<a id="disclaimer"></a>

## ⚠️ Disclaimer & Vibe Coding Notice

**Agent Pilot is 100% vibe-coded with Google Antigravity.**
- **AI-Authored Logic**: Code, architecture decisions, CLI commands, and extension scripts were generated autonomously through natural language prompts.
- **Sandboxed Execution Recommended**: Always run tests using isolated browser profiles (`--user-data-dir`) when testing autonomous workflows.
- **No Liability**: Maintainers and contributors assume no liability for unintended purchases, data modification, account actions, or system damages resulting from using Agent Pilot with LLM agents.

---

## 📄 License

Agent Pilot is open-source software licensed under the [Apache License 2.0](LICENSE).
Copyright (c) 2026 **DNT** ([@ducconit](https://github.com/ducconit)) & Agent Pilot Contributors.
