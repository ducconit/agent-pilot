# 🪟 Agent Pilot — Windows Installation Guide

> **Platform:** Windows (`windows-amd64`) • **Version:** `v2.0.0` • **Primary Transport:** Native Messaging Host (`HKCU`) + IPC (zero TCP port, zero Task Scheduler daemon)

## 1. Quick Automated Install

### Option A — 1-Command Cross-Platform Installer (PowerShell)
```powershell
npx -y github:ducconit/agent-pilot install
```

### Option B — From Downloaded Bundle (`agent-pilot-*-windows.zip`)
```powershell
Expand-Archive -Path .\agent-pilot-*-windows.zip -DestinationPath .\agent-pilot
cd .\agent-pilot\agent-pilot-*-windows
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

What `install.ps1` does:
1. Installs `agent-pilot.exe` to `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe`, unblocks it, and adds `bin\` to User `PATH`.
2. Syncs the Chrome MV3 extension to `%USERPROFILE%\.agent-pilot\extensions` (preserving `inbox\` and `artifacts\`).
3. Registers **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) in `HKCU` registry (falls back to `service install` only if registration fails).
4. Installs the embedded `agent-pilot` Skill.

## 2. Load the Chrome Extension
1. Open Chrome → `chrome://extensions` → enable **Developer mode**.
2. Click **Load unpacked** → select `%USERPROFILE%\.agent-pilot\extensions`.
3. Pin **Agent Pilot (📌)** to your toolbar.

## 3. Verify Connectivity
```powershell
agent-pilot.exe --version
agent-pilot.exe native-host status
```
*(When Native IPC is active, port `58765` is intentionally empty and no Task Scheduler job is needed. Optional WS fallback daemon: `agent-pilot.exe service install`.)*

## 4. MCP Server Configuration (`stdio` — Code Mode Default)

| AI Client | Config File |
| :--- | :--- |
| **Google Antigravity** | `%USERPROFILE%\.gemini\config\mcp_config.json` |
| **Claude Desktop** | `%APPDATA%\Claude\claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot.exe mcp` |
| **Cursor** | `%USERPROFILE%\.cursor\mcp.json` |
| **Windsurf** | `%USERPROFILE%\.codeium\windsurf\mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "C:\\Users\\YOUR_USER\\.agent-pilot\\bin\\agent-pilot.exe",
      "args": ["mcp"]
    }
  }
}
```
*(Escape backslashes as `\\` or use forward slashes `/`. Add `"--mode", "classic"` only for all 68 discrete `browser_*` tools.)*

## 5. Agent Skill Install & CLI Examples
```powershell
npx skills add https://github.com/ducconit/agent-pilot -g --all
# Or:
agent-pilot.exe skill install --force
agent-pilot.exe skill install --agy --force

# Quick CLI examples
agent-pilot.exe open "http://127.0.0.1:3000" --settle --agent-name "QA-Win"
agent-pilot.exe snapshot --diff
agent-pilot.exe screenshot -o "$env:TEMP\check.webp" --format webp -i --title "Windows QA"
agent-pilot.exe extensions reload
```

## 6. Windows Troubleshooting
- **`running scripts is disabled`:** Always pass `-ExecutionPolicy Bypass -File .\install.ps1`.
- **JSON escape sequence error:** Use `\\` or `/` in MCP config paths.
- **Chrome 137+ ignores `--load-extension`:** Load unpacked via `chrome://extensions` manually.
- **Optional fallback daemon:** `$env:AGENT_PILOT_TRANSPORT="ws"; agent-pilot.exe service install`.

Repository: https://github.com/ducconit/agent-pilot
