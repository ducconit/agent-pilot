# 📚 Agent Pilot API & Message Reference

Complete specification for **Native Messaging IPC framing**, **Unix socket HTTP transport**, **Environment Variables**, **CLI subcommands**, **Bridge RPC**, **Content Script messages**, **Broadcast events**, **`window.__AGENT_PILOT__`**, and the **68-tool MCP registry**.

---

## 1. Native Messaging IPC Wire Framing & Unix Socket HTTP

- **Native Messaging (`stdin`/`stdout`, `com.ducconit.agent_pilot`):** Each frame is prefixed with a **4-byte little-endian unsigned length** followed by UTF-8 JSON.
- **Large Message Chunking (`AP_NATIVE_CHUNK`):** Host→Extension frames stay strictly below Chrome's `1 MiB` limit (`NativeMaxHostFrameBytes = 768 KiB`) using incremental 3-byte-aligned base64 chunks. Extension→Host reassembly caps at **`NATIVE_CHUNK_MAX_BYTES = 48 MiB`**, `total <= 256`, `maxInFlight = 8`.
- **Unix IPC Socket HTTP Transport:** Clients dial `~/.agent-pilot/bridge.sock` (`0600`) — or hashed `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` when path length >96 bytes — after peer UID and symlink verification, sending standard HTTP `POST /api`, `POST /api/feedback/push`, and `GET /health`.
- **Command / Reply Envelope:**
  - Command: `{ "id": 42, "method": "page.click", "params": { ... } }` (`id` is a positive integer)
  - Success reply: `{ "id": 42, "result": { ... } }` (NO `"type"` or `"success"` envelope field)
  - Error reply: `{ "id": 42, "error": "message" }`

---

## 2. Environment Variables & Key CLI Subcommands

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `AGENT_PILOT_SOCKET` | `~/.agent-pilot/bridge.sock` | Explicit Unix socket path (`off`/`ws`/`disabled` disables IPC) |
| `AGENT_PILOT_TRANSPORT` | auto (IPC first) | Set `ws` / `tcp` to force WebSocket fallback |
| `AGENT_PILOT_HOME` | `~/.agent-pilot` | Root directory for socket, inbox, and metadata |
| `AGENT_PILOT_PORT` | `58765` | WebSocket/HTTP fallback port (non-default ports stay isolated on TCP) |
| `AGENT_PILOT_AGENT_ID` | auto | Logical session ID for tab ownership isolation |
| `AGENT_PILOT_AGENT_NAME` | `Agent Pilot` | Display name for Chrome Tab Group (`🤖 <AgentName>`) |
| `AGENT_PILOT_MCP_MODE` | `code` | `code` (2 sandboxed tools) or `classic` (68 `browser_*` tools) |
| `AGENT_PILOT_ARTIFACT_DIR` | `<os.tmpdir()>/agent-pilot/artifacts` | Override default DevTools artifact directory |
| `AGENT_PILOT_API_KEY` | empty (optional) | Enable API key auth (`X-Agent-Pilot-Key` / `Bearer` / Relay `HANDSHAKE`) |
| `AGENT_PILOT_EXTENSION_ID` | empty | Optional Chrome extension ID pinning for WS Origin check |

Key management subcommands: `agent-pilot native-host <install|status|uninstall>`, `agent-pilot mcp [--mode code|classic]`, `agent-pilot check`, `agent-pilot extensions <list|reload|toggle>`, `agent-pilot service <install|start|stop|restart|status|uninstall>`, `agent-pilot skill install [--agy] [--force]`.

---

## 3. Bridge RPC Methods (IPC / HTTP `/api`)

| Method | Key Parameters | Description |
| :--- | :--- | :--- |
| `instances.list` | None | List connected Chrome instances and active selection |
| `instances.select` | `instanceId: string` | Route subsequent commands to a specific Chrome instance |
| `extensions.reload` | `extensionId?: string` | Reload unpacked extension cleanly without disable/enable |
| `tabs.listAll` | None | List all tabs across Chrome windows |
| `tabs.create` | `url?, active?, newTab?, reuse?, agentName?, agentColor?, settle?, quietMs?` | Open/reuse managed tab inside `🤖 <AgentName>` (pre-attaches CDP on `about:blank`) |
| `tabs.update` | `tabId?, url?, action?, ignoreCache?, settle?` | Navigate, back, forward, reload |
| `tabs.remove` | `tabId: number` | Ungroup and close tab |
| `page.click` | `selector?, x?, y?, via?, button?, doubleClick?, settle?, quietMs?, snapshotDiff?, tabId?` | Synthetic or trusted CDP click |
| `page.drag` | `from/to` or `fromX/fromY/toX/toY`, `steps?, holdMs?, button?, via?, tabId?` | Auto-selects CDP for coordinates; dynamic timeout `25s..120s`; `try/finally mouseReleased` |
| `page.type` | `selector?, text, clear?, pressEnter?, settle?, snapshotDiff?, tabId?` | Type text into element |
| `page.scroll` | `deltaX?, deltaY?, tabId?` | Smooth scroll |
| `page.hover` | `selector?, x?, y?, via?, tabId?` | Hover element/coords |
| `page.pressKey` | `key, keys?, selector?, repeat?, delayMs?, tabId?` | Normalized key/chord dispatch (`Ctrl→Control`, `Cmd→Meta`, `Esc→Escape`, standalone modifiers) |
| `page.fillForm` | `fields, submitSelector?, settle?, snapshotDiff?, tabId?` | Multi-field form fill + submit |
| `page.uploadFile` | `files, selector?, via?, tabId?` | Path-confined file upload |
| `page.waitFor` | `selector?, text?, state?, settle?, quietMs?, settleTimeoutMs?, networkIdle?, idleMs?, timeoutMs?, tabId?` | `MutationObserver`-accelerated wait & DOM settle |
| `page.snapshot` | `maxElements?, format?, diff?, snapshotDiff?, resetBaseline?, diffThreshold?, includeScreenshot?, tabId?` | Sticky-ref DOM/AX snapshot & per-scope delta diff |
| `page.screenshot` | `mode?, format?, quality?, path?, overwrite?, annotateInteractive?, somColor?, highlightSelector?, arrows?, callouts?, badges?, redact?, step?, title?, description?, showCursor?, cursorTarget?, tabId?` | Borderless annotated screenshot (`showCursor: false` default) |
| `page.setCaptureOverlay` | `scope?, active, hideBorder?, hideCursor?, hideCursorCoords?, forceShowCursor?, tabId?` | Suppress lock border during capture/recording |
| `page.getElement` | `selector, includeStyles?, tabId?` | Bounds, XPath, selector, computed CSS |
| `page.evaluate` | `expression/script, args?, filePath?, tabId?` | `MAIN` world JS eval (CDP fallback) |
| `page.pickColor` | `x?, y?, tabId?` | 5-format pixel sampling |
| `page.handleDialog` | `accept, promptText?, tabId?` | JS alert/confirm/prompt |
| `page.setBusy` | `busy, action?, tabId?` | Toggle subtle lock indicator |
| `session.start` / `session.end` | `name?, closeTab?, tabId?` | Persistent session cursor & shield |
| `emulation.set` / `emulation.resize` | `device?, viewport?, networkConditions?, cpuThrottlingRate?, tabId?` | Emulation & viewport override |
| `batch.run` | `actions[], stopOnError?, tabId?` | Single-roundtrip pipeline (floor `300s` timeout) |
| `cdp.status` / `cdp.send` | `cdpMethod?, cdpParams?, tabId?` | Debugger status or raw CDP command |

---

## 4. Content Script Messages & Broadcast Events

**Content script actions (`chrome.tabs.sendMessage`):** `virtual_mouse_move`, `virtual_mouse_click`, `virtual_type`, `virtual_scroll`, `toggle_inspector`, `get_element_info` (falls back to locked element only when `!req.selector`), `start_region_crop`, `pick_color`, `set_agent_busy`, `get_snapshot` (`diff`, `snapshotDiff`, `resetBaseline`, `diffThreshold`, `agentId`), `wait_for_settle`, `set_capture_overlay`.

**Broadcast events:**
- `AGENT_BRIDGE_STATUS_CHANGED` (transport state: Native IPC / WS fallback, connected status)
- `DEBUGGER_STATUS_CHANGED`
- `DEVTOOLS_CONSOLE_EVENT`
- `DEVTOOLS_NETWORK_EVENT`
- `ELEMENT_SELECTED`
- `COLOR_PICKED`
- `REGION_CROP_REQUESTED`
- `FEEDBACK_ITEMS_UPDATED`

**Native Host / Bridge wire events:** `HANDSHAKE`, `HANDSHAKE_ACK`, `AP_NATIVE_CHUNK`, `WINDOW_FOCUS`, `DEVTOOLS_PROTOCOL_EVENT`, `DEVTOOLS_PROTOCOL_CLOSED`, `FEEDBACK_SAVE`, `FEEDBACK_SUBMISSION`, `FEEDBACK_PUSH_AGENT`.

---

## 5. In-Page API `window.__AGENT_PILOT__` (Loopback Static Scope)

Static `content_scripts` in `extensions/manifest.json` target **loopback only (`localhost` / `127.0.0.1`)**; managed tabs receive dynamic runtime injection on remote origins. Communication uses `CustomEvent` channels `__AGENT_PILOT_REQ__` and `__AGENT_PILOT_RESP__`.

Key methods (reject with `Error` on failure; timeouts resolve `null`): `moveMouse`, `click`, `animateClick`, `type`, `scroll`, `hover`, `drag`, `pressKey`, `waitFor`, `waitForSettle`, `snapshot`, `fillForm`, `toggleInspector`, `getElement`, `startRegionCrop`, `pickColor`, `isBusy`, `isAgentTab`, `setBusy`, `startFeedbackStudio`, `stopFeedbackStudio`, `getFeedbackItems`, `addFeedbackItem`, `clearFeedbackItems`, `copyFeedbackPrompt`.

---

## 6. MCP Tool Registry (Code Mode Default vs Classic 68 Tools)

- **Code Mode (`agent-pilot mcp`, default):** 2 tools — `pilot_search`, `pilot_execute` (auto-derived from `cli/mcp/tools.go`, zero drift, `-96.9%` schema).
- **Classic Mode (`agent-pilot mcp --mode classic`):** 68 `browser_*` tools across Navigation/Tabs (4), Instance/Session (5), Interaction (9), Observation/Inspection (6), Batch (1), Feedback (2), Emulation/Contexts (5), DevTools/Network (5), Performance/Audit (6), Memory/Heap (3), Screencast/Workers (3), Recorder (9), Extensions/WebAuthn (2), PWA/WebMCP/3P (8).

See [DEVTOOLS.md](DEVTOOLS.md) and `skills/agent-pilot/references/tool-routing.md` for full parameter schemas.
