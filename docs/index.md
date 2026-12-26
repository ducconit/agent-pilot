---
layout: home

hero:
  name: "Agent Pilot"
  text: "Portless Browser Control, Web Testing & Debugging for AI"
  tagline: "Hybrid Native Messaging IPC • Pure-Go MCP Code Mode • Multi-Agent Tab Groups • Annotated Screenshots & MP4 Video • Lighthouse & Heap Diff"
  image:
    src: /logo.svg
    alt: Agent Pilot Logo
  actions:
    - theme: brand
      text: Get Started 🚀
      link: /USAGE_GUIDE
    - theme: alt
      text: Prompt Recipes 💡
      link: /PROMPT_RECIPES
    - theme: alt
      text: Developer Guide 🛠️
      link: /DEVELOPER_GUIDE

---

<script setup>
import { withBase } from 'vitepress'
</script>

<BrowserShowcase />

<div class="ap-vibe-disclaimer">
  <div class="ap-vibe-header">
    <span>⚠️ 100% Vibe Coding Project Notice</span>
    <span class="ap-vibe-badge">🤖 GOOGLE ANTIGRAVITY</span>
  </div>
  <div class="ap-vibe-body">
    <strong>Agent Pilot was built entirely via "vibe coding" using Google Antigravity.</strong> Every component—from the Go CLI and Native Messaging Host to the Manifest V3 Chrome extension, MCP server, and documentation—was authored and refined by AI agents.
    <ul>
      <li><strong>Pre-use Caution:</strong> Always test in isolated browser profiles or non-production environments before granting autonomous control over sensitive accounts.</li>
      <li><strong>Disclaimer of Liability:</strong> Provided "AS IS" without warranty of any kind. Authors and contributors assume no liability for any data loss or unauthorized actions performed by autonomous agents.</li>
    </ul>
  </div>
</div>

## 🎯 Core Purpose & Toolkit

**Agent Pilot** replaces the default Chrome MCP on Google Antigravity and eliminates ad-hoc Python scripts for browser control and screenshot annotation. In **v2.0.0**, it runs over **Hybrid Native Messaging + Unix IPC Socket** (`~/.agent-pilot/bridge.sock`, zero TCP port, zero `systemd`/`launchd` daemon) with Master/Relay failover and automatic **WebSocket `58765` fallback**.

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">01 // PORTLESS IPC</div>
    <div class="ap-feature-title">Native Messaging + Failover</div>
    <div class="ap-feature-desc">
      Zero open TCP ports and zero daemon required via <code>~/.agent-pilot/bridge.sock</code> (<code>0600</code>, OS lockfile Master/Relay failover across Chrome profiles) with automatic WS <code>58765</code> fallback.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">02 // TOKEN EFFICIENCY</div>
    <div class="ap-feature-title">Code Mode &amp; Sticky-Ref Diff</div>
    <div class="ap-feature-desc">
      Default Pure-Go MCP Code Mode (<code>-96.9%</code> schema, 2 tools), sticky-ref DOM/AX diffs (up to <code>-71.9%</code> multi-turn payload), and event-driven <code>MutationObserver</code> auto-settle.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">03 // VISUAL QA PROOF</div>
    <div class="ap-feature-title">Annotated Screenshots &amp; SoM</div>
    <div class="ap-feature-desc">
      Borderless viewport, full-page, or element captures with Set-of-Marks (<code>-i</code>, <code>@1, @2</code>), highlights, arrows, callouts, redactions, and QA title banners (cursor opt-in via <code>--show-cursor</code>).
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">04 // VIDEO RECORDING</div>
    <div class="ap-feature-title">Native Chrome MP4 Capture</div>
    <div class="ap-feature-desc">
      Record borderless MP4 screencasts using Chrome's built-in encoder with zero FFmpeg required (<code>showCursor: false</code> default; opt-in <code>showCursor: true</code>).
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">05 // PLAYWRIGHT &amp; REPLAY</div>
    <div class="ap-feature-title">Record, Replay &amp; Export</div>
    <div class="ap-feature-desc">
      Record user or AI actions, replay deterministically via <code>flow.replay</code>, export JSON via CLI, and generate Playwright TypeScript specs via MCP.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">06 // AUDITS &amp; MEMORY</div>
    <div class="ap-feature-title">Lighthouse &amp; V8 Heap Diff</div>
    <div class="ap-feature-desc">
      Run Lighthouse audits, Accessibility snapshots, Core Web Vitals, performance traces, and ReDoS-safe V8 Heap snapshot diffs inside isolated or live tabs.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">07 // MULTI-AGENT</div>
    <div class="ap-feature-title">Isolated Tab Groups</div>
    <div class="ap-feature-desc">
      Run multiple agents in parallel inside separate Chrome Tab Groups (<code>🤖 &lt;AgentName&gt;</code>) with strict non-hijacking ownership and per-tab <code>runWithTabLock</code>.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">08 // SECURITY</div>
    <div class="ap-feature-title">Secret Redaction &amp; Guards</div>
    <div class="ap-feature-desc">
      Dual-layer redaction (13 regex patterns + 23 keys), CSWSH guard on <code>/api</code>, peer UID/symlink socket checks, content-script allowlist, and path confinement.
    </div>
  </div>
</div>

---

## 🖼️ Real-World Showcase

Captured live over **Hybrid Native Messaging IPC** with zero open TCP port `58765`:

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">LIVE MP4 // NO FFMPEG</div>
    <div class="ap-feature-title">Canvas Snake Driven Over Native IPC</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/showcase/snake-multi-agent.webp')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/showcase/snake-multi-agent.mp4')" type="video/mp4" />
    </video>
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">ANNOTATED SCREENSHOT // SET-OF-MARKS</div>
    <div class="ap-feature-title">Full-Page SoM + Callouts + QA Banner</div>
    <img :src="withBase('/artifacts/showcase/annotated-som-qa.webp')" alt="Annotated Set-of-Marks QA Screenshot" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">COMPLEX UI + CANVAS // 6/6 PASSED</div>
    <div class="ap-feature-title">Modal, Shadow DOM, Scroll, Kanban &amp; Canvas</div>
    <img :src="withBase('/artifacts/showcase/complex-ui-canvas.webp')" alt="Complex UI and Canvas Studio 6/6" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">FEEDBACK STUDIO // IN-PAGE HUD</div>
    <div class="ap-feature-title">Pinned Regions, Callouts &amp; Loupe</div>
    <img :src="withBase('/artifacts/showcase/feedback-studio-hud.png')" alt="Feedback Studio HUD and Pinned Boxes" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
</div>

---

## ⚖️ Key Differences: Agent Pilot vs. Standard Chrome MCP

| Capability | Standard Chrome MCP | 🚀 Agent Pilot |
| :--- | :--- | :--- |
| **Transport & Daemon** | Local process / single MCP session. | **Portless Native Messaging IPC** (`bridge.sock`, zero TCP port, zero `systemd`) + WS `58765` fallback. |
| **Connection Modes & Token Cost** | MCP-only; verbose schemas & raw DOM dumps. | **Pure-Go MCP Code Mode** (`-96.9%` schema) + **Skills + CLI** (>50% savings) + Sticky-ref **Snapshot Diff** (up to `-71.9%`). |
| **Visual QA & Annotated Screenshots** | Plain screenshots only; ad-hoc Python scripts needed. | **Built-in Annotated Screenshots** (SoM `@1, @2`, highlights, arrows, callouts, QA banners) — zero Python scripts. |
| **Browser Session & Focus Isolation** | Separate window or steals focus. | Existing Chrome profile inside isolated background **per-agent Tab Groups** (`🤖 <AgentName>`). |
| **Video Recording, Replay & Playwright** | One-off commands only. | Native `.mp4` workflow video capture (opt-in `showCursor: true`, zero FFmpeg), **Action Replay**, and **Playwright** export. |
| **Deep Web Debugging & Security** | Basic DOM and console/network reads. | Native **Lighthouse**, Core Web Vitals, **V8 Heap Diff**, **Feedback Studio**, and **dual-layer secret redaction**. |

---

## 📦 Installation & Setup

### ⚡ 1-Command Cross-Platform Install (Auto-Detects OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Zero npm dependencies — automatically detects `linux-x64` / `darwin-arm64` / `win32-x64`, verifies SHA-256, installs under `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows), adds `bin/` to `PATH`, registers the **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`), installs the skill, and prints the `extensions/` path + MCP Code Mode snippet.

| OS / Arch | Binary (added to `PATH`) | Chrome Extension (`Load unpacked`) | Primary Transport (Zero Daemon) | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Native Messaging Host (HKCU registry) + IPC | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Notes:** User data dirs (`inbox/`, `artifacts/`) are preserved on upgrade. No `systemd`/`launchd`/Task Scheduler or port `58765` is required when Native Messaging Host is installed; WebSocket `58765` remains an automatic fallback (`agent-pilot service install` is optional). Supports `--dry-run`, `--dir`, `--bin-dir`, `--no-path`, `--no-service`, `--no-skill`.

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
1. Run `npx -y github:ducconit/agent-pilot install` (strips Gatekeeper quarantine and adds `~/.agent-pilot/bin` to PATH). If `npx` is unavailable, download `agent-pilot-*-macos.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, run `xattr -dr com.apple.quarantine` on it, and run `./install.sh`.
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

### OS Bundle Guides & MCP Setup

| Platform | Automated Command | Detailed Guide |
| :--- | :--- | :--- |
| 🐧 **Linux / Ubuntu** | `./install.sh` | [Linux Guide](/bundles/README.ubuntu) |
| 🍎 **macOS** | `./install.sh` | [macOS Guide](/bundles/README.macos) |
| 🪟 **Windows** | `powershell -ExecutionPolicy Bypass -File .\install.ps1` | [Windows Guide](/bundles/README.windows) |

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
*(Pass `"args": ["mcp", "--mode", "classic"]` only when you need all 68 discrete `browser_*` tools.)*

---

## ⚠️ Disclaimer & Vibe Coding Statement

::: warning IMPORTANT CAUTION BEFORE RUNNING IN PRODUCTION
This project is an experimental tool created **100% via vibe coding with Google Antigravity**. Run inside isolated Chrome instances (`--user-data-dir`) when experimenting with autonomous agents. Provided "AS IS" without warranty or liability.
:::

<div style="text-align: center; margin: 3rem 0; color: var(--ap-text-muted); font-size: 0.85rem;">
  Engineered with Google Antigravity • Apache License 2.0 • Use at your own risk
</div>
