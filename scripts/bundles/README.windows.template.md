# 🪟 Agent Pilot — Windows Installation Guide ({{VERSION}})

> **Platform:** {{PLATFORM}} (`{{ARCH}}`) • **Binary:** `{{BINARY_NAME}}` • **Primary Transport:** Native Messaging Host (`HKCU`) + IPC (zero TCP port, zero Task Scheduler)

## 1. Automated Installation (PowerShell)
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

What `install.ps1` does:
1. Installs `{{BINARY_NAME}}` to `%USERPROFILE%\.agent-pilot\bin\{{BINARY_NAME}}`, unblocks it, and adds `bin\` to User `PATH`.
2. Syncs `extensions\` to `%USERPROFILE%\.agent-pilot\extensions` (preserving `inbox\` and `artifacts\`).
3. Registers **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) in `HKCU` registry (falls back to `service install` only if registration fails).
4. Installs the embedded `agent-pilot` Skill.

## 2. Load the Chrome Extension & Verify
1. Open Chrome → `chrome://extensions` → enable **Developer mode** → click **Load unpacked** → select `%USERPROFILE%\.agent-pilot\extensions`.
2. Pin **Agent Pilot (📌)** and verify:
   ```powershell
   {{BINARY_NAME}} --version
   {{BINARY_NAME}} native-host status
   ```
   *(Port `58765` stays intentionally empty when Native IPC is active. Optional fallback daemon: `{{BINARY_NAME}} service install`.)*

## 3. MCP Server Configuration (`stdio` — Code Mode Default)

| AI Client | Config File |
| :--- | :--- |
| **Google Antigravity** | `%USERPROFILE%\.gemini\config\mcp_config.json` |
| **Claude Desktop** | `%APPDATA%\Claude\claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- {{BINARY_NAME}} mcp` |
| **Cursor** | `%USERPROFILE%\.cursor\mcp.json` |
| **Windsurf** | `%USERPROFILE%\.codeium\windsurf\mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "C:\\Users\\YOUR_USER\\.agent-pilot\\bin\\{{BINARY_NAME}}",
      "args": ["mcp"]
    }
  }
}
```
*(Escape backslashes as `\\` or use `/`. Add `"--mode", "classic"` only for all 68 discrete `browser_*` tools.)*

## 4. Skill Install & CLI Examples
```powershell
{{BINARY_NAME}} skill install --force
{{BINARY_NAME}} skill install --agy --force
{{BINARY_NAME}} open "http://127.0.0.1:3000" --settle --agent-name "QA-Win"
{{BINARY_NAME}} snapshot --diff
{{BINARY_NAME}} screenshot -o "$env:TEMP\check.webp" --format webp -i --title "Windows QA"
{{BINARY_NAME}} extensions reload
```

## 5. Windows Troubleshooting
- **`running scripts is disabled`:** Always use `-ExecutionPolicy Bypass -File .\install.ps1`.
- **JSON escape sequence error:** Use `\\` or `/` in MCP config paths.
- **Chrome 137+ ignores `--load-extension`:** Load unpacked via `chrome://extensions`.

Repository: https://github.com/ducconit/agent-pilot
