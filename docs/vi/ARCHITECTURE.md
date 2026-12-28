# 🏛️ Kiến Trúc Hệ Thống Agent Pilot

**Phiên bản**: v2.0.0  
**Sứ mệnh**: Điều khiển trình duyệt không mở cổng TCP, không cần daemon, không cướp focus cho AI Coding Agent, hỗ trợ song song DOM/CDP, cô lập Tab Group đa Agent và bảo mật đa lớp.  
**Duy trì bởi**: DNT ([github.com/ducconit](https://github.com/ducconit))

---

## 1. 🌐 Kiến Trúc Đa Tầng Tổng Thể

```mermaid
flowchart TB
    subgraph AgentLayer["1. TẦNG AI AGENT"]
        Agent["AI Coding Agents & Subagents<br/>(Antigravity, Claude Code, Cursor, Codex)"]
    end

    subgraph BridgeLayer["2. TẦNG GO ENGINE, NATIVE HOST & IPC (cli/)"]
        direction TB
        CLI["Binary Agent Pilot (cli/agent-pilot)<br/>CLI, MCP Server & Native Host"]
        CodeMode["Pure-Go MCP Code Mode (cli/mcp/codemode_*.go)<br/>pilot_search & pilot_execute (mặc định)"]
        DevToolsRT["DevTools Runtime nhúng (devtools/)<br/>Isolated Context, Lighthouse, Heap Diff, MP4"]
        NMH["Native Messaging Host (cli/nativehost/)<br/>4-byte LE prefix + AP_NATIVE_CHUNK (768 KiB)"]
        IPC["Unix IPC Socket Server (cli/bridge/ipc.go)<br/>~/.agent-pilot/bridge.sock (0600)<br/>(hoặc hash $XDG_RUNTIME_DIR/agent-pilot/ap-*.sock)"]
        DualMode{"Giao vận Hybrid<br/>IPC Socket khả dụng?"}
        WSFallback["WebSocket / HTTP Fallback<br/>127.0.0.1:58765 (tùy chọn / port riêng)"]
        OriginGuard["IsWebSocketOriginAllowed<br/>(Bảo vệ CSWSH & JSON trên /ws và /api)"]
        ServerRedactor["Bộ lọc Secret Go (SanitizeData)<br/>13 mẫu regex + 23 key"]
        InboxFS["Local Feedback Inbox<br/>~/.agent-pilot/inbox/feedback/"]
    end

    subgraph ExtensionLayer["3. TẦNG CHROME MV3 EXTENSION (extensions/)"]
        direction TB
        SW["Background Service Worker (background.js)<br/>Allowlist CONTENT_SCRIPT_ALLOWED_ACTIONS"]
        Transport["Bridge Transport (bridge-transport.js)<br/>Native Port chính + WS fallback + giới hạn 48 MiB"]
        TabMgr["Tab & Lock Manager (tab-manager.js)<br/>Nhóm theo agent '🤖 AgentName'<br/>tabOwners + runWithTabLock"]
        CDPMgr["CDP Manager (cdp-manager.js barrel)<br/>cdp-connection, cdp-input, cdp-page, cdp-events"]
        BatchExec["Batch & Flow Engine<br/>(batch-*.js, flow-recorder.js, flow-replay.js)"]
        ShotSvc["Screenshot & Overlay Service<br/>(screenshot-service.js, screenshot-spec-parser.js)<br/>Set-of-Marks & chụp không viền"]
        ClientRedactor["Bộ lọc Secret JS (secret-sanitizer.js)<br/>WeakSet chống đệ quy"]
        SidePanel["Side Panel UI (sidepanel.html/js)<br/>Agent Monitor, Inspector, Screenshots, Feedback"]
    end

    subgraph PageLayer["4. TẦNG TRANG WEB & DOM"]
        direction TB
        MainWorld["Main World Bridge (main-world-bridge.js)<br/>window.__AGENT_PILOT__ (tĩnh loopback / động)"]
        ContentScripts["Isolated World Content Scripts"]
        CursorSim["Con trỏ ảo (cursor-simulator.js)"]
        CursorWait["Auto-Settle (cursor-wait.js)<br/>Cửa sổ tĩnh MutationObserver"]
        LockShield["Khiên khóa (lock-shield.js)"]
        DOMInspector["DOM Inspector & Sticky-Ref Diff<br/>(dom-inspector.js, eyedropper.js)"]
        FeedbackHUD["Feedback Studio HUD (feedback-studio/*)"]
        TargetDOM["DOM trang web đích"]
    end

    Agent -->|stdio MCP JSON-RPC / CLI| CLI
    CLI --> CodeMode
    CLI --> DevToolsRT
    CLI --> DualMode
    DualMode -->|Có Mặc định| IPC
    DualMode -->|Không / Port riêng / ws| WSFallback
    IPC <--> NMH
    NMH <-->|Chrome Native Messaging| Transport
    WSFallback --> OriginGuard
    OriginGuard -->|chrome-extension:// hoặc Origin rỗng| Transport

    Transport <--> SW
    SW --> TabMgr
    SW --> CDPMgr
    SW --> BatchExec
    SW --> ShotSvc
    SW --> ClientRedactor
    SW <--> SidePanel

    CDPMgr -->|chrome.debugger v1.3| TargetDOM
    ShotSvc -->|Page.captureScreenshot / OffscreenCanvas| TargetDOM
    TabMgr -->|Inject động / sendMessage| ContentScripts
    ContentScripts --> CursorSim
    ContentScripts --> CursorWait
    ContentScripts --> LockShield
    ContentScripts --> DOMInspector
    ContentScripts --> FeedbackHUD
    MainWorld <-->|CustomEvent __AGENT_PILOT_REQ/RESP__| ContentScripts
    FeedbackHUD -->|Native IPC chính / HTTP fallback| SW
    IPC --> InboxFS
    IPC --> ServerRedactor
```

---

## 2. 🔌 Hybrid Native Messaging IPC + Master/Relay Failover + WS Fallback

```mermaid
flowchart TB
    subgraph Clients["MCP & CLI Client"]
        C1["Antigravity MCP (stdio)"]
        C2["Claude / Cursor MCP (stdio)"]
        C3["agent-pilot CLI / batch"]
    end

    subgraph SocketLayer["Unix IPC Socket Riêng Tư"]
        Lock["OS Lockfile<br/>(flock / LockFileEx)"]
        Sock["~/.agent-pilot/bridge.sock (0600)<br/>over 96B: $XDG_RUNTIME_DIR/agent-pilot/ap-*.sock<br/>Kiểm tra UID & symlink trước khi dial"]
    end

    subgraph ChromeA["Chrome Profile A (Master)"]
        ExtA["Extension SW A"]
        HostA["Native Host A (MASTER)<br/>Giữ bridge.sock & lockfile"]
    end

    subgraph ChromeB["Chrome Profile B (Relay)"]
        ExtB["Extension SW B"]
        HostB["Native Host B (RELAY)<br/>Backoff lũy thừa 100ms → 2s<br/>Tự thăng cấp khi Master đóng"]
    end

    subgraph Fallback["WebSocket Fallback (Tùy chọn)"]
        WS["TCP 127.0.0.1:58765<br/>(AGENT_PILOT_TRANSPORT=ws hoặc port riêng)"]
    end

    C1 -->|Kiểm tra symlink & UID tới Dial| Sock
    C2 -->|Kiểm tra symlink & UID tới Dial| Sock
    C3 -->|Kiểm tra symlink & UID tới Dial| Sock

    ExtA <-->|stdin/stdout 4B LE + AP_NATIVE_CHUNK| HostA
    HostA -->|Giữ lock độc quyền| Lock
    HostA -->|Phục vụ HTTP /api & /health| Sock

    ExtB <-->|stdin/stdout 4B LE + AP_NATIVE_CHUNK| HostB
    HostB -.->|Thử lock / Relay HANDSHAKE| Lock
    HostB -.->|Chuyển tiếp qua Unix socket| Sock

    C3 -.->|Nếu IPC lỗi / port riêng| WS
    ExtA -.->|Fallback khi native port lỗi| WS
```

**Đảm bảo failover:**
- `cli/bridge/ipc_lock_unix.go` (`flock`) và `ipc_lock_windows.go` (`LockFileEx`) ngăn split-brain hai Master cùng lúc.
- Dọn dẹp socket kiểm tra `os.SameFile` trước khi xóa để Master cũ thoát không xóa nhầm socket của Master mới.
- `validateUnixSocketPeer` từ chối symlink, file không phải socket và sai UID **trước khi** dial.
- Đường dẫn dài hơn 96 byte tự động hash vào `$XDG_RUNTIME_DIR/agent-pilot/ap-<hash>.sock` (hoặc `/tmp/ap-<uid>/` riêng tư).

---

## 3. 🤝 Điều Phối Đa Agent Song Song & Cô Lập Tab Group

```mermaid
flowchart TB
    subgraph Agents["Các Phiên AI Song Song"]
        A["Agent Alpha<br/>(agentName: 'Snake-Alpha')"]
        B["Agent Beta<br/>(agentName: 'Snake-Beta')"]
        C["Agent Gamma<br/>(agentName: 'Snake-Gamma')"]
    end

    Bridge["Bridge Dùng Chung (~/.agent-pilot/bridge.sock)<br/>Làm sạch & gắn agentId + agentName"]

    subgraph ExtSW["Chrome Extension Service Worker"]
        Owners["tabOwners Registry<br/>(chrome.storage.session)<br/>Chống chiếm tab chéo phiên"]
        Queue["runInWindowGroupQueue<br/>Tuần tự hóa thay đổi Tab Group"]
        LockA["runWithTabLock(tabId A)"]
        LockB["runWithTabLock(tabId B)"]
        LockC["runWithTabLock(tabId C)"]
    end

    subgraph Browser["1 Cửa Sổ Chrome Dùng Chung"]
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
    LockA -->|Song song| GA
    LockB -->|Song song| GB
    LockC -->|Song song| GC
```

**Bất biến cô lập:**
- `canAdoptSameGroupTab` chỉ cho phép tiếp quản khi `!existingOwner || existingOwner === callerAgentId`, chặn chiếm tab chéo phiên kể cả khi trùng tên nhóm.
- `runWithTabLock` tuần tự hóa lệnh trên **cùng tab**, còn các tab **khác nhau** chạy song song không cướp focus (`active: false`).
- `_deletedTabsDuringHydration` + `_ownershipPersistDirty` ngăn bản ghi session cũ phục hồi lại tab đã đóng.

---

## 4. ⏱️ Vòng Lặp Độ Trễ Thấp (v1.7.0)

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
    IPC->>Bg: Khung Native Messaging 4B LE
    Bg->>Wait: wait_for_settle (MutationObserver quietMs)
    Wait-->>Bg: { settled: true, waitedMs }
    Bg->>Snap: get_snapshot (diff: true, sticky WeakMap @refs)
    Snap-->>Bg: Delta (+thêm / -xóa / ~đổi)
    Bg-->>IPC: Click + settleResult + delta đã lọc secret
    IPC-->>Sandbox: Trả giá trị đồng bộ trong JS
    Sandbox-->>Agent: JSON gọn (giảm tới -71.9% bytes)
```

---

## 5. 🎨 Kiến Trúc Phản Hồi Trực Quan 3 Kênh

```mermaid
sequenceDiagram
    autonumber
    actor User as Tester / Dev
    participant HUD as Feedback Studio HUD
    participant Ext as Extension SW (feedback-client.js)
    participant Host as Bridge / Native Host
    participant Inbox as Local Inbox (~/.agent-pilot)
    actor Agent as AI Agent

    alt Kênh A: Đẩy trực tiếp về Agent (Ưu tiên Native IPC)
        Agent->>Host: browser_wait_for_feedback({ timeout: 120 })
        User->>HUD: Ghim vùng lỗi & bấm 'Send to Agent'
        HUD->>Ext: push_feedback_live (SW tự gắn tabId)
        Ext->>Host: Khung Native Messaging (timeout 15s, HTTP chỉ khi WS)
        Host->>Inbox: Lưu session.json + item_*.png
        Host-->>Agent: Đánh thức tức thì
    else Kênh B: Hộp thư cục bộ bền vững
        User->>HUD: Bấm 'Save to Inbox'
        HUD->>Host: FEEDBACK_SAVE / POST /api/feedback/save
        Host->>Inbox: Ghi session.json, prompt.md, item_*.png
        Agent->>Host: browser_get_pending_feedback
    else Kênh C: Copy Prompt 1-Click
        User->>HUD: Bấm 'Copy Prompt'
        HUD->>User: Ghi Markdown chuẩn vào clipboard
    end
```

---

## 6. 🛡️ Cơ Chế Bảo Mật & Phòng Thủ Đa Lớp

1. **OS Lockfile & Kiểm tra UID/Symlink Socket (`cli/bridge/ipc.go`, `ipc_lock_*.go`)**: Bầu Master độc quyền bằng `flock`/`LockFileEx`; `validateUnixSocketPeer` kiểm tra UID chủ sở hữu và chặn symlink/file thường trước khi dial; unlink có guard `os.SameFile`.
2. **Bảo vệ CSWSH trên CẢ `/ws` VÀ `/api` (`cli/bridge/connections.go`, `api.go`)**: `IsWebSocketOriginAllowed` từ chối mọi origin trình duyệt tùy ý (kể cả `http://localhost:*`), chỉ chấp nhận `chrome-extension://` hoặc `Origin` rỗng. Request `/api` có `Origin` bắt buộc kèm `Content-Type: application/json`.
3. **Allowlist Action từ Content Script (`extensions/background.js`)**: Thay denylist bằng `CONTENT_SCRIPT_ALLOWED_ACTIONS`; ghim `tabId` của `capture_screenshot` vào `sender.tab.id` và gắn `tabId` cho payload feedback.
4. **Giới hạn kích thước Native Messaging & HTTP Body**:
   - `AP_NATIVE_CHUNK` mã hóa base64 theo khối 3 byte (khung host→ext `768 KiB`, `NATIVE_CHUNK_MAX_BYTES = 48 MiB`, `total <= 256`, `maxInFlight = 8`).
   - `MaxAPIBodyBytes` = `32 MiB` (HTTP `413`), `MaxForwardBody` = `50 MiB`, `MaxFeedbackTimeoutSec` = `3600s`.
5. **Khóa đường dẫn chống symlink escape (`cli/bridge/upload.go`, `screenshot.go`, `devtools/artifacts.mjs`)**: Xử lý cả dangling symlink; chặn `/dev/`, `.env`, `.npmrc`, `.netrc`, `/.config/`, `/.docker/`, `id_rsa`, `authorized_keys`, thư mục hệ thống Windows; kiểm tra regular file, giới hạn byte và `gunzip` `maxOutputLength`.
6. **Che giấu Secret 2 lớp (`cli/bridge/sanitize.go`, `extensions/background/secret-sanitizer.js`)**: 13 mẫu regex + 23 key nhạy cảm trên cả JS (WeakSet chống đệ quy) lẫn Go (`SanitizeData`), gồm Bearer fast-check không phân biệt hoa/thường và xử lý chuẩn `json.Number`.
7. **Phạm vi loopback & Sandbox thuần Go**: `content_scripts` tĩnh chỉ chạy trên `localhost`/`127.0.0.1` (`__AGENT_PILOT_REQ__` / `__AGENT_PILOT_RESP__`). Code Mode chạy trong VM `grafana/sobek` mới cho mỗi lượt (`SetMaxCallStackSize(128)`, script tối đa `256 KiB`, không có `fs`/`net`/`fetch`/`process`).
8. **Xác thực tùy chọn**: Hỗ trợ `AGENT_PILOT_API_KEY` (`X-Agent-Pilot-Key` / `Authorization: Bearer` / Relay `HANDSHAKE`) và ghim `AGENT_PILOT_EXTENSION_ID`.
