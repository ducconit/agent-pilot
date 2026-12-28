# Agent Pilot - Architecture, Server & Multi-Agent Concurrency Reference

This document details the internal architecture, network protocols, multi-agent concurrency guarantees, and security model of Agent Pilot.

---

## 1. System Topology

```mermaid
flowchart TB
    subgraph MultiAgentConcurrency ["Multi-Agent Concurrency (Concurrent Agents)"]
        AgentA["Antigravity IDE"]
        AgentB["OpenAI Codex"]
        AgentC["Antigravity CLI / agy"]
    end

    subgraph HostSystem ["Host Operating System"]
        subgraph BridgeServer ["Hybrid Native Messaging Host & Unix IPC (~/.agent-pilot/bridge.sock)"]
            MasterBridge["Go Native Host (Master + OS flock/LockFileEx)<br/>Zero TCP port, zero systemd (WS 58765 fallback)"]
            Sanitizer["13-Rule Secret & Key Sanitizer"]
            Router["IPC / REST / Native Framing Router"]
            FeedbackHub["Feedback Storage & Wait Hub"]
        end
    end

    subgraph BrowserEnvironment ["Web Browser (Chrome / Edge / Brave)"]
        ExtServiceWorker["Extension Background Service Worker<br/>(bridge-transport.js & tab-manager.js)"]
        CDPEngine["Chrome DevTools Protocol (CDP Engine)<br/>Console, Network, Performance, Screencast"]
        Tab1["Tab 1 [🤖 &lt;AgentName&gt; / Agent Pilot Group]<br/>Virtual Cursor & Lock Shield"]
        Tab2["Tab 2 [🤖 &lt;AgentName&gt; / Agent Pilot Group]<br/>Feedback Studio & Annotator"]
        UserTab["User Tab (Uncontrolled)<br/>Protected from focus theft"]
    end

    AgentA -->|MCP Stdio / HTTP /api| MasterBridge
    AgentB -->|MCP Stdio / HTTP /api| MasterBridge
    AgentC -->|Direct CLI Exec| MasterBridge

    MasterBridge <-->|Chrome Native Messaging - 4B LE + AP_NATIVE_CHUNK| ExtServiceWorker
    ExtServiceWorker -->|chrome.debugger CDP| CDPEngine
    ExtServiceWorker -->|chrome.tabs.sendMessage| Tab1
    ExtServiceWorker -->|chrome.tabs.sendMessage| Tab2
    ExtServiceWorker -.->|Isolated / No Focus Steal| UserTab
```

---

## 2. Multi-Agent Concurrency Principles

When developers run multiple AI agents simultaneously (e.g. Antigravity IDE alongside Codex and Antigravity CLI):

1. **Portless Native IPC & Master/Relay Failover (Zero Port Collision)**:
   - Primary transport is Chrome **Native Messaging** (`com.ducconit.agent_pilot`) backed by a user-private Unix IPC socket (`~/.agent-pilot/bridge.sock`, mode `0600`, auto-hashed to `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` when path >96B).
   - First Chrome profile acquires an OS lockfile (`flock` / `LockFileEx`) as **Master**; additional Chrome profiles wait as **Relay** (exponential backoff `100ms → 2s`) and auto-promote if Master exits.
   - `agent-pilot mcp` and CLI commands dial the Unix socket directly after peer UID & symlink verification. Only when IPC is unavailable/disabled (`AGENT_PILOT_TRANSPORT=ws`) or a custom port is passed (`AGENT_PILOT_PORT=58766`) do clients fall back to WebSocket/HTTP on TCP.
2. **Per-Agent Self-Named Tab Groups**:
   - Each agent can identify itself via CLI `--agent` / `--agent-name` (`AGENT_PILOT_AGENT_NAME`) or MCP `initialize` `clientInfo.name` (overridable via `agentName` / `agentColor` on `browser_open_tab` and `browser_run_actions`).
   - Tabs are placed in a deterministic color-coded Chrome Tab Group (`🤖 <AgentName>`), falling back to the default `🤖 Agent Pilot` group when unnamed.
3. **Tab Ownership & Isolation (`tabId` + `tabOwners`)**:
   - Each agent maintains its own target `tabId`. Logical ownership (`--agent-id` / `AGENT_PILOT_AGENT_ID`, auto-derived as `agent:<lower>` when `--agent` is set) is stored in `tabOwners` and persisted in `chrome.storage.session` across MV3 service worker restarts.
   - Anonymous callers are blocked from hijacking owned tabs, and `close --all` only closes tabs owned by the requesting agent.
4. **Per-Tab FIFO Mutex & Per-Lane DevTools Concurrency**:
   - Extension operations on the same tab serialize through a real per-tab FIFO mutex (`runWithTabLock`), preventing interleaved state mutations without blocking other tabs.
   - The embedded DevTools runtime runs per-lane concurrency with out-of-band `ping`/`cancel`, so one agent's command timeout cancels only its own lane instead of killing the shared Node worker for other agents.
5. **Focus Protection**:
   - Tab creation (`browser_open_tab` or `agent-pilot open`) defaults to `active: false`. The browser tab opens in the background without stealing OS focus or interrupting human typing.

---

## 3. HTTP REST API Specification (Unix IPC Socket & WS Fallback)

The Go Native Host (over `~/.agent-pilot/bridge.sock`) and optional WS fallback daemon (`127.0.0.1:58765`) serve identical HTTP endpoints:

| Method | Endpoint | Description | Request Payload | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | Host/bridge health & connected clients | None | `{"status":"ok","name":"Agent Pilot Go Bridge Server","transport":"native-ipc","socketPath":"...","port":0,"extensionConnected":true,"clientCount":1,"activeInstanceId":"...","instances":[...],"version":"2.0.0","clients":[...]}` |
| `POST` | `/api` | Forward any browser RPC command | `{"method":"page.click","params":{...}}` (or `{"action":"...","payload":{...}}`) | `{"success":true,"result":{...}}` |
| `POST` | `/api/feedback/save` | Channel B: Save feedback to inbox | Feedback payload (JSON) | `{"success":true,"sessionId":"..."}` |
| `POST` | `/api/feedback/push` | Channel A: Push live feedback to waiter | Feedback payload (JSON) | `{"success":true,"delivered":true}` |
| `GET` | `/api/feedback/pending` | Channel B: Read pending sessions | `?limit=10&clear=false` | `{"success":true,"sessions":[...]}` |
| `POST` | `/api/feedback/wait` | Channel A: Long-poll for human input | `{"timeout":120}` (capped at `3600s`) | `{"success":true,"session":{...}}` |

HTTP payload limits: `MaxAPIBodyBytes = 32 MiB` (oversize requests return HTTP `413 Payload Too Large`) and `MaxForwardBody = 50 MiB` (matching the WebSocket read limit).

### CDP-dependent methods (debugger attach required)

Any `method` forwarded through `POST /api` runs with one of two engines. These methods require an attached debugger (`chrome.debugger`) and fail with a clear error when attach is impossible (DevTools already open, permission/policy blocked):

- `page.screenshot` (required for background tabs; active tab can fall back)
- `page.uploadFile`, `page.handleDialog`
- `emulation.set`, `emulation.resize`
- `network.listRequests`, `network.getResponseBody`
- `performance.trace`, `performance.metrics`
- `memory.heapSnapshot`, `memory.collectGarbage`
- `devtools.getData`
- `cdp.attach` / `cdp.detach` / `cdp.send` / `cdp.status`

Optional CDP (synthetic by default, opt-in via `via:"cdp"` | `"auto"`): `page.click`, `page.drag`.
CDP-first with automatic synthetic fallback: `page.hover`, `page.pressKey`.
Everything else (`page.snapshot`, `page.getElement`, `page.type`, `page.scroll`, `page.fillForm`, `page.waitFor`, `page.pickColor`, `tabs.*`, `page.evaluate`) does not require CDP.

Pre-flight check:

```bash
curl -s -X POST http://127.0.0.1:58765/api -H 'Content-Type: application/json' \
  -d '{"method":"cdp.status","params":{"tabId":123}}'
# {"success":true,"result":{"attached":true,"tabId":123}} or {"attached":false,"error":"...","hint":"..."}
```

---

## 4. Native Messaging & WebSocket Bridge Wire Protocol

Native Messaging (`stdin`/`stdout`, 4-byte little-endian length prefix + UTF-8 JSON; `AP_NATIVE_CHUNK` 768 KiB host→ext / 48 MiB ext→host cap) and WebSocket fallback (`ws://127.0.0.1:58765/`) share the same JSON wire format:

### Message Shapes:
- **Command (Server → Extension)** — `id` is a **positive integer**:
  ```json
  {
    "id": 42,
    "method": "page.click",
    "params": { "selector": "#btn-submit" }
  }
  ```
- **Reply (Extension → Server)** — **NO `"type"` or `"success"` field**:
  ```json
  {
    "id": 42,
    "result": { "clicked": true }
  }
  ```
  or on failure:
  ```json
  {
    "id": 42,
    "error": "Element not found"
  }
  ```
- **Typed Wire Events**:
  `HANDSHAKE`, `HANDSHAKE_ACK`, `AP_NATIVE_CHUNK`, `WINDOW_FOCUS`, `DEVTOOLS_PROTOCOL_EVENT`, `DEVTOOLS_PROTOCOL_CLOSED`, `FEEDBACK_SAVE`, `FEEDBACK_SUBMISSION`, `FEEDBACK_PUSH_AGENT`.

---

## 5. Security & Redaction Layer

Agent Pilot implements a 13-rule copy-on-write Secret Redaction Layer in both Go (`cli/bridge/sanitize.go`) and JavaScript (`extensions/background/secret-sanitizer.js`). All console logs, network responses, and screenshots passing to AI Agents are sanitized:

1. **Private Keys**: RSA, DSA, EC, OpenSSH, PGP, SSH2 private keys.
2. **AI Provider API Keys**: OpenAI (`sk-proj-...`, `sk-admin-...`, `sk-svcacct-...`, `sk-...`), Anthropic (`sk-ant-...`), Google Gemini (`AIzaSy...`).
3. **Developer Platforms**: GitHub (`ghp_...`, `github_pat_...`), Slack (`xoxb-...`), AWS Access Keys (`AKIA...`), Stripe (`sk_live_...`).
4. **Auth Tokens**: JWTs (`eyJ...`), Bearer Tokens, URL Basic Auth credentials.
5. **URL Query Params**: `token`, `key`, `secret`, `password`, `apiKey` redacted to `******************** [MASKED_SECRET: URL Parameter]` (preserving parameter name).
6. **JSON Key Redaction**: Recursively redacts keys matching sensitive names (`auth`, `password`, `secret`, `access_token`, etc.) with copy-on-write traversal.
7. **Bridge Boundary Hardening**:
   - **Loopback-Only Main-World Bridge**: `window.__AGENT_PILOT__` and `__AGENT_PILOT_REQ__` are exposed only on loopback origins (`localhost`, `127.0.0.1`, `::1`, `[::1]`) so external sites cannot invoke privileged helpers.
   - **WebSocket Origin Policy (`IsWebSocketOriginAllowed`)**: Strictly accepts `chrome-extension://` origins (with optional `AGENT_PILOT_EXTENSION_ID` pinning) or empty non-browser `Origin` headers; blocks `http://localhost:*` / `http://127.0.0.1:*` web pages to prevent Cross-Site WebSocket Hijacking (CSWSH).
   - **Constant-Time API Key Verification**: Pre-hashes tokens with SHA-256 before `subtle.ConstantTimeCompare` when `AGENT_PILOT_API_KEY` is configured.
   - **Filesystem Path Containment (`ValidateUploadFilePath`, `ValidateEvalOutputPath`)**: Restricts `page.uploadFile` and `page.evaluate` (`filePath` / `-o`) to the current workspace or OS temp directory (`/tmp`), rejecting symlinks escaping those roots, dot-directories (`.git`, `.ssh`, `.env`, etc.), and executable extensions.
   - **Evaluation Timeout Cap**: Bounds `page.evaluate` timeouts to `120000ms` (`MaxEvaluateTimeoutMs`) across both the Go bridge and extension background service worker while honoring explicit shorter timeouts.

---

## 6. Continuous Session & Visual Indicator Engine

### Session Lifecycle:
- **Session Active**:
  - Native Chrome Tab Group `[🤖 <AgentName>]` (or default `[🤖 Agent Pilot]`) assigned.
  - Extension toolbar badge shows `AI` in emerald (`#10b981`).
  - Glowing animated neon border appears around the screen.
  - Top-right Action Pill shows session name and status.
  - Virtual mouse cursor remains permanently visible and moves with cubic easing.
- **Session End**:
  - Lock shield and virtual cursor smoothly fade out.
  - Emergency takeover via `Escape` key or `🔓 Chiếm quyền` button immediately terminates the session and returns control to the user.
