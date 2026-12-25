---
layout: home

hero:
  name: "Agent Pilot"
  text: "Token-Efficient Browser Control, Web Testing & Debugging for AI"
  tagline: "Low Token Footprint • Skills+CLI & MCP • Annotated Screenshots • Video Recording • Action Replay & Playwright Export • Performance & Memory Leak Detection"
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

<BrowserShowcase />

<div class="ap-vibe-disclaimer">
  <div class="ap-vibe-header">
    <span>⚠️ 100% Vibe Coding Project Notice</span>
    <span class="ap-vibe-badge">🤖 GOOGLE ANTIGRAVITY</span>
  </div>
  <div class="ap-vibe-body">
    <strong>Agent Pilot was built entirely via "vibe coding" using Google Antigravity.</strong> Every component—from the Go CLI architecture and Manifest V3 Chrome extension to the MCP protocol server and documentation—was authored, refactored, and iterated autonomously by AI agents driven by prompt engineering.
    <ul>
      <li><strong>Pre-use Caution:</strong> While extensive unit, integration, and secret sanitization tests have been implemented, AI-generated code may contain unexpected edge cases or behavioral quirks. <strong>Always test in isolated browser profiles or non-production environments</strong> before granting autonomous control over sensitive web accounts.</li>
      <li><strong>Disclaimer of Liability:</strong> Provided "AS IS" without warranty of any kind. Authors and contributors assume no liability for any data loss, browser corruption, financial loss, or unauthorized actions performed by autonomous AI agents through this controller.</li>
    </ul>
  </div>
</div>

## 🎯 Core Purpose & Web Testing, QA/QC, Debugging Toolkit

**Agent Pilot** was originally built as a personal project to **replace the default Chrome MCP on Google Antigravity** and eliminate the frustrating workflow where **AI agents had to generate ad-hoc Python scripts just to interact with the browser or draw text/annotations onto images** during web testing.

Today, it solves the fundamental bottleneck of AI browser automation across any AI coding assistant: **effortless browser control with minimal token consumption**, paired with a complete suite of native tools for **automated web testing, QA/QC verification, and deep web debugging**.

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">01 // TOKEN EFFICIENCY</div>
    <div class="ap-feature-title">Effortless & Low-Token Control</div>
    <div class="ap-feature-desc">
      Sticky-ref DOM/AX snapshot diffs (<code>diff</code> / <code>snapshotDiff</code>, up to 71.9% smaller multi-turn payloads), event-driven <code>MutationObserver</code> auto-settle, and default Pure-Go MCP Code Mode cut both tokens and latency.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">02 // VISUAL QA PROOF</div>
    <div class="ap-feature-title">Annotated Screenshots</div>
    <div class="ap-feature-desc">
      Capture borderless visible viewports, full-page scrolls, or specific DOM elements (opt-in <code>--show-cursor</code>) with automatic bounding-box highlights and custom report title banners for QA documentation.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">03 // VIDEO RECORDING</div>
    <div class="ap-feature-title">Workflow Video Capture</div>
    <div class="ap-feature-desc">
      Record smooth, borderless MP4 screencast videos of automated test runs and bug reproductions (opt-in <code>showCursor: true</code>) for visual QA sign-off.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">04 // PLAYWRIGHT & REPLAY</div>
    <div class="ap-feature-title">Record, Replay & Export Playwright</div>
    <div class="ap-feature-desc">
      Record live user or AI interaction sequences, replay multi-step flows deterministically on demand, and export recorded journeys directly into production-ready Playwright test code.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">05 // PERFORMANCE</div>
    <div class="ap-feature-title">Performance & Lighthouse Audits</div>
    <div class="ap-feature-desc">
      Execute native Lighthouse audits, measure Core Web Vitals (LCP, CLS, INP), capture performance timelines, and diagnose slow resource waterfalls.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">06 // MEMORY DIAGNOSTICS</div>
    <div class="ap-feature-title">Memory Leak Detection (Heap Diff)</div>
    <div class="ap-feature-desc">
      Capture and diff V8 Heap snapshots before and after user flows to pinpoint memory leaks, detached DOM trees, and growing closure retainers.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">07 // WEB DEBUGGING</div>
    <div class="ap-feature-title">Console, Network & DOM Debugging</div>
    <div class="ap-feature-desc">
      Monitor real-time Console errors, inspect failed HTTP 4xx/5xx network payloads, extract computed CSS styles, and automatically redact sensitive information (13 regex patterns & 23 sensitive keys).
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">08 // INTERACTIVE QA</div>
    <div class="ap-feature-title">Feedback Studio & Tab Isolation</div>
    <div class="ap-feature-desc">
      Pin visual bug annotations directly on the webpage, sample pixel-accurate colors, and run multiple AI agents concurrently in background tab groups without stealing focus.
    </div>
  </div>
</div>

---

## ⚖️ Key Differences: Agent Pilot vs. Standard Chrome MCP

Why use **Agent Pilot** instead of the default Chrome MCP in Antigravity or generic browser MCP servers?

| Capability | Standard Chrome MCP | 🚀 Agent Pilot |
| :--- | :--- | :--- |
| **Connection Modes & Token Cost** | MCP-only (`stdio`/SSE); large JSON-RPC schemas & verbose DOM trees consume heavy context tokens. | Supports both **Skills + CLI** (>50% token savings) and **MCP Server**, plus compact `@1, @2` snapshots & Batch Execution. |
| **Visual QA & Annotated Screenshots** | Captures plain screenshots; AI often has to write ad-hoc Python scripts (`Pillow`/`OpenCV`) to draw boxes or text labels. | **Built-in Annotated Screenshots** (viewport, full-page, element) with automatic bounding-box highlights and QA report title banners—zero Python scripts needed. |
| **Browser Session & Focus Isolation** | Typically spawns a separate browser window or steals active window/mouse focus while you work. | Runs directly inside your active Chrome profile (preserving login sessions) inside isolated background tab groups (`🤖 Agent Pilot`) without stealing focus. |
| **Video Recording, Replay & Playwright** | Executes one-off commands with no built-in recording, action replay, or test code generation. | Native `.mp4` workflow video capture (with virtual neon cursor), deterministic **Action Replay**, and 1-click **Playwright** test code export. |
| **Deep Web Debugging & Security** | Basic DOM interaction and raw console/network inspection. | Native **Lighthouse** audits, Core Web Vitals, **V8 Heap Snapshot Diff** for memory leaks, **In-Page Feedback Studio**, and dual-layer masking of **sensitive secrets (13 regex patterns + 23 property keys)**. |

---

## 🧭 Future Direction & Roadmap

::: info STABILITY FIRST — NO NEW FEATURE EXPANSION PLANNED
Because **Agent Pilot** already covers the complete end-to-end workflow for personal and team Web Testing, QA/QC, and Debugging, **the primary goal for the future is to ensure rock-solid stability, reliability, and compatibility of the existing feature set** across browser and OS updates. There are currently **no plans to develop new features**.
:::

---

## 📦 Installation & Setup

### ⚡ 1-Command Cross-Platform Install (Auto-Detects OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Zero npm dependencies — automatically detects `linux-x64` / `darwin-arm64` / `win32-x64`, verifies SHA-256, installs everything under `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows), adds `bin/` to `PATH`, starts the background service, installs the skill, and prints the `extensions/` path and MCP Code Mode snippet.

| OS / Arch | Binary (added to `PATH`) | Chrome Extension (`Load unpacked`) | Background Service | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`, logs `~/Library/Logs/agent-pilot.{log,err}`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Task Scheduler (`AgentPilotBridge`) | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Notes:** User data dirs (`inbox/`, `artifacts/`) inside `~/.agent-pilot` are preserved on upgrade. `PATH` registration is idempotent (`.bashrc`, `.zshrc`, `.profile`, `fish`, and Windows User `PATH`). Single-IDE MCP-only users can pass `--no-service` because `agent-pilot mcp` auto-starts an embedded bridge when port `58765` is free (keep the service for multi-agent, CLI, or Feedback Studio). Supports `--dry-run`, `--dir <path>`, `--bin-dir <path>`, `--no-path`, `--no-service`, and `--no-skill`.

### 🤖 1-Prompt Auto-Install via AI Agent (MCP Code Mode — Default)

Copy the prompt matching your OS into any multilingual AI coding agent (**Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Codex**):

**🐧 Linux / Ubuntu (`linux-x64`):**
```text
Install Agent Pilot on Linux/Ubuntu and configure MCP (Code Mode is default):
1. Run `npx -y github:ducconit/agent-pilot install` (add `--no-service` if I only use a single MCP IDE; if `npx` is unavailable, download `agent-pilot-*-linux.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, and run `./install.sh` without sudo unless required).
2. Verify `~/.agent-pilot/bin/agent-pilot --version`, `~/.agent-pilot/bin/agent-pilot service status` (if service installed), and `curl -sS http://127.0.0.1:58765/health`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<absolute path to ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
4. Verify over stdio that `agent-pilot mcp` advertises exactly `pilot_search` and `pilot_execute`.
5. Print the exact unpacked extension path (`~/.agent-pilot/extensions`) so I can load it in `chrome://extensions`.
```

**🍎 macOS (Apple Silicon `darwin-arm64`):**
```text
Install Agent Pilot on macOS and configure MCP (Code Mode is default):
1. Run `npx -y github:ducconit/agent-pilot install` (it automatically strips Gatekeeper quarantine and adds `~/.agent-pilot/bin` to PATH; add `--no-service` if I only use a single MCP IDE). If `npx` is unavailable, download `agent-pilot-*-macos.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, run `xattr -dr com.apple.quarantine` on it, and run `./install.sh`.
2. Verify `~/.agent-pilot/bin/agent-pilot --version`, `~/.agent-pilot/bin/agent-pilot service status` (if service installed), and `curl -sS http://127.0.0.1:58765/health`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<absolute path to ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`, and `"env": { "AGENT_PILOT_PORT": "58765" }`.
4. Verify over stdio that `agent-pilot mcp` advertises exactly `pilot_search` and `pilot_execute`.
5. Print the exact unpacked extension path (`~/.agent-pilot/extensions`) so I can load it in `chrome://extensions`.
```

**🪟 Windows (`win32-x64`, PowerShell):**
```text
Install Agent Pilot on Windows (PowerShell) and configure MCP (Code Mode is default):
1. Run `npx -y github:ducconit/agent-pilot install` (add `--no-service` if I only use a single MCP IDE; if `npx` is unavailable, download `agent-pilot-*-windows.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to a temp dir, and run `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
2. Verify `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" --version`, `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" service status` (if service installed), and `Invoke-RestMethod http://127.0.0.1:58765/health`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<escaped absolute path to %USERPROFILE%\\.agent-pilot\\bin\\agent-pilot.exe>"`, `"args": ["mcp"]`, and `"env": { "AGENT_PILOT_PORT": "58765" }`.
4. Verify over stdio that `agent-pilot.exe mcp` advertises exactly `pilot_search` and `pilot_execute`.
5. Print the exact unpacked extension path (`%USERPROFILE%\.agent-pilot\extensions`) so I can load it in `chrome://extensions`.
```

Choose the installation method suited to your environment:

| Method | Recommended For | Details & Characteristics |
| :--- | :--- | :--- |
| 🌟 **Method 1: OS-Specific Release Bundle (Recommended)** | End users, QA engineers, daily workstations | **Optimized for your operating system.** Each bundle contains only the native binary for your OS, an automated 1-step installer script (`install.sh` / `install.ps1`), and the unpacked Chrome extension. Automatically sets up `PATH` and registers the background daemon (`systemd` / `launchd` / Windows service). |
| ⚡ **Method 2: Quick Install for AI Agents (`npx skills add`)** | Fast bootstrapping for AI coding assistants | **Single-command agent setup.** Installs the Agent Pilot skill directly into your AI assistant. *Note:* Because this package is designed for cross-platform agent bootstrapping, it bundles pre-compiled binaries for **all 3 operating systems** (Linux, macOS, Windows) inside `skills/agent-pilot/scripts/`, resulting in a larger package download. |
| 🛠️ **Method 3: Build & Install from Source Code** | Developers, contributors, custom fork maintainers | Full source code checkout. Build the standalone Go CLI binary with `go build` and load `extensions/` directly in Chrome. |

---

### Method 1: OS-Specific Release Bundle (Recommended)

This is the **recommended installation method** because each release bundle is specifically packaged and trimmed for your operating system, ensuring optimal disk footprint and native service integration.

#### Step 1: Download & Run the 1-Step Installer

| Platform | Package Bundle | Automated Command | Detailed Guide |
| :--- | :--- | :--- | :--- |
| 🐧 **Linux / Ubuntu** | `agent-pilot-*-linux.zip` | `./install.sh` | [Linux Guide](/bundles/README.ubuntu) |
| 🍎 **macOS** | `agent-pilot-*-macos.zip` | `./install.sh` | [macOS Guide](/bundles/README.macos) |
| 🪟 **Windows** | `agent-pilot-*-windows.zip` | `powershell -ExecutionPolicy Bypass -File .\install.ps1` | [Windows Guide](/bundles/README.windows) |

The installer automatically installs everything under `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows), adds `~/.agent-pilot/bin` to your user `PATH`, registers the auto-starting background service, and syncs the Chrome extension to `~/.agent-pilot/extensions`.

Verify the background service:
```bash
agent-pilot service status
```

#### Step 2: Load the Chrome Extension
1. Open Google Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** toggle in the top-right corner.
3. Click **Load unpacked** in the top-left and select the unpacked `extensions/` directory.
4. Pin the **Agent Pilot (📌)** icon to your Chrome toolbar.

---

### Method 2: Quick Install for AI Agents (`npx skills add`)

If you want to rapidly equip your AI assistant without downloading release archives manually, use the [skills.sh](https://skills.sh/) ecosystem command:

```bash
npx skills add https://github.com/ducconit/agent-pilot -g --all
```

> 💡 **Quick Install Note**: This method is intended for **fast AI agent bootstrapping** across any host environment. Because it is multi-platform, the installed skill package contains pre-compiled binaries for **all 3 operating systems** (Linux `agent-pilot`, macOS `agent-pilot`, Windows `agent-pilot.exe`) in `skills/agent-pilot/scripts/`. For a lightweight, OS-tailored setup with automated system daemon registration, prefer **Method 1 (OS-Specific Release Bundle)**.

To load the extension into Chrome, open the cloned skill directory or download `extensions/` and load it via `chrome://extensions` (Load unpacked).

---

### Method 3: Build & Install from Source Code

For developers who want to modify Go backend code, develop Chrome extension features, or run local tests:

1. **Clone the repository**:
   ```bash
   git clone https://github.com/ducconit/agent-pilot.git
   cd agent-pilot
   ```

2. **Build the Go CLI binary**:
   ```bash
   go build -o bin/agent-pilot ./cli/cmd/agent-pilot
   ```

3. **Install the CLI and background service**:
   ```bash
   ./bin/agent-pilot service install
   ./bin/agent-pilot service status
   ```

4. **Load the extension**:
   Open Chrome → `chrome://extensions` → Enable **Developer mode** → Click **Load unpacked** → Select the `extensions/` directory in the repository.

---

## 🤖 Connecting to Any AI Assistant or Client

Once installed, Agent Pilot works universally with any AI coding assistant or automation tool via **Agent Skills + Command Line (CLI)** or **Model Context Protocol (MCP)**:

#### Option A: Agent Skills + Command Line (CLI)
Works out-of-the-box with **Claude Code**, **Cursor**, **Windsurf**, **Google Antigravity**, **Cline / Roo Code**, **OpenCode**, **Codex**, **Aider**, and any agent capable of running shell commands:
```bash
# Install via skills.sh ecosystem
npx skills add https://github.com/ducconit/agent-pilot -g --all

# Or install directly via the standalone CLI
agent-pilot skill install --force
agent-pilot skill install --agy --force   # Antigravity (~/.gemini/config/skills)
```

#### Option B: Model Context Protocol (MCP) Server (`mcp.json`)
Works with any MCP-compatible client (**Claude Desktop**, **Claude Code**, **Cursor**, **Windsurf**, **Google Antigravity**, **Zed**, **Continue**, etc.). **Pure-Go Code Mode is the default** (2 sandboxed tools, 96.9% smaller schema, zero Node.js; pass `--mode classic` only if you need Classic 68-tool mode):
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

---

## ⚠️ Disclaimer & Vibe Coding Statement

::: warning IMPORTANT CAUTION BEFORE RUNNING IN PRODUCTION
This project is an experimental tool created **100% via vibe coding with Google Antigravity**.

* **No Human Handcrafted Code**: All logic, tests, and configurations were synthesized by AI agents through natural language interaction.
* **Sandbox Verification Recommended**: Run inside isolated Chrome instances (`--user-data-dir`) or non-logged-in sessions when experimenting with autonomous agents.
* **Limitation of Liability**: In no event shall the authors, maintainers, or Google be held liable for any direct, indirect, incidental, or consequential damages (including loss of data, unauthorized purchases, account lockouts, or financial losses) resulting from the execution of AI actions via Agent Pilot.
:::

---

<div style="text-align: center; margin: 3rem 0; color: var(--ap-text-muted); font-size: 0.85rem;">
  Engineered with Google Antigravity • Apache License 2.0 • Use at your own risk
</div>
