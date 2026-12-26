# 🍎 Agent Pilot — macOS Installation Guide

> **Platform:** macOS Apple Silicon (`darwin-arm64`) • **Version:** `v2.0.0` • **Primary Transport:** Native Messaging IPC (`~/.agent-pilot/bridge.sock`, zero TCP port, zero `launchd`)

## 1. Quick Automated Install

### Option A — 1-Command Cross-Platform Installer
```bash
npx -y github:ducconit/agent-pilot install
```

### Option B — From Downloaded Bundle (`agent-pilot-*-macos.zip`)
```bash
unzip agent-pilot-*-macos.zip
cd agent-pilot-*-macos
xattr -dr com.apple.quarantine .
chmod +x install.sh
./install.sh
```

What `install.sh` does:
1. Removes Gatekeeper quarantine attributes (`xattr -cr`).
2. Installs static binary to `~/.agent-pilot/bin/agent-pilot` and adds it to `PATH` (`.zshrc` / `.bashrc` / `.profile` / `fish`).
3. Syncs the Chrome MV3 extension to `~/.agent-pilot/extensions` (preserving `inbox/` and `artifacts/`).
4. Registers **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) across Chrome / Chromium / Brave / Edge (falls back to `service install` only if registration fails).
5. Installs the embedded `agent-pilot` Skill.

## 2. Load the Chrome Extension
1. Open Chrome → `chrome://extensions` → enable **Developer mode**.
2. Click **Load unpacked** → select `~/.agent-pilot/extensions`.
3. Pin **Agent Pilot (📌)** to your toolbar.

## 3. Verify Connectivity
```bash
agent-pilot --version
agent-pilot native-host status
```
*(When Native IPC is active, port `58765` is intentionally empty and no `launchd` plist is needed. Optional WS fallback daemon: `agent-pilot service install`.)*

## 4. MCP Server Configuration (`stdio` — Code Mode Default)

| AI Client | Config File |
| :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` |
| **Claude Desktop** | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot mcp` |
| **Cursor** | `~/.cursor/mcp.json` |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "/Users/YOUR_USER/.agent-pilot/bin/agent-pilot",
      "args": ["mcp"]
    }
  }
}
```
*(Use the absolute path because Finder/Dock apps do not always inherit shell `PATH`. Add `"--mode", "classic"` only for all 68 discrete `browser_*` tools.)*

## 5. Agent Skill Install & CLI Examples
```bash
npx skills add https://github.com/ducconit/agent-pilot -g --all
# Or:
agent-pilot skill install --force
agent-pilot skill install --agy --force

# Quick CLI examples
agent-pilot open "http://127.0.0.1:3000" --settle --agent-name "QA-macOS"
agent-pilot snapshot --diff
agent-pilot screenshot -o /tmp/check.webp --format webp -i --title "macOS QA"
agent-pilot extensions reload
```

## 6. macOS Troubleshooting
- **"cannot be opened because the developer cannot be verified":** Run `xattr -dr com.apple.quarantine ~/.agent-pilot`.
- **`spawn agent-pilot ENOENT`:** Always use the full `/Users/YOUR_USER/.agent-pilot/bin/agent-pilot` path in GUI MCP configs.
- **Socket path >96 bytes:** Automatically hashed into a user-private temp dir (`ap-*.sock`).
- **Chrome 137+ ignores `--load-extension`:** Load unpacked via `chrome://extensions` manually.
- **Optional fallback daemon:** `AGENT_PILOT_TRANSPORT=ws agent-pilot service install`.

Repository: https://github.com/ducconit/agent-pilot
