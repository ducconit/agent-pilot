# 📚 Tham Chiếu API & Thông Điệp Agent Pilot

Đặc tả đầy đủ cho **đóng khung Native Messaging IPC**, **HTTP qua Unix socket**, **biến môi trường**, **lệnh CLI**, **Bridge RPC**, **Content Script**, **Broadcast event**, **`window.__AGENT_PILOT__`** và **68 tool MCP**.

---

## 1. Đóng Khung Native Messaging IPC & HTTP Qua Unix Socket

- **Native Messaging (`stdin`/`stdout`, `com.ducconit.agent_pilot`):** Mỗi frame bắt đầu bằng **4 byte unsigned int little-endian** chỉ độ dài, theo sau là UTF-8 JSON.
- **Chia chunk thông điệp lớn (`AP_NATIVE_CHUNK`):** Frame Host→Extension luôn dưới ngưỡng `1 MiB` của Chrome (`NativeMaxHostFrameBytes = 768 KiB`), mã hóa base64 theo khối 3 byte. Chiều Extension→Host giới hạn **`NATIVE_CHUNK_MAX_BYTES = 48 MiB`**, `total <= 256`, `maxInFlight = 8`.
- **HTTP qua Unix IPC Socket:** Client kiểm tra UID và symlink rồi dial `~/.agent-pilot/bridge.sock` (`0600`) — hoặc `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` khi đường dẫn >96 byte — gửi HTTP chuẩn `POST /api`, `POST /api/feedback/push`, `GET /health`.
- **Cấu trúc Command / Reply:**
  - Command: `{ "id": 42, "method": "page.click", "params": { ... } }` (`id` là số nguyên dương)
  - Phản hồi thành công: `{ "id": 42, "result": { ... } }` (KHÔNG có field `"type"` hay `"success"`)
  - Phản hồi lỗi: `{ "id": 42, "error": "message" }`

---

## 2. Biến Môi Trường & Lệnh CLI Quản Lý

| Biến | Mặc định | Mục đích |
| :--- | :--- | :--- |
| `AGENT_PILOT_SOCKET` | `~/.agent-pilot/bridge.sock` | Đường dẫn Unix socket (`off`/`ws`/`disabled` để tắt IPC) |
| `AGENT_PILOT_TRANSPORT` | auto (ưu tiên IPC) | Đặt `ws` / `tcp` để ép fallback WebSocket |
| `AGENT_PILOT_HOME` | `~/.agent-pilot` | Thư mục gốc lưu socket, inbox, metadata |
| `AGENT_PILOT_PORT` | `58765` | Port WebSocket/HTTP dự phòng (port khác mặc định tách riêng trên TCP) |
| `AGENT_PILOT_AGENT_ID` | auto | Session ID logic cô lập quyền sở hữu tab |
| `AGENT_PILOT_AGENT_NAME` | `Agent Pilot` | Tên hiển thị Chrome Tab Group (`🤖 <AgentName>`) |
| `AGENT_PILOT_MCP_MODE` | `code` | `code` (2 tool sandbox) hoặc `classic` (68 tool `browser_*`) |
| `AGENT_PILOT_ARTIFACT_DIR` | `<os.tmpdir()>/agent-pilot/artifacts` | Đổi thư mục lưu artifact DevTools |
| `AGENT_PILOT_API_KEY` | rỗng (tùy chọn) | Bật xác thực API key (`X-Agent-Pilot-Key` / `Bearer` / Relay `HANDSHAKE`) |
| `AGENT_PILOT_EXTENSION_ID` | rỗng | Ghim Chrome extension ID khi kiểm tra WS Origin |

Lệnh quản lý chính: `agent-pilot native-host <install|status|uninstall>`, `agent-pilot mcp [--mode code|classic]`, `agent-pilot check`, `agent-pilot extensions <list|reload|toggle>`, `agent-pilot service <install|start|stop|restart|status|uninstall>`, `agent-pilot skill install [--agy] [--force]`.

---

## 3. Phương Thức Bridge RPC (IPC / HTTP `/api`)

| Method | Tham số chính | Mô tả |
| :--- | :--- | :--- |
| `instances.list` | Không | Liệt kê các instance Chrome đang kết nối và instance active |
| `instances.select` | `instanceId: string` | Chuyển đích lệnh tới instance Chrome chỉ định |
| `extensions.reload` | `extensionId?: string` | Reload unpacked extension sạch (không dùng tắt/bật lại) |
| `tabs.listAll` | Không | Liệt kê toàn bộ tab trên các cửa sổ Chrome |
| `tabs.create` | `url?, active?, newTab?, reuse?, agentName?, agentColor?, settle?, quietMs?` | Mở/tái sử dụng tab trong `🤖 <AgentName>` (pre-attach CDP trên `about:blank`) |
| `tabs.update` | `tabId?, url?, action?, ignoreCache?, settle?` | Điều hướng, back, forward, reload |
| `tabs.remove` | `tabId: number` | Gỡ nhóm và đóng tab |
| `page.click` | `selector?, x?, y?, via?, button?, doubleClick?, settle?, quietMs?, snapshotDiff?, tabId?` | Click synthetic hoặc CDP tin cậy |
| `page.drag` | `from/to` hoặc `fromX/fromY/toX/toY`, `steps?, holdMs?, button?, via?, tabId?` | Tự chọn CDP cho tọa độ; timeout động `25s..120s`; `try/finally mouseReleased` |
| `page.type` | `selector?, text, clear?, pressEnter?, settle?, snapshotDiff?, tabId?` | Gõ văn bản vào phần tử |
| `page.scroll` | `deltaX?, deltaY?, tabId?` | Cuộn mượt trang/phần tử |
| `page.hover` | `selector?, x?, y?, via?, tabId?` | Rê chuột lên phần tử/tọa độ |
| `page.pressKey` | `key, keys?, selector?, repeat?, delayMs?, tabId?` | Chuẩn hóa phím (`Ctrl→Control`, `Cmd→Meta`, `Esc→Escape`, modifier độc lập) |
| `page.fillForm` | `fields, submitSelector?, settle?, snapshotDiff?, tabId?` | Điền nhiều ô form + submit |
| `page.uploadFile` | `files, selector?, via?, tabId?` | Upload file khóa đường dẫn an toàn |
| `page.waitFor` | `selector?, text?, state?, settle?, quietMs?, settleTimeoutMs?, networkIdle?, idleMs?, timeoutMs?, tabId?` | Chờ `MutationObserver` & ổn định DOM |
| `page.snapshot` | `maxElements?, format?, diff?, snapshotDiff?, resetBaseline?, diffThreshold?, includeScreenshot?, tabId?` | Sticky-ref DOM/AX snapshot & delta diff theo scope |
| `page.screenshot` | `mode?, format?, quality?, path?, overwrite?, annotateInteractive?, somColor?, highlightSelector?, arrows?, callouts?, badges?, redact?, step?, title?, description?, showCursor?, cursorTarget?, tabId?` | Chụp không viền kèm chú thích (`showCursor: false` mặc định) |
| `page.setCaptureOverlay` | `scope?, active, hideBorder?, hideCursor?, hideCursorCoords?, forceShowCursor?, tabId?` | Ẩn viền khóa khi chụp/quay |
| `page.getElement` | `selector, includeStyles?, tabId?` | Bounds, XPath, selector, computed CSS |
| `page.evaluate` | `expression/script, args?, filePath?, tabId?` | Chạy JS trong `MAIN` world (CDP fallback) |
| `page.pickColor` | `x?, y?, tabId?` | Lấy mẫu màu 5 định dạng |
| `page.handleDialog` | `accept, promptText?, tabId?` | Xử lý JS alert/confirm/prompt |
| `page.setBusy` | `busy, action?, tabId?` | Bật/tắt viền trạng thái |
| `session.start` / `session.end` | `name?, closeTab?, tabId?` | Phiên con trỏ liên tục & khiên khóa |
| `emulation.set` / `emulation.resize` | `device?, viewport?, networkConditions?, cpuThrottlingRate?, tabId?` | Giả lập & đổi kích thước viewport |
| `batch.run` | `actions[], stopOnError?, tabId?` | Chạy chuỗi lệnh trong 1 lượt (sàn timeout `300s`) |
| `cdp.status` / `cdp.send` | `cdpMethod?, cdpParams?, tabId?` | Trạng thái debugger hoặc lệnh CDP thô |

---

## 4. Thông Điệp Content Script & Broadcast Event

**Content script (`chrome.tabs.sendMessage`):** `virtual_mouse_move`, `virtual_mouse_click`, `virtual_type`, `virtual_scroll`, `toggle_inspector`, `get_element_info` (chỉ fallback về locked element khi `!req.selector`), `start_region_crop`, `pick_color`, `set_agent_busy`, `get_snapshot` (`diff`, `snapshotDiff`, `resetBaseline`, `diffThreshold`, `agentId`), `wait_for_settle`, `set_capture_overlay`.

**Broadcast event:**
- `AGENT_BRIDGE_STATUS_CHANGED` (trạng thái kênh: Native IPC / WS fallback)
- `DEBUGGER_STATUS_CHANGED`
- `DEVTOOLS_CONSOLE_EVENT`
- `DEVTOOLS_NETWORK_EVENT`
- `ELEMENT_SELECTED`
- `COLOR_PICKED`
- `REGION_CROP_REQUESTED`
- `FEEDBACK_ITEMS_UPDATED`

**Sự kiện giao vận Native Host / Bridge:** `HANDSHAKE`, `HANDSHAKE_ACK`, `AP_NATIVE_CHUNK`, `WINDOW_FOCUS`, `DEVTOOLS_PROTOCOL_EVENT`, `DEVTOOLS_PROTOCOL_CLOSED`, `FEEDBACK_SAVE`, `FEEDBACK_SUBMISSION`, `FEEDBACK_PUSH_AGENT`.

---

## 5. API Trong Trang `window.__AGENT_PILOT__` (Phạm Vi Loopback Tĩnh)

`content_scripts` tĩnh trong `extensions/manifest.json` chỉ chạy trên **loopback (`localhost` / `127.0.0.1`)**; tab do Agent Pilot quản lý được inject động trên domain từ xa. Giao tiếp qua cặp `CustomEvent` `__AGENT_PILOT_REQ__` và `__AGENT_PILOT_RESP__`.

Các hàm chính (reject `Error` khi lỗi; timeout trả `null`): `moveMouse`, `click`, `animateClick`, `type`, `scroll`, `hover`, `drag`, `pressKey`, `waitFor`, `waitForSettle`, `snapshot`, `fillForm`, `toggleInspector`, `getElement`, `startRegionCrop`, `pickColor`, `isBusy`, `isAgentTab`, `setBusy`, `startFeedbackStudio`, `stopFeedbackStudio`, `getFeedbackItems`, `addFeedbackItem`, `clearFeedbackItems`, `copyFeedbackPrompt`.

---

## 6. Registry Tool MCP (Code Mode Mặc Định vs Classic 68 Tool)

- **Code Mode (`agent-pilot mcp`, mặc định):** 2 tool — `pilot_search`, `pilot_execute` (tự sinh từ `cli/mcp/tools.go`, giảm `-96.9%` schema).
- **Classic Mode (`agent-pilot mcp --mode classic`):** 68 tool `browser_*` thuộc các nhóm: Navigation/Tabs (4), Instance/Session (5), Interaction (9), Observation/Inspection (6), Batch (1), Feedback (2), Emulation/Contexts (5), DevTools/Network (5), Performance/Audit (6), Memory/Heap (3), Screencast/Workers (3), Recorder (9), Extensions/WebAuthn (2), PWA/WebMCP/3P (8).

Xem thêm [DEVTOOLS.md](DEVTOOLS.md) và `skills/agent-pilot/references/tool-routing.md`.
