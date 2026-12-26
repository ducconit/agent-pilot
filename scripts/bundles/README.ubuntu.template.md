# 🐧 Agent Pilot — Ubuntu / Linux Installation Guide ({{VERSION}})

> **Platform:** {{PLATFORM}} (`{{ARCH}}`) • **Binary:** `{{BINARY_NAME}}` • **Primary Transport:** Native Messaging IPC (`~/.agent-pilot/bridge.sock`, zero TCP port, zero `systemd`)

## 1. Automated Installation
```bash
chmod +x install.sh
./install.sh
```

What `install.sh` does:
1. Installs `{{BINARY_NAME}}` to `~/.agent-pilot/bin/{{BINARY_NAME}}` and adds it to `PATH` (`.bashrc` / `.zshrc` / `.profile` / `fish`).
2. Syncs `extensions/` to `~/.agent-pilot/extensions` (preserving `inbox/` and `artifacts/`).
3. Registers **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) across Chrome / Chromium / Brave / Edge (falls back to `service install` only if registration fails).
4. Installs the embedded `agent-pilot` Skill.

## 2. Load the Chrome Extension & Verify
1. Open Chrome → `chrome://extensions` → enable **Developer mode** → click **Load unpacked** → select `~/.agent-pilot/extensions`.
2. Pin **Agent Pilot (📌)** and verify:
   ```bash
   {{BINARY_NAME}} --version
   {{BINARY_NAME}} native-host status
   ```
   *(Port `58765` stays intentionally empty when Native IPC is active. Optional fallback daemon: `{{BINARY_NAME}} service install`.)*

## 3. MCP Server Configuration (`stdio` — Code Mode Default)

| AI Client | Config File |
| :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` |
| **Claude Desktop** | `~/.config/Claude/claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- {{BINARY_NAME}} mcp` |
| **Cursor** | `~/.cursor/mcp.json` |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "/home/YOUR_USER/.agent-pilot/bin/{{BINARY_NAME}}",
      "args": ["mcp"]
    }
  }
}
```
*(Add `"--mode", "classic"` only for all 68 discrete `browser_*` tools.)*

## 4. Skill Install & CLI Examples
```bash
{{BINARY_NAME}} skill install --force
{{BINARY_NAME}} skill install --agy --force
{{BINARY_NAME}} open "http://127.0.0.1:3000" --settle --agent-name "QA-Linux"
{{BINARY_NAME}} snapshot --diff
{{BINARY_NAME}} screenshot -o /tmp/check.webp --format webp -i --title "Linux QA"
{{BINARY_NAME}} extensions reload
```

## 5. Linux Troubleshooting
- **`command not found`:** Run `source ~/.bashrc` (or `~/.zshrc`).
- **Chrome 137+ ignores `--load-extension`:** Load unpacked via `chrome://extensions`.
- **Socket path >96 bytes:** Automatically hashed into `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock`.
- **Black headless screenshots:** Run with `xvfb-run -a` or `--disable-gpu --ozone-platform=x11`.

Repository: https://github.com/ducconit/agent-pilot
