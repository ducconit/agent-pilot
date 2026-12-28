# 🏛️ Agent Pilot System Architecture

**Version**: v2.0.0  
**Mission**: Portless, zero-daemon, focus-preserving browser control for AI Coding Agents with dual-engine DOM/CDP execution, multi-agent Tab Group isolation, and defense-in-depth security.  
**Maintainer**: DNT ([github.com/ducconit](https://github.com/ducconit))

---

## 1. 🌐 End-to-End Multi-Tier Architecture

```mermaid
flowchart TB
    subgraph AgentLayer["1. AI AGENT TIER"]
        Agent["AI Coding Agents & Subagents<br/>(Antigravity, Claude Code, Cursor, Codex)"]
    end

    subgraph BridgeLayer["2. GO ENGINE, NATIVE HOST & IPC TIER (cli/)"]
        direction TB
        CLI["Agent Pilot Binary (cli/agent-pilot)<br/>CLI, MCP Server & Native Host"]
        CodeMode["Pure-Go MCP Code Mode (cli/mcp/codemode_*.go)<br/>pilot_search & pilot_execute (default)"]
        DevToolsRT["Embedded DevTools Runtime (devtools/)<br/>Isolated Contexts, Lighthouse, Heap Diff, MP4"]
        NMH["Native Messaging Host (cli/nativehost/)<br/>4-byte LE prefix + AP_NATIVE_CHUNK (768 KiB)"]
        IPC["Unix IPC Socket Server (cli/bridge/ipc.go)<br/>~/.agent-pilot/bridge.sock (0600)<br/>(or hashed $XDG_RUNTIME_DIR/agent-pilot/ap-*.sock)"]
        DualMode{"Hybrid Transport<br/>IPC Socket Reachable?"}
        WSFallback["WebSocket / HTTP Fallback<br/>127.0.0.1:58765 (optional / custom port)"]
        OriginGuard["IsWebSocketOriginAllowed<br/>(/ws & /api CSWSH + JSON guard)"]
        ServerRedactor["Go Secret Redactor (SanitizeData)<br/>13 regex patterns + 23 keys"]
        InboxFS["Local Feedback Inbox<br/>~/.agent-pilot/inbox/feedback/"]
    end

    subgraph ExtensionLayer["3. CHROME MV3 EXTENSION TIER (extensions/)"]
        direction TB
        SW["Background Service Worker (background.js)<br/>CONTENT_SCRIPT_ALLOWED_ACTIONS allowlist"]
        Transport["Bridge Transport (bridge-transport.js)<br/>Native Port primary + WS fallback + 48 MiB chunk cap"]
        TabMgr["Tab & Lock Manager (tab-manager.js)<br/>Per-agent Groups '🤖 AgentName'<br/>tabOwners + runWithTabLock"]
        CDPMgr["CDP Manager (cdp-manager.js barrel)<br/>cdp-connection, cdp-input, cdp-page, cdp-events"]
        BatchExec["Batch & Flow Engine<br/>(batch-*.js, flow-recorder.js, flow-replay.js)"]
        ShotSvc["Screenshot & Overlay Service<br/>(screenshot-service.js, screenshot-spec-parser.js)<br/>Set-of-Marks & borderless capture"]
        ClientRedactor["JS Secret Sanitizer (secret-sanitizer.js)<br/>WeakSet anti-recursion"]
        SidePanel["Side Panel UI (sidepanel.html/js)<br/>Agent Monitor, Inspector, Screenshots, Feedback"]
    end

    subgraph PageLayer["4. WEB PAGE & DOM TIER"]
        direction TB
        MainWorld["Main World Bridge (main-world-bridge.js)<br/>window.__AGENT_PILOT__ (loopback static / dynamic)"]
        ContentScripts["Isolated World Content Scripts"]
        CursorSim["Virtual Cursor (cursor-simulator.js)"]
        CursorWait["Auto-Settle (cursor-wait.js)<br/>MutationObserver quiet window"]
        LockShield["Lock Shield (lock-shield.js)"]
        DOMInspector["DOM Inspector & Sticky-Ref Diff<br/>(dom-inspector.js, eyedropper.js)"]
        FeedbackHUD["Feedback Studio HUD (feedback-studio/*)"]
        TargetDOM["Target Web Page DOM"]
    end

    Agent -->|stdio MCP JSON-RPC / CLI| CLI
    CLI --> CodeMode
    CLI --> DevToolsRT
    CLI --> DualMode
    DualMode -->|Yes Default| IPC
    DualMode -->|No / Custom Port / ws| WSFallback
    IPC <--> NMH
    NMH <-->|Chrome Native Messaging| Transport
    WSFallback --> OriginGuard
    OriginGuard -->|chrome-extension:// or empty Origin| Transport

    Transport <--> SW
    SW --> TabMgr
    SW --> CDPMgr
    SW --> BatchExec
    SW --> ShotSvc
    SW --> ClientRedactor
    SW <--> SidePanel

    CDPMgr -->|chrome.debugger v1.3| TargetDOM
    ShotSvc -->|Page.captureScreenshot / OffscreenCanvas| TargetDOM
    TabMgr -->|Dynamic injection / sendMessage| ContentScripts
    ContentScripts --> CursorSim
    ContentScripts --> CursorWait
    ContentScripts --> LockShield
    ContentScripts --> DOMInspector
    ContentScripts --> FeedbackHUD
    MainWorld <-->|CustomEvent __AGENT_PILOT_REQ/RESP__| ContentScripts
    FeedbackHUD -->|Native IPC primary / HTTP fallback| SW
    IPC --> InboxFS
    IPC --> ServerRedactor
```

---

## 2. 🔌 Hybrid Native Messaging IPC + Master/Relay Failover + WS Fallback

```mermaid
flowchart TB
    subgraph Clients["MCP & CLI Clients"]
        C1["Antigravity MCP (stdio)"]
        C2["Claude / Cursor MCP (stdio)"]
        C3["agent-pilot CLI / batch"]
    end

    subgraph SocketLayer["User-Private Unix IPC Socket"]
        Lock["OS Lockfile<br/>(flock / LockFileEx)"]
        Sock["~/.agent-pilot/bridge.sock (0600)<br/>over 96B: $XDG_RUNTIME_DIR/agent-pilot/ap-*.sock<br/>Peer UID & symlink verified before dial"]
    end

    subgraph ChromeA["Chrome Profile A (Master)"]
        ExtA["Extension SW A"]
        HostA["Native Host A (MASTER)<br/>Owns bridge.sock & lockfile"]
    end

    subgraph ChromeB["Chrome Profile B (Relay)"]
        ExtB["Extension SW B"]
        HostB["Native Host B (RELAY)<br/>Exponential backoff 100ms → 2s<br/>Auto-promotes when Master exits"]
    end

    subgraph Fallback["WebSocket Fallback (Optional)"]
        WS["TCP 127.0.0.1:58765<br/>(AGENT_PILOT_TRANSPORT=ws or custom port)"]
    end

    C1 -->|Check symlink & UID to Dial| Sock
    C2 -->|Check symlink & UID to Dial| Sock
    C3 -->|Check symlink & UID to Dial| Sock

    ExtA <-->|stdin/stdout 4B LE + AP_NATIVE_CHUNK| HostA
    HostA -->|Acquires exclusive lock| Lock
    HostA -->|Serves HTTP /api & /health| Sock

    ExtB <-->|stdin/stdout 4B LE + AP_NATIVE_CHUNK| HostB
    HostB -.->|Retries lock / Relays HANDSHAKE| Lock
    HostB -.->|Forwards via Unix socket| Sock

    C3 -.->|If IPC unavailable / custom port| WS
    ExtA -.->|Fallback only if native port fails| WS
```

**Failover guarantees:**
- `cli/bridge/ipc_lock_unix.go` (`flock`) and `ipc_lock_windows.go` (`LockFileEx`) prevent split-brain Masters.
- Socket cleanup uses `os.SameFile` before unlinking so an exiting Master never deletes a newly promoted Master's socket.
- `validateUnixSocketPeer` rejects symlinks, non-socket files, and mismatched UIDs **before** dialing.
- Paths longer than 96 bytes automatically hash into `$XDG_RUNTIME_DIR/agent-pilot/ap-<hash>.sock` (or user-private `/tmp/ap-<uid>/`).

---

## 3. 🤝 Multi-Agent Concurrent Tab Group Dispatch & Isolation

```mermaid
flowchart TB
    subgraph Agents["Parallel AI Sessions"]
        A["Agent Alpha<br/>(agentName: 'Snake-Alpha')"]
        B["Agent Beta<br/>(agentName: 'Snake-Beta')"]
        C["Agent Gamma<br/>(agentName: 'Snake-Gamma')"]
    end

    Bridge["Shared Bridge (~/.agent-pilot/bridge.sock)<br/>Sanitizes & tags agentId + agentName"]

    subgraph ExtSW["Chrome Extension Service Worker"]
        Owners["tabOwners Registry<br/>(chrome.storage.session)<br/>Strict non-hijacking ownership"]
        Queue["runInWindowGroupQueue<br/>Serialized Tab Group mutations"]
        LockA["runWithTabLock(tabId A)"]
        LockB["runWithTabLock(tabId B)"]
        LockC["runWithTabLock(tabId C)"]
    end

    subgraph Browser["Single Shared Chrome Window"]
        GA["Tab Group: 🤖 Snake-Alpha<br/>(tabId A)"]
        GB["Tab Group: 🤖 Snake-Beta<br/>(tabId B)"]
        GC["Tab Group: 🤖 Snake-Gamma<br/>(tabId C)"]
    end

    A --> Bridge
    B --> Bridge
    C --> Bridge
    Bridge --> Owners
    Owners --> Queue
    Queue --> LockA
    Queue --> LockB
    Queue --> LockC
    LockA -->|Parallel| GA
    LockB -->|Parallel| GB
    LockC -->|Parallel| GC
```

**Isolation invariants:**
- `canAdoptSameGroupTab` allows adoption **only** when `!existingOwner || existingOwner === callerAgentId`, preventing cross-session tab hijacking even when two sessions share the same group name.
- `runWithTabLock` serializes commands targeting the **same** tab while **distinct** tabs execute in parallel with zero focus theft (`active: false`).
- `_deletedTabsDuringHydration` + `_ownershipPersistDirty` prevent stale session storage writes from resurrecting closed tabs.

---

## 4. ⏱️ Fast Low-Latency Execution Loop (v1.7.0)

```mermaid
sequenceDiagram
    autonumber
    actor Agent as AI Agent (pilot_execute)
    participant Sandbox as Go Sobek Sandbox (cli/mcp)
    participant IPC as Unix IPC / Native Host
    participant Bg as Extension SW (bridge-commands.js)
    participant Wait as cursor-wait.js
    participant Snap as dom-inspector.js

    Agent->>Sandbox: pilot_execute({ agentName, code })
    Sandbox->>IPC: page.click({ selector: '@4', settle: true, snapshotDiff: true })
    IPC->>Bg: 4B LE Native Messaging frame
    Bg->>Wait: wait_for_settle (MutationObserver quietMs)
    Wait-->>Bg: { settled: true, waitedMs }
    Bg->>Snap: get_snapshot (diff: true, sticky WeakMap @refs)
    Snap-->>Bg: Delta (+added / -removed / ~changed)
    Bg-->>IPC: Sanitized click + settleResult + delta
    IPC-->>Sandbox: Sync JS return value
    Sandbox-->>Agent: Filtered compact JSON (up to -71.9% bytes)
```

---

## 5. 🎨 3-Channel Visual Feedback Architecture

```mermaid
sequenceDiagram
    autonumber
    actor User as Human Tester / Dev
    participant HUD as Feedback Studio HUD
    participant Ext as Extension SW (feedback-client.js)
    participant Host as Bridge / Native Host
    participant Inbox as Local Inbox (~/.agent-pilot)
    actor Agent as AI Agent

    alt Channel A: Live Agent Push (Native IPC Primary)
        Agent->>Host: browser_wait_for_feedback({ timeout: 120 })
        User->>HUD: Pin region & click 'Send to Agent'
        HUD->>Ext: push_feedback_live (tabId injected by SW)
        Ext->>Host: Native Messaging frame (15s timeout, HTTP fallback only if WS)
        Host->>Inbox: Persist session.json + item_*.png
        Host-->>Agent: Immediate payload wake-up
    else Channel B: Shared Persistent Inbox
        User->>HUD: Click 'Save to Inbox'
        HUD->>Host: FEEDBACK_SAVE / POST /api/feedback/save
        Host->>Inbox: Write session.json, prompt.md, item_*.png
        Agent->>Host: browser_get_pending_feedback
    else Channel C: 1-Click Clipboard Prompt
        User->>HUD: Click 'Copy Prompt'
        HUD->>User: Standardized Markdown copied to clipboard
    end
```

---

## 6. 🛡️ Security Mechanisms & Defense-in-Depth

1. **OS Lockfile & Peer UID Socket Verification (`cli/bridge/ipc.go`, `ipc_lock_*.go`)**: Exclusive `flock`/`LockFileEx` Master election; `validateUnixSocketPeer` verifies owner UID and rejects symlinks/non-sockets before dialing; `os.SameFile`-guarded unlink on close.
2. **CSWSH & Origin Guard on `/ws` AND `/api` (`cli/bridge/connections.go`, `api.go`)**: `IsWebSocketOriginAllowed` rejects arbitrary browser origins (including `http://localhost:*`), permitting only `chrome-extension://` or empty `Origin`. Requests carrying an `Origin` header on `/api` must also declare `Content-Type: application/json`.
3. **Explicit Content-Script Action Allowlist (`extensions/background.js`)**: Replaced denylist with `CONTENT_SCRIPT_ALLOWED_ACTIONS`; pins `capture_screenshot` `tabId` to `sender.tab.id` and injects `tabId` into feedback payloads.
4. **Native Messaging & HTTP Body Caps**:
   - `AP_NATIVE_CHUNK` incremental 3-byte-aligned base64 chunking (`768 KiB` host→extension frames, `NATIVE_CHUNK_MAX_BYTES = 48 MiB`, `total <= 256`, `maxInFlight = 8`).
   - `MaxAPIBodyBytes` = `32 MiB` (HTTP `413`), `MaxForwardBody` = `50 MiB`, `MaxFeedbackTimeoutSec` = `3600s`.
5. **Symlink-Safe Path Confinement (`cli/bridge/upload.go`, `screenshot.go`, `devtools/artifacts.mjs`)**: Resolves dangling symlinks and deepest existing ancestors; blocks `/dev/`, `.env`, `.npmrc`, `.netrc`, `/.config/`, `/.docker/`, `id_rsa`, `authorized_keys`, Windows system dirs; enforces regular-file checks, byte caps, and `gunzip` `maxOutputLength` on reads.
6. **Dual-Layer Secret Redaction (`cli/bridge/sanitize.go`, `extensions/background/secret-sanitizer.js`)**: 13 regex patterns + 23 sensitive property keys in both JS (WeakSet anti-recursion) and Go (`SanitizeData`), including case-insensitive Bearer fast-check and JSON numeric/memo safety.
7. **Loopback Static Scoping & Pure-Go Sandbox**: Static `content_scripts` target `localhost`/`127.0.0.1` only (`__AGENT_PILOT_REQ__` / `__AGENT_PILOT_RESP__`). Code Mode executes inside a fresh `grafana/sobek` VM per call (`SetMaxCallStackSize(128)`, `256 KiB` script cap, no `fs`/`net`/`fetch`/`process`).
8. **Optional Bridge Authentication**: Supports `AGENT_PILOT_API_KEY` (`X-Agent-Pilot-Key` / `Authorization: Bearer` / Relay `HANDSHAKE`) and `AGENT_PILOT_EXTENSION_ID` pinning.
