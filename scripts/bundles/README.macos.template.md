# 🍎 Agent Pilot {{VERSION}} — macOS ({{PLATFORM}})

Dedicated installation bundle for **macOS ({{ARCH}} — Apple Silicon M1-M4)**, packaging the Chrome Extension, static MCP Server binary, and Agent Skill:

```text
agent-pilot-{{VERSION}}-{{PLATFORM}}/
├── extensions/            Chrome Extension (Manifest V3) — loaded unpacked in Chrome/Brave/Arc
├── install.sh             1-step automated installation script for macOS (clears Gatekeeper quarantine)
├── skills/agent-pilot/    Agent Skill + scripts/{{BINARY_NAME}} native binary
└── README.md              Documentation for macOS
```

## System Requirements
- **OS**: macOS 12 Monterey or higher (`darwin-arm64` for M1/M2/M3/M4 or `darwin-amd64` for Intel)
- **Browser**: Google Chrome 116+, Brave, Arc, or Microsoft Edge (Side Panel API support)
- **Dependencies**: Zero runtime dependencies (`skills/agent-pilot/scripts/{{BINARY_NAME}}` is statically linked)

---

## ⚡ 1-Step Quick Install (Recommended)

Via `npx` from GitHub (auto-downloads, verifies SHA-256, strips Gatekeeper quarantine, installs under `~/.agent-pilot`, and adds `~/.agent-pilot/bin` to `PATH`):

```bash
npx -y github:ducconit/agent-pilot install
```

Or open **Terminal** (or iTerm2) in the unpacked directory and run:

```bash
chmod +x ./install.sh && ./install.sh
```

The `install.sh` script automatically:
1. Strips **macOS Gatekeeper quarantine flags** (`xattr -cr`) to prevent macOS from blocking background MCP process spawning.
2. Installs `agent-pilot` binary into `~/.agent-pilot/bin/agent-pilot` and syncs the extension to `~/.agent-pilot/extensions` (preserves `inbox/` and `artifacts/`).
3. Adds `export PATH="$HOME/.agent-pilot/bin:$PATH"` to your shell profile (`~/.zshrc`, `~/.bashrc`, `~/.profile`, or `fish`).
4. Registers and starts `launchd` background agent (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`).
5. Installs Agent Skill to `~/.agents/skills/agent-pilot` and `~/.gemini/config/skills/agent-pilot` (Antigravity).
6. Prints the ready-to-use MCP JSON configuration with exact macOS absolute paths.

---

## 🛠️ Manual Step-by-Step Installation

### Step 1: Clear Gatekeeper Quarantine & Install Binary
> ⚠️ **Important on macOS**: Files downloaded via Safari/Chrome are tagged with `com.apple.quarantine`. If not stripped, IDEs (Claude Desktop, Cursor, Antigravity) will be silently blocked from launching `agent-pilot mcp`.

```bash
# 1. Clear macOS Gatekeeper quarantine attribute
xattr -cr .
chmod +x ./skills/agent-pilot/scripts/{{BINARY_NAME}}

# 2. Copy binary to ~/.agent-pilot/bin
mkdir -p ~/.agent-pilot/bin
cp ./skills/agent-pilot/scripts/{{BINARY_NAME}} ~/.agent-pilot/bin/agent-pilot

# 3. Ensure ~/.agent-pilot/bin is in PATH (add to ~/.zshrc if needed)
export PATH="$HOME/.agent-pilot/bin:$PATH"

# 4. Install and enable launchd daemon
agent-pilot service install
agent-pilot service status
```

### Step 2: Load Chrome Extension
1. Open Chrome/Brave/Arc, navigate to `chrome://extensions`.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** → select `extensions/`.
4. Pin the **Agent Pilot (📌)** icon to your toolbar.

### Step 3: MCP Configuration for macOS Assistants
Add to your AI agent MCP configuration (e.g. `~/Library/Application Support/Claude/claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "/Users/YOUR_USERNAME/.agent-pilot/bin/agent-pilot",
      "args": ["mcp"]
    }
  }
}
```
*(**MCP Code Mode** is the default — exposes 2 Pure-Go sandboxed tools with a 96.9% smaller schema. Pass `"args": ["mcp", "--mode", "classic"]` or `AGENT_PILOT_MCP_MODE=classic` only if you need Classic 68-tool mode.)*
*(Replace `YOUR_USERNAME` with your macOS username, or run `which agent-pilot` to get the exact path)*.

---

## 🔍 Verification & Troubleshooting

Check running `launchd` daemon:
```bash
launchctl list | grep agentpilot
```

Test CLI directly:
```bash
agent-pilot tabs
agent-pilot open "https://example.com" --active
```
