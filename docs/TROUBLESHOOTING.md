# 🔍 Common Issues & Troubleshooting

Step-by-step diagnostics for installing, configuring, and running **Agent Pilot** over **Hybrid Native Messaging IPC** (primary) and **WebSocket `58765` fallback**.

::: warning 100% Vibe Coding Notice
Agent Pilot is experimental software created 100% via vibe coding with Google Antigravity. Always test inside isolated browser profiles or non-production environments.
:::

---

## 📋 Quick Diagnostic Checklist

```bash
# 1. Confirm CLI version
agent-pilot version

# 2. Check Native Messaging Host & Unix IPC socket (primary, zero TCP port)
agent-pilot native-host status

# 3. Optional: check WebSocket/HTTP fallback health (only if running fallback daemon)
curl -s http://127.0.0.1:58765/health

# 4. List managed tabs
agent-pilot tabs --format json
```

---

## 1. Native Messaging IPC & Bridge Issues

### 1.1 `native-host status` shows `reachable=false` or `Extension Connected: false`

#### Causes:
1. Chrome extension is not loaded or disabled in `chrome://extensions`.
2. Extension ID is not listed in `allowed_origins` of `com.ducconit.agent_pilot.json`.
3. `binary` path inside the Native Host manifest is stale or missing.
4. `AGENT_PILOT_HOME` path length exceeds 96 bytes (Unix `sun_path` limit) — Agent Pilot automatically hashes the socket into `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` (or `/tmp/ap-<uid>/ap-*.sock`), so verify both client and host share the same `AGENT_PILOT_HOME` / `XDG_RUNTIME_DIR`.

#### Solutions:
1. **Re-register the Native Messaging Host** pointing to the installed binary:
   ```bash
   agent-pilot native-host install --binary "$(command -v agent-pilot)"
   agent-pilot native-host status
   ```
   *(On a custom Chrome `--user-data-dir`, pass `--user-data-dir /path/to/profile` so the manifest installs into that profile too.)*
2. **Reload the extension** via `chrome://extensions` or CLI:
   ```bash
   agent-pilot extensions reload
   ```
   *(Always reload via `extensions reload` or Chrome UI's refresh button — never disable/enable as a reload workaround.)*
3. **Verify socket permissions**: `~/.agent-pilot/bridge.sock` (or hashed `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock`) must be owned by your user with mode `0600` and must **not** be a symlink (peer UID + symlink verification rejects unsafe sockets before dialing).
4. **Custom socket or WS fallback**:
   - Force WS fallback when debugging: `AGENT_PILOT_TRANSPORT=ws agent-pilot server --port 58765`.
   - Use an explicit socket path: `AGENT_PILOT_SOCKET=/tmp/my-ap.sock`.

---

### 1.2 `Connection refused on 127.0.0.1:58765` (Fallback Mode)

Only relevant if you are using WebSocket fallback (`AGENT_PILOT_TRANSPORT=ws` or a custom port):
1. Check whether Native IPC is actually healthy first (`agent-pilot native-host status`) — when Native IPC is active, **port `58765` is intentionally empty**.
2. If you want the optional fallback daemon:
   ```bash
   agent-pilot service install && agent-pilot service status
   ```
3. Run foreground logs: `AGENT_PILOT_TRANSPORT=ws agent-pilot server --port 58765`.

---

### 1.3 `Access denied: Tab X is owned by another agent session`

#### Cause:
Since `v2.0.0`, `tabOwners` strictly prevents cross-session tab hijacking — even if two sessions share the same `agentName` Tab Group (`🤖 QA-Ops`).

#### Solution:
- Pass a consistent `AGENT_PILOT_AGENT_ID` across separate CLI invocations operating on the same tab, or execute multi-step work in a single `agent-pilot batch -` / MCP `pilot_execute` call.
- Or open a fresh tab (`open --new-tab` / `newTab: true`) for a separate agent session.

---

### 1.4 `No controlled tabs found`

Open a managed tab first (Agent Pilot never hijacks personal tabs outside managed groups):
```bash
agent-pilot open "http://127.0.0.1:3000" --settle --format json
```

---

## 2. CLI, MCP & Chrome 137+ Issues

### 2.1 `command not found: agent-pilot`
- **Linux:** add `export PATH="$HOME/.agent-pilot/bin:$PATH"` to `~/.bashrc` (or `~/.zshrc`) and reload shell.
- **macOS:** add `export PATH="$HOME/.agent-pilot/bin:$PATH"` to `~/.zshrc` and reload shell.
- **Windows (PowerShell):** add `$env:USERPROFILE\.agent-pilot\bin` to User `Path` and reopen terminal.

### 2.2 `spawn agent-pilot ENOENT` in GUI AI Clients (Antigravity / Claude / Cursor)

GUI apps on macOS/Linux don't always inherit shell `PATH`. Use the absolute path in your MCP config (`~/.gemini/config/mcp_config.json`, `claude_desktop_config.json`, or `~/.cursor/mcp.json`):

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
*(Code Mode is the default; add `"--mode", "classic"` only for all 68 discrete `browser_*` tools. Do **not** set `AGENT_PILOT_PORT` unless you intentionally want TCP fallback.)*

### 2.3 Branded Google Chrome 137+ ignores `--load-extension`

Starting with Google Chrome 137, branded Chrome ignores `--load-extension` on the command line:
- **Interactive use:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `~/.agent-pilot/extensions` (`%USERPROFILE%\.agent-pilot\extensions` on Windows).
- **Automated CI / headless testing:** Use **Chrome for Testing** (e.g. Playwright's downloaded Chromium binary).

---

## 3. CDP & DevTools Issues

### 3.1 `CDP_UNAVAILABLE: Cannot attach to this target`

Chrome allows only one debugger per tab. Close DevTools (`F12`) on that tab, avoid `chrome://` / `chrome-extension://` pages, or use `--via auto` for interaction commands.

### 3.2 `HEAPPROFILER_UNAVAILABLE` during Heap Snapshot

Occurs when another debugger holds the tab or the target page restricts the V8 HeapProfiler domain (or is an unsupported internal URL).
- Close DevTools (`F12`) on the tab and retry.
- Or run heap analysis inside an **isolated DevTools context** (negative tab ID) with an explicit file path:
  ```bash
  agent-pilot devtools context-create
  agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/base.heapsnapshot","setBaseline":true}'
  ```

### 3.3 `Access denied: writing outside workspace, temp, or artifact directory`

When the Native Host is spawned by Chrome, its working directory may differ from your project folder. Write outputs to your OS temp dir (e.g. `/tmp/...`) or set `AGENT_PILOT_ARTIFACT_DIR` before copying to your repo.

### 3.4 Black frames on headless Linux / Wayland

Run with `xvfb-run -a` or launch Chrome with `--disable-gpu --ozone-platform=x11`.

---

## 4. Security Guards & Windows PowerShell

### 4.1 `403 Forbidden: Origin not allowed` on `/ws` or `/api`

Both `/ws` and `/api` enforce `IsWebSocketOriginAllowed` to prevent Cross-Site WebSocket Hijacking (CSWSH) — arbitrary browser origins including `http://localhost:*` are rejected. Requests carrying an `Origin` header must also use `Content-Type: application/json`. Native CLI/MCP/extension calls work automatically.

### 4.2 Windows PowerShell execution policy & JSON escaping

- Run installer with Bypass: `powershell -ExecutionPolicy Bypass -File .\install.ps1`
- Double backslashes (or use forward slashes) in JSON MCP configs: `"C:\\Users\\You\\.agent-pilot\\bin\\agent-pilot.exe"`.

---

## 5. Collecting Logs for Bug Reports

1. Inspect Native Host status: `agent-pilot native-host status --format json`.
2. Inspect extension worker logs: `chrome://extensions` → **Agent Pilot** → **Inspect views: service worker**.
3. File an issue at [GitHub Issues](https://github.com/ducconit/agent-pilot/issues/new) or check [Community Support](/COMMUNITY_SUPPORT).
