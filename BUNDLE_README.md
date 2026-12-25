# 🚀 Agent Pilot — Operating System Bundles Guide

Each official release of **Agent Pilot** is packaged specifically for target platforms with **statically linked binaries (`CGO_ENABLED=0`)**, **1-step automated installers**, and **platform-specific MCP / Background Service setup guides**:

## 📚 Platform-Specific Guides

| Operating System | Architecture | Installation Guide | Included Installer | Background Daemon |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Ubuntu / Linux** | `linux-amd64` | [**Ubuntu / Linux Guide**](bundles/README.ubuntu) | `install.sh` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) |
| 🍎 **macOS** | `darwin-arm64` (Apple Silicon M1-M4) | [**macOS Guide**](bundles/README.macos) | `install.sh` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`) |
| 🪟 **Windows** | `windows-amd64` | [**Windows Guide**](bundles/README.windows) | `install.ps1` | `Task Scheduler` (`AgentPilotBridge`) |

---

## 🤖 1-Prompt Auto-Install via AI Agent (MCP Code Mode — Recommended)

Or run the zero-dependency cross-platform CLI installer directly from GitHub:

```bash
npx -y github:ducconit/agent-pilot install
```

Paste the prompt for your OS into any multilingual AI coding agent (**Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Codex**):

**🐧 Linux / Ubuntu (`linux-amd64`):**
```text
Install Agent Pilot on Linux/Ubuntu and configure MCP Code Mode (`--mode code`):
1. Download the latest `agent-pilot-*-linux.zip` release from https://github.com/ducconit/agent-pilot/releases/latest and extract it to a permanent folder (`~/agent-pilot`).
2. Run `./install.sh` inside the extracted folder (do not use sudo unless required).
3. Verify `agent-pilot --version`, `agent-pilot service status`, and `curl -sS http://127.0.0.1:58765/health`.
4. Run `agent-pilot skill install --force`.
5. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<full path to agent-pilot>"`, `"args": ["mcp", "--mode", "code"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
6. Verify over stdio that `agent-pilot mcp --mode code` advertises exactly `pilot_search` and `pilot_execute`.
7. Print the extracted `extensions/` folder path so I can load it unpacked in `chrome://extensions`.
```

**🍎 macOS (Apple Silicon `darwin-arm64`):**
```text
Install Agent Pilot on macOS and configure MCP Code Mode (`--mode code`):
1. Download the latest `agent-pilot-*-macos.zip` release from https://github.com/ducconit/agent-pilot/releases/latest and extract it to a permanent folder (`~/agent-pilot`).
2. Strip Gatekeeper quarantine first: `xattr -dr com.apple.quarantine ~/agent-pilot`.
3. Run `./install.sh` inside the extracted folder.
4. Verify `agent-pilot --version`, `agent-pilot service status`, and `curl -sS http://127.0.0.1:58765/health`.
5. Run `agent-pilot skill install --force`.
6. Configure my MCP client (`mcpServers["agent-pilot"]`) using the absolute binary path (e.g. `~/.local/bin/agent-pilot`), `"args": ["mcp", "--mode", "code"]`, and `"env": { "AGENT_PILOT_PORT": "58765" }`.
7. Verify over stdio that `agent-pilot mcp --mode code` advertises exactly `pilot_search` and `pilot_execute`.
8. Print the extracted `extensions/` folder path so I can load it unpacked in `chrome://extensions`.
```

**🪟 Windows (`windows-amd64`, PowerShell):**
```text
Install Agent Pilot on Windows (PowerShell) and configure MCP Code Mode (`--mode code`):
1. Download the latest `agent-pilot-*-windows.zip` release from https://github.com/ducconit/agent-pilot/releases/latest and extract it to `%LOCALAPPDATA%\AgentPilot`.
2. Run `powershell -ExecutionPolicy Bypass -File .\install.ps1` inside the extracted folder.
3. Verify `agent-pilot.exe --version`, `agent-pilot.exe service status`, and `Invoke-RestMethod http://127.0.0.1:58765/health`.
4. Run `agent-pilot.exe skill install --force`.
5. Configure my MCP client (`mcpServers["agent-pilot"]`) with the full path to `agent-pilot.exe`, `"args": ["mcp", "--mode", "code"]`, and `"env": { "AGENT_PILOT_PORT": "58765" }`.
6. Verify over stdio that `agent-pilot.exe mcp --mode code` advertises exactly `pilot_search` and `pilot_execute`.
7. Print the extracted `extensions\` folder path so I can load it unpacked in `chrome://extensions`.
```

---

## 📦 Bundle Directory Structure

Running `npm run pack:bundle` produces standalone release `.zip` archives under `dist/bundles/`:

```text
agent-pilot-v1.4.0-<os>/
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
MIT License · Maintained by **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot
