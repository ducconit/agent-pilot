# 🏛️ Agent Pilot System Architecture
**Version**: v1.7.0<br/>
**Mission**: Provide a comprehensive, ultra-low latency, focus-preserving browser control interface for AI Coding Agents (Antigravity-First), featuring dual-engine DOM/CDP execution and rich visual feedback.<br/>
**Maintainer**: DNT ([github.com/ducconit](https://github.com/ducconit))

---

## 1. 🌐 End-to-End Multi-Tier Architecture

Agent Pilot establishes a secure, bidirectional, closed-loop bridge between AI Coding Agents (Google Antigravity, Claude Code, Cursor, OpenCode) and the Chromium browser:

```mermaid
flowchart TB
    subgraph AgentLayer["🤖 1. AI AGENT TIER"]
        Agent["<b>AI Coding Agent</b><br/>(Google Antigravity / Claude Code / Cursor)"]
    end

    subgraph BridgeLayer["🌉 2. BRIDGE & CLI TIER (GOLANG STANDALONE ENGINE)"]
        direction TB
        ServerEntry["<b>Agent Pilot Engine (cli/agent-pilot)</b><br/>Port 58765 (Local Loopback 127.0.0.1)"]
        CodeMode["<b>Pure-Go MCP Code Mode (sobek)</b><br/>pilot_search &amp; pilot_execute (default)"]
        DevToolsRT["<b>Embedded DevTools Runtime</b><br/>(devtools/ — isolated contexts, Lighthouse, MP4)"]
        DualMode{"<b>Dual Mode Engine</b><br/>Port Busy?"}
        Master["<b>Master Mode</b><br/>Binds WebSocket ws://127.0.0.1:58765"]
        Forwarder["<b>Forwarder Mode</b><br/>Forwards Stdio to HTTP POST /api"]
        VerifyClient["<b>verifyClient Security Guard</b><br/>WebSocket Origin: chrome-ext & internal loopback"]
        ServerRedactor["<b>Secret Redaction Filter</b><br/>Masks 13 Dedicated Regex Patterns with *"]
        InboxFS["<b>Local Inbox Storage</b><br/>~/.agent-pilot/inbox/feedback/"]
    end

    subgraph ExtensionLayer["🧩 3. CHROME EXTENSION TIER (MANIFEST V3)"]
        direction TB
        SW["<b>Background Service Worker (background.js)</b>"]
        WSClient["<b>Bridge Client</b><br/>(bridge-client.js)"]
        TabMgr["<b>Tab &amp; Lock Manager</b><br/>(tab-manager.js)<br/>• Per-agent Tab Groups '🤖 &lt;AgentName&gt;'<br/>• runWithTabLock"]
        CDPMgr["<b>CDP Manager</b><br/>(cdp-manager.js)<br/>• chrome.debugger (v1.3)<br/>• Console, Network, Perf"]
        BatchExec["<b>Batch Executor</b><br/>(batch-executor.js)<br/>• Single Tool Call<br/>• omitDataUrls RAM Guard"]
        ShotSvc["<b>Screenshot &amp; Overlay Service</b><br/>(screenshot-service.js)<br/>• Borderless capture (setCaptureOverlay)<br/>• OffscreenCanvas annotations &amp; opt-in cursor"]
        ClientRedactor["<b>Secret Sanitizer Layer</b><br/>(secret-sanitizer.js)<br/>• WeakSet Anti-Recursion"]
        SidePanel["<b>Side Panel UI</b><br/>(sidepanel.html/js)<br/>• Agent Monitor & Inspector<br/>• Screenshot Studio & Loupe"]
    end

    subgraph PageLayer["🖥️ 4. WEB PAGE & DOM TIER"]
        direction TB
        MainWorld["<b>Main World Bridge</b><br/>(main-world-bridge.js)<br/>Exposes window.__AGENT_PILOT__"]
        ContentScripts["<b>Isolated World Content Scripts</b>"]
        CursorSim["<b>Virtual Mouse Cursor</b><br/>(cursor-simulator.js)<br/>Cubic Ease-Out &amp; Ripple"]
        CursorWait["<b>Event-Driven Auto-Settle</b><br/>(cursor-wait.js)<br/>MutationObserver quiet window &amp; fast waitFor"]
        LockShield["<b>Human Lock Shield</b><br/>(lock-shield.js)<br/>Prevents Human Interference"]
        DOMInspector["<b>DOM Inspector &amp; Sticky-Ref Diff</b><br/>(dom-inspector.js, eyedropper.js)<br/>WeakMap @refs &amp; per-scope LRU baselines"]
        FeedbackHUD["<b>Feedback Studio HUD & Pinned Layer</b><br/>(feedback-studio/*)<br/>Pins, Rect Boxes, Source Detection"]
        TargetDOM["<b>Target Web Page DOM</b><br/>(React / Vue / Astro / HTML)"]
    end

    %% Communication Links
    Agent -->|Stdio MCP JSON-RPC| ServerEntry
    Agent -.->|Direct HTTP POST /api| ServerEntry
    ServerEntry --> CodeMode
    ServerEntry --> DevToolsRT
    ServerEntry --> DualMode
    DualMode -->|No: First Process| Master
    DualMode -->|Yes: Port In Use| Forwarder
    Master --> VerifyClient
    VerifyClient -->|WebSocket Handshake| WSClient
    Forwarder -.->|HTTP POST /api| Master

    WSClient <--> SW
    SW --> TabMgr
    SW --> CDPMgr
    SW --> BatchExec
    SW --> ShotSvc
    SW --> ClientRedactor
    SW <--> SidePanel

    CDPMgr -->|chrome.debugger CDP Commands| TargetDOM
    ShotSvc -->|Page.captureScreenshot / OffscreenCanvas| TargetDOM
    TabMgr -->|Dynamic Script Injection| ContentScripts
    TabMgr -->|chrome.tabs.sendMessage| ContentScripts

    ContentScripts --> CursorSim
    ContentScripts --> CursorWait
    ContentScripts --> LockShield
    ContentScripts --> DOMInspector
    ContentScripts --> FeedbackHUD

    CursorSim -->|Synthetic DOM Events| TargetDOM
    LockShield -->|Intercepts Pointer Events| TargetDOM
    DOMInspector -->|Extracts Selector/XPath/CSS| TargetDOM
    FeedbackHUD -->|Pins & Pinned Layer| TargetDOM

    MainWorld <-->|CustomEvent __AGENT_PILOT_REQ/RES__| ContentScripts
    FeedbackHUD -->|Channel B: Save Session| Master
    Master --> InboxFS
    Master --> ServerRedactor
```

---

## 2. ⏱️ Sequence Diagram: Agent Execution Lifecycle

The diagram below details the end-to-end execution flow when an AI Agent sends an interaction command (e.g. `browser_click` or `browser_run_actions`):

```mermaid
sequenceDiagram
    autonumber
    actor Agent as 🤖 AI Agent (Antigravity)
    participant Server as 🌉 Bridge Server (58765)
    participant Ext as 🧩 Extension Background
    participant Tab as 📑 Tab & Lock Manager
    participant Content as 📄 Content Script
    participant CDP as ⚡ Chrome DevTools (CDP)
    participant DOM as 🌐 Web Page DOM

    Note over Agent,Server: 1. INITIALIZE & DISPATCH COMMAND
    Agent->>Server: MCP call: browser_click({ selector: "#submit-btn", tabId: 101 })
    Server->>Server: Validate active client (activeClientId)
    Server->>Ext: WebSocket JSON-RPC: { id: 42, method: "page.click", params: { ... } }

    Note over Ext,Tab: 2. SESSION MUTEX (TAB LOCK)
    Ext->>Tab: runWithTabLock(101, "click")
    Tab->>Content: chrome.tabs.sendMessage("SET_BUSY", { busy: true, action: "AI Click" })
    Content->>DOM: Render neon border & action pill (Subtle indicator, pointer-events: none)

    Note over Ext,Content: 3. VIRTUAL CURSOR & DOM INTERACTION
    Ext->>Content: chrome.tabs.sendMessage("simulate_click", { selector: "#submit-btn" })
    Content->>DOM: querySelector("#submit-btn") & getBoundingClientRect()
    Content->>DOM: Move virtual neon cursor smoothly (Cubic Ease-Out)
    Content->>DOM: Emit click-ripple animation & (X, Y) coordinate badge
    Content->>DOM: Dispatch DOM event cascade: pointerdown -> mousedown -> pointerup -> mouseup -> click
    DOM-->>Content: Click event successfully handled
    Content-->>Ext: { success: true, clicked: true, point: { x: 350, y: 220 } }

    Note over Ext,Tab: 4. RELEASE LOCK & SANITIZE SENSITIVE DATA
    Tab->>Content: chrome.tabs.sendMessage("SET_BUSY", { busy: false })
    Content->>DOM: Hide neon border & action indicator pill
    Ext->>Ext: sanitizeData(result) -> Scan 13 dedicated regex patterns
    Ext-->>Server: WebSocket Response: { id: 42, result: { ... }, secretFilterEnabled: true }
    Server->>Server: sanitizeServerData(result) (Second security defense layer)
    Server-->>Agent: MCP Tool Response: { success: true, clicked: true }
```

---

## 2b. ⚡ Low-Latency Loop (v1.7.0): Code Mode + Auto-Settle + Sticky-Ref Snapshot Diff

When an AI agent runs exploratory or dynamic SPA workflows with `pilot_execute`, **v1.7.0** collapses action, waiting, and delta observation into a single round-trip while keeping `@ref` handles stable and baselines isolated per agent scope:

```mermaid
sequenceDiagram
    autonumber
    actor Agent as "🤖 AI Agent (pilot_execute)"
    participant Sandbox as "Go Sobek Sandbox (cli/mcp)"
    participant Bridge as "🌉 Bridge Server (58765)"
    participant Bg as "🧩 Extension Background"
    participant Wait as "⏱️ cursor-wait.js"
    participant Snap as "🔍 dom-inspector.js"

    Agent->>Sandbox: "pilot_execute({ agentName, agentColor, code })"
    Sandbox->>Bridge: "page.click({ selector: '@4', settle: true, quietMs: 80, snapshotDiff: true })"
    Bridge->>Bg: "Dispatch inside scoped Tab Group '🤖 <agentName>'"
    Bg->>Wait: "action: wait_for_settle (MutationObserver quiet window)"
    Note over Wait: "Ignores #agent-pilot-* overlays;<br/>caps gracefully at settleTimeoutMs"
    Wait-->>Bg: "{ state: 'settled', settled: true, waitedMs }"
    Bg->>Snap: "action: get_snapshot (diff: true, inherits maxElements, agentId scope)"
    Note over Snap: "WeakMap keeps sticky @refs;<br/>falls back to compact full on modal backdrop / URL change"
    Snap-->>Bg: "Compact delta (+added / -removed / ~changed or 'No changes')"
    Bg-->>Bridge: "Sanitized click + settleResult + delta snapshot"
    Bridge-->>Sandbox: "Plain sync value inside JS script"
    Sandbox-->>Agent: "Filtered JSON summary (up to 71.9% fewer bytes)"
```

---

## 3. 🎨 3-Channel Visual Feedback Architecture

The system provides 3 bidirectional communication channels between human developers/QA testers and AI agents:

```mermaid
sequenceDiagram
    autonumber
    actor User as 👤 Human Tester / Dev
    participant HUD as ✏️ Feedback Studio (In-Page HUD)
    participant Ext as 🧩 Extension Background
    participant Server as 🌉 Bridge Server (58765)
    participant Inbox as 💾 Local Inbox (~/.agent-pilot)
    actor Agent as 🤖 AI Agent (Antigravity)

    alt CHANNEL A: Reactive Long-Polling (Live Agent Push)
        Agent->>Server: browser_wait_for_feedback({ timeout: 120 })
        Server-->>Server: Hold pending waiter (pendingFeedbackWaiters)
        User->>HUD: Select element / Pin region & Click "🚀 Send to Agent"
        HUD->>Ext: chrome.runtime.sendMessage({ action: "push_feedback_live", payload })
        Ext->>Server: POST /api/feedback/push (resolve pending waiter)
        Server->>Inbox: Save session.json + item_*.png
        Server-->>Agent: Immediate return (Component source, line, selector, note, images)
        Agent->>Agent: Automatically patch code at specified file & line
    else CHANNEL B: Persistent Shared Inbox
        User->>HUD: Select multiple regions / components & Click "💾 Save to Inbox"
        HUD->>Server: POST /api/feedback/save (session payload)
        Server->>Inbox: Write session.json, clean prompt.md (no base64), PNG files
        Note over Agent,Inbox: Agent checks feedback when idle or prompted
        Agent->>Server: browser_get_pending_feedback({ limit: 5 })
        Server->>Inbox: Read latest timestamped session directories
        Server-->>Agent: Return session list with Markdown prompt & image file paths
    else CHANNEL C: 1-Click Clipboard Prompt
        User->>HUD: Select region & Click "📋 Copy Prompt"
        HUD->>User: Write standardized Markdown format to System Clipboard
        User->>Agent: Paste (Ctrl+V) into any AI chat window
    end
```

---

## 4. 🛡️ Security Mechanisms & Defense-in-Depth

1. **WebSocket Origin Guard (`IsWebSocketOriginAllowed`)**:
   - Governed by `IsWebSocketOriginAllowed` in `cli/bridge/connections.go`.
   - Control WebSocket upgrades strictly block all web origins from browsers including `localhost` and `127.0.0.1` to prevent Cross-Site WebSocket Hijacking (CSWSH).
   - Only permits Chrome Extension origins (`chrome-extension://<id>`) or internal loopback dialers without an Origin header (`Origin: ""`).
   - Extension IDs can be optionally pinned via the `AGENT_PILOT_EXTENSION_ID` environment variable.
2. **Dual-Layer Secret Redaction**:
   - Automatically detects and masks with asterisks `*` using **13 dedicated regex patterns** (including Private Keys RSA/EC/SSH/PGP, OpenAI, Anthropic, Google, GitHub, AWS, Stripe, Slack, JWT, Bearer tokens, URL Basic Auth credentials `https://user:password@host` at pattern #11, URL query parameters, and sensitive key-values) along with a dictionary of 23 sensitive property keys (`sensitivePropRegex`).
   - Defends against infinite recursion using a `WeakSet` (`[Circular]`) and recursion depth limits (`maxSanitizeDepth = 64`).
   - Redacts at the Service Worker level before network transmission and redundantly at the Go server level (`SanitizeData`) before returning payloads to LLMs.
3. **Strict Isolation Between Main World & Content Script**:
   - `main-world-bridge.js` runs in the webpage context (`world: "MAIN"`), exposing `window.__AGENT_PILOT__` without any `chrome.*` privilege.
   - Communicates with the extension strictly via custom DOM events (`__AGENT_PILOT_REQ__` and `__AGENT_PILOT_RES__`).
4. **Tab-Level Mutex Lock**:
   - `runWithTabLock` serializes concurrent operations, preventing race conditions between parallel agent commands and user input on the same tab.
5. **Bridge Trust & Authentication Model**:
   - The Bridge binds strictly to `127.0.0.1:58765`. By default, authentication is optional for developer convenience in local development.
   - For enhanced security, authentication is fully supported via the `AGENT_PILOT_API_KEY` environment variable (verified via `X-Agent-Pilot-Key` or `Authorization: Bearer <token>` for HTTP endpoints, and via the initial `HANDSHAKE` frame for WebSocket connections), along with optional extension ID pinning via `AGENT_PILOT_EXTENSION_ID` (see `cli/bridge/auth.go`).
6. **Pure-Go MCP Code Mode Sandbox (`cli/mcp/codemode_exec.go`)**:
   - Executes agent-written JavaScript inside a fresh `github.com/grafana/sobek` runtime per `pilot_execute` call (zero Node.js, zero CGo, zero state shared across runs).
   - Exposes only the `pilot` SDK (auto-derived from `mcpTools`) and a bounded `console` object — no `fs`, `net`, `fetch`, `process`, or `require`.
   - Enforces `SetMaxCallStackSize(128)`, hard `vm.Interrupt` timeout (`timeoutMs`, `100ms–300s`, default `60s`), interruptible `pilot.sleep(ms)`, call-quota cap (`maxCalls`, `1–500`, default `150`), script/log/output byte caps (`256 KiB` / `64 KiB` / `512 KiB`), `unclosedTabIds` + `failedCall` error reporting, and `bridge.SanitizeData` redaction on the final response envelope.
