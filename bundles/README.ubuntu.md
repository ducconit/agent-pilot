# 🐧 Agent Pilot — Ubuntu / Linux Installation Guide

> **Platform:** Linux (`linux-amd64`) • **Version:** `v2.0.0` • **Primary Transport:** Native Messaging IPC (`~/.agent-pilot/bridge.sock`, zero TCP port, zero `systemd`)

## 1. Quick Automated Install

### Option A — 1-Command Cross-Platform Installer
```bash
npx -y github:ducconit/agent-pilot install
```

### Option B — From Downloaded Bundle (`agent-pilot-*-linux.zip`)
```bash
unzip agent-pilot-*-linux.zip
cd agent-pilot-*-linux
chmod +x install.sh
./install.sh
```

What `install.sh` does:
1. Installs static binary to `~/.agent-pilot/bin/agent-pilot` and adds it to `PATH` (`.bashrc` / `.zshrc` / `.profile` / `fish`).
2. Syncs the Chrome MV3 extension to `~/.agent-pilot/extensions` (preserving `inbox/` and `artifacts/`).
3. Registers **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) across Chrome / Chromium / Brave / Edge (falls back to `service install` only if registration fails).
4. Installs the embedded `agent-pilot` Skill.

## 2. Load the Chrome Extension
1. Open Chrome → `chrome://extensions` → enable **Developer mode**.
2. Click **Load unpacked** → select `~/.agent-pilot/extensions`.
3. Pin **Agent Pilot (📌)** to your toolbar.

## 3. Verify Connectivity
```bash
agent-pilot --version
agent-pilot native-host status
```
*(When Native IPC is active, port `58765` is intentionally empty and no `systemd` daemon is needed. Optional WS fallback daemon: `agent-pilot service install`.)*

## 4. MCP Server Configuration (`stdio` — Code Mode Default)

| AI Client | Config File |
| :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` |
| **Claude Desktop** | `~/.config/Claude/claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot mcp` |
| **Cursor** | `~/.cursor/mcp.json` |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "/home/YOUR_USER/.agent-pilot/bin/agent-pilot",
      "args": ["mcp"]
    }
  }
}
```
*(Add `"--mode", "classic"` only for all 68 discrete `browser_*` tools. Replace `YOUR_USER` with your username.)*

## 5. Agent Skill Install & CLI Examples
```bash
npx skills add https://github.com/ducconit/agent-pilot -g --all
# Or:
agent-pilot skill install --force
agent-pilot skill install --agy --force

# Quick CLI examples
agent-pilot open "http://127.0.0.1:3000" --settle --agent-name "QA-Linux"
agent-pilot snapshot --diff
agent-pilot screenshot -o /tmp/check.webp --format webp -i --title "Linux QA"
agent-pilot extensions reload
```

## 6. Linux Troubleshooting
- **`command not found: agent-pilot`:** Run `source ~/.bashrc` (or `~/.zshrc`).
- **Chrome 137+ ignores `--load-extension`:** Load unpacked manually via `chrome://extensions`; use Chrome for Testing for headless CI.
- **Socket path >96 bytes:** Automatically hashed into `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` (or `/tmp/ap-<uid>/ap-*.sock`).
- **Black headless screenshots:** Run with `xvfb-run -a` or `--disable-gpu --ozone-platform=x11`.
- **Optional fallback daemon:** `AGENT_PILOT_TRANSPORT=ws agent-pilot service install`.

Repository: https://github.com/ducconit/agent-pilot
