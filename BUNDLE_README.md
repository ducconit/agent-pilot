# 🚀 Agent Pilot — Operating System Bundles Guide

Each official release of **Agent Pilot** is packaged for target platforms with **statically linked binaries (`CGO_ENABLED=0`)**, **1-step automated installers**, and **Hybrid Native Messaging IPC** (zero open TCP port, zero `systemd`/`launchd` daemon required).

## 📚 Platform-Specific Guides

| Operating System | Architecture | Installation Guide | Included Installer | Primary Transport |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Ubuntu / Linux** | `linux-amd64` | [**Ubuntu / Linux Guide**](bundles/README.ubuntu) | `install.sh` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) |
| 🍎 **macOS** | `darwin-arm64` (Apple Silicon M1-M4) | [**macOS Guide**](bundles/README.macos) | `install.sh` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) |
| 🪟 **Windows** | `windows-amd64` | [**Windows Guide**](bundles/README.windows) | `install.ps1` | Native Messaging Host (HKCU) + IPC |

---

## ⚡ 1-Command Cross-Platform Install

```bash
npx -y github:ducconit/agent-pilot install
```

Zero npm dependencies — verifies SHA-256, strips macOS quarantine, installs under `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows), adds `bin/` to `PATH`, registers `com.ducconit.agent_pilot` Native Messaging Host, installs the skill, and prints the `extensions/` path + portless MCP Code Mode snippet.

> **Notes:** User data dirs (`inbox/`, `artifacts/`) are preserved on upgrade. WebSocket `58765` remains an automatic fallback (`agent-pilot service install` is optional).

---

## 🤖 1-Prompt Auto-Install via AI Agent (MCP Code Mode — Default)

**🐧 Linux / Ubuntu (`linux-x64`):**
```text
Install Agent Pilot on Linux/Ubuntu and configure MCP (Code Mode default, portless Native IPC):
1. Run `npx -y github:ducconit/agent-pilot install` (or download `agent-pilot-*-linux.zip` from https://github.com/ducconit/agent-pilot/releases/latest, extract to temp dir, and run `./install.sh`).
2. Verify `~/.agent-pilot/bin/agent-pilot --version` and `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`, e.g. `~/.gemini/config/mcp_config.json`) with `"command": "<absolute path to ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Verify over stdio that `agent-pilot mcp` advertises `pilot_search` and `pilot_execute`.
5. Print `~/.agent-pilot/extensions` so I can load it unpacked in `chrome://extensions`.
```

**🍎 macOS (`darwin-arm64`):**
```text
Install Agent Pilot on macOS and configure MCP (Code Mode default, portless Native IPC):
1. Run `npx -y github:ducconit/agent-pilot install` (or download `agent-pilot-*-macos.zip` from https://github.com/ducconit/agent-pilot/releases/latest, run `xattr -dr com.apple.quarantine`, and run `./install.sh`).
2. Verify `~/.agent-pilot/bin/agent-pilot --version` and `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<absolute path to ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Verify over stdio that `agent-pilot mcp` advertises `pilot_search` and `pilot_execute`.
5. Print `~/.agent-pilot/extensions` so I can load it unpacked in `chrome://extensions`.
```

**🪟 Windows (`win32-x64`, PowerShell):**
```text
Install Agent Pilot on Windows (PowerShell) and configure MCP (Code Mode default, portless Native IPC):
1. Run `npx -y github:ducconit/agent-pilot install` (or download `agent-pilot-*-windows.zip` from https://github.com/ducconit/agent-pilot/releases/latest and run `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
2. Verify `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" --version` and `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" native-host status`.
3. Configure my MCP client (`mcpServers["agent-pilot"]`) with `"command": "<escaped absolute path to %USERPROFILE%\\.agent-pilot\\bin\\agent-pilot.exe>"`, `"args": ["mcp"]`.
4. Verify over stdio that `agent-pilot.exe mcp` advertises `pilot_search` and `pilot_execute`.
5. Print `%USERPROFILE%\.agent-pilot\extensions` so I can load it unpacked in `chrome://extensions`.
```

---

## 📦 Bundle Directory Structure

```text
agent-pilot-v2.0.0-<os>/
├── extensions/            Chrome Extension (Manifest V3) — Load unpacked
├── install.sh / .ps1      1-step installer (registers Native Messaging Host)
├── skills/agent-pilot/    Agent Skill + scripts/agent-pilot(.exe) binary
└── README.md              OS-specific guide
```

## 🛠️ Build Bundles from Source

```bash
npm run pack:bundle          # all platforms
npm run pack:bundle:ubuntu   # linux-amd64
npm run pack:bundle:macos    # darwin-arm64
npm run pack:bundle:windows  # windows-amd64
```

Apache-2.0 License · Maintained by **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot
