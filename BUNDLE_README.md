# 🚀 Agent Pilot — Operating System Bundles Guide

Each official release of **Agent Pilot** is packaged specifically for target platforms with **statically linked binaries (`CGO_ENABLED=0`)**, **1-step automated installers**, and **platform-specific MCP / Background Service setup guides**:

## 📚 Platform-Specific Guides

| Operating System | Architecture | Installation Guide | Included Installer | Background Daemon |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Ubuntu / Linux** | `linux-amd64` | [**Ubuntu / Linux Guide**](bundles/README.ubuntu) | `install.sh` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) |
| 🍎 **macOS** | `darwin-arm64` (Apple Silicon M1-M4) | [**macOS Guide**](bundles/README.macos) | `install.sh` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`) |
| 🪟 **Windows** | `windows-amd64` | [**Windows Guide**](bundles/README.windows) | `install.ps1` | `Task Scheduler` (`AgentPilotBridge`) |

---

## 🤖 1-Prompt Auto-Install via AI Agent (MCP Code Mode — Default)

Or run the zero-dependency cross-platform CLI installer directly from GitHub:

```bash
npx -y github:ducconit/agent-pilot install
```

| OS / Arch | Binary (added to `PATH`) | Chrome Extension (`Load unpacked`) | Background Service | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`, logs `~/Library/Logs/agent-pilot.{log,err}`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Task Scheduler (`AgentPilotBridge`) | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Notes:** User data dirs (`inbox/`, `artifacts/`) inside `~/.agent-pilot` are preserved on upgrade. `PATH` registration is idempotent (`.bashrc`, `.zshrc`, `.profile`, `fish`, and Windows User `PATH`). Single-IDE MCP-only users can pass `--no-service` because `agent-pilot mcp` auto-starts an embedded bridge when port `58765` is free. Supports `--dry-run`, `--dir <path>`, `--bin-dir <path>`, `--no-path`, `--no-service`, and `--no-skill`.

Paste the prompt for your OS into any multilingual AI coding agent (**Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Codex**):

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

---

## 📦 Bundle Directory Structure

Running `npm run pack:bundle` produces standalone release `.zip` archives under `dist/bundles/`:

```text
agent-pilot-v1.6.0-<os>/
├── extensions/            Chrome Extension (Manifest V3) — loaded unpacked in Chrome
├── install.sh / .ps1      1-step platform installer script
├── skills/agent-pilot/    Agent Skill + scripts/agent-pilot(.exe) native CLI/MCP
└── README.md              OS-specific guide compiled for the platform
```

---

## 🛠️ Build Bundles from Source

```bash
# Package all platforms (Linux, macOS, Windows):
npm run pack:bundle

# Or package individual platforms:
npm run pack:bundle:ubuntu    # Ubuntu / Linux (linux-amd64)
npm run pack:bundle:macos     # macOS Apple Silicon (darwin-arm64)
npm run pack:bundle:windows   # Windows (windows-amd64)
```

---
Apache-2.0 License · Maintained by **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot
