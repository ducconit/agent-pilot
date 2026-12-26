# 🔍 Lỗi Thường Gặp & Khắc Phục

Hướng dẫn chẩn đoán từng bước khi cài đặt, cấu hình và vận hành **Agent Pilot** qua **Hybrid Native Messaging IPC** (kênh chính) và **WebSocket `58765` fallback**.

::: warning Cảnh báo dự án 100% Vibe Coding
Agent Pilot là phần mềm thử nghiệm được xây dựng 100% bằng vibe coding cùng Google Antigravity. Luôn kiểm thử trên profile Chrome riêng biệt hoặc môi trường non-production.
:::

---

## 📋 Danh Sách Kiểm Tra Nhanh

```bash
# 1. Xác nhận phiên bản CLI
agent-pilot version

# 2. Kiểm tra Native Messaging Host & Unix IPC socket (kênh chính, không mở port TCP)
agent-pilot native-host status

# 3. Tùy chọn: kiểm tra WS/HTTP fallback (chỉ khi đang chạy daemon dự phòng)
curl -s http://127.0.0.1:58765/health

# 4. Liệt kê các tab đang được quản lý
agent-pilot tabs --format json
```

---

## 1. Lỗi Native Messaging IPC & Kết Nối Bridge

### 1.1 `native-host status` báo `reachable=false` hoặc `Extension Connected: false`

#### Nguyên nhân:
1. Extension chưa được nạp hoặc đang bị tắt trong `chrome://extensions`.
2. Extension ID chưa có trong `allowed_origins` của file `com.ducconit.agent_pilot.json`.
3. Đường dẫn `binary` trong manifest Native Host bị cũ hoặc không tồn tại.
4. Đường dẫn `AGENT_PILOT_HOME` dài hơn 96 byte (giới hạn `sun_path` của Unix socket) — Agent Pilot tự hash socket sang `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` (hoặc `/tmp/ap-<uid>/ap-*.sock`), hãy đảm bảo client và host dùng chung `AGENT_PILOT_HOME` / `XDG_RUNTIME_DIR`.

#### Cách xử lý:
1. **Đăng ký lại Native Messaging Host** trỏ đúng tới binary đã cài:
   ```bash
   agent-pilot native-host install --binary "$(command -v agent-pilot)"
   agent-pilot native-host status
   ```
   *(Nếu dùng `--user-data-dir` riêng cho Chrome, truyền thêm `--user-data-dir /duong/dan/profile` để đăng ký manifest vào đúng profile đó.)*
2. **Tải lại extension** trong `chrome://extensions` hoặc bằng CLI:
   ```bash
   agent-pilot extensions reload
   ```
   *(Luôn reload bằng `extensions reload` hoặc nút refresh trên Chrome UI — không dùng tắt/bật lại.)*
3. **Kiểm tra quyền socket**: `~/.agent-pilot/bridge.sock` (hoặc file hash trong `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock`) phải thuộc quyền user hiện tại với mode `0600` và **không** được là symlink (hệ thống kiểm tra UID + symlink trước khi dial).
4. **Dùng socket riêng hoặc WS fallback khi debug**:
   - Ép chạy WS fallback: `AGENT_PILOT_TRANSPORT=ws agent-pilot server --port 58765`.
   - Chỉ định socket tùy chọn: `AGENT_PILOT_SOCKET=/tmp/my-ap.sock`.

---

### 1.2 `Connection refused on 127.0.0.1:58765` (Chế độ Fallback)

Chỉ liên quan khi bạn dùng WebSocket fallback (`AGENT_PILOT_TRANSPORT=ws` hoặc port tùy chỉnh):
1. Hãy kiểm tra Native IPC trước (`agent-pilot native-host status`) — khi Native IPC hoạt động bình thường, **port `58765` chủ đích để trống**.
2. Nếu muốn bật daemon fallback tùy chọn:
   ```bash
   agent-pilot service install && agent-pilot service status
   ```
3. Xem log trực tiếp: `AGENT_PILOT_TRANSPORT=ws agent-pilot server --port 58765`.

---

### 1.3 `Access denied: Tab X is owned by another agent session`

#### Nguyên nhân:
Từ `v2.0.0`, `tabOwners` chặn hoàn toàn hành vi chiếm tab chéo phiên — ngay cả khi hai phiên dùng chung tên nhóm `agentName` (`🤖 QA-Ops`).

#### Cách xử lý:
- Truyền cùng một `AGENT_PILOT_AGENT_ID` xuyên suốt các lệnh CLI thao tác trên cùng tab, hoặc gộp vào 1 lệnh `agent-pilot batch -` / MCP `pilot_execute`.
- Hoặc mở tab mới (`open --new-tab` / `newTab: true`) cho phiên agent tách biệt.

---

### 1.4 `No controlled tabs found`

Mở tab do Agent Pilot quản lý trước (công cụ không bao giờ chạm vào tab cá nhân ngoài nhóm quản lý):
```bash
agent-pilot open "http://127.0.0.1:3000" --settle --format json
```

---

## 2. Lỗi CLI, MCP & Chrome 137+

### 2.1 `command not found: agent-pilot`
- **Linux:** thêm `export PATH="$HOME/.agent-pilot/bin:$PATH"` vào `~/.bashrc` (hoặc `~/.zshrc`) rồi mở lại shell.
- **macOS:** thêm `export PATH="$HOME/.agent-pilot/bin:$PATH"` vào `~/.zshrc` rồi mở lại shell.
- **Windows (PowerShell):** thêm `$env:USERPROFILE\.agent-pilot\bin` vào User `Path` rồi mở lại terminal.

### 2.2 `spawn agent-pilot ENOENT` trong GUI AI Client (Antigravity / Claude / Cursor)

Ứng dụng GUI trên macOS/Linux có thể không kế thừa `PATH` từ shell. Hãy dùng đường dẫn tuyệt đối trong file cấu hình MCP (`~/.gemini/config/mcp_config.json`, `claude_desktop_config.json`, hoặc `~/.cursor/mcp.json`):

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
*(Code Mode là mặc định; chỉ thêm `"--mode", "classic"` nếu cần đầy đủ 68 tool `browser_*`. **Không** cần đặt `AGENT_PILOT_PORT` trừ khi muốn ép fallback TCP.)*

### 2.3 Google Chrome chính thức 137+ bỏ qua `--load-extension`

Từ Chrome 137, bản chính thức bỏ qua cờ `--load-extension` trên dòng lệnh:
- **Dùng tương tác hằng ngày:** Mở `chrome://extensions`, bật **Developer mode**, bấm **Load unpacked** và chọn `~/.agent-pilot/extensions` (`%USERPROFILE%\.agent-pilot\extensions` trên Windows).
- **Chạy tự động CI / headless:** Dùng **Chrome for Testing** (ví dụ Chromium do Playwright tải sẵn).

---

## 3. Lỗi CDP & DevTools

### 3.1 `CDP_UNAVAILABLE: Cannot attach to this target`

Chrome chỉ cho phép 1 debugger gắn vào mỗi tab. Hãy đóng DevTools (`F12`) trên tab đó, tránh URL nội bộ `chrome://` / `chrome-extension://`, hoặc dùng `--via auto`.

### 3.2 `HEAPPROFILER_UNAVAILABLE` khi chụp Heap Snapshot

Xảy ra khi có debugger khác đang chiếm tab hoặc trang đích hạn chế miền V8 HeapProfiler.
- Đóng DevTools (`F12`) trên tab và thử lại.
- Hoặc chạy trong **isolated DevTools context** (tab ID âm) kèm đường dẫn file tường minh:
  ```bash
  agent-pilot devtools context-create
  agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/base.heapsnapshot","setBaseline":true}'
  ```

### 3.3 `Access denied: writing outside workspace, temp, or artifact directory`

Khi Native Host do Chrome khởi chạy, thư mục làm việc (CWD) của host có thể khác thư mục dự án. Hãy xuất file vào thư mục tạm OS (ví dụ `/tmp/...`) hoặc đặt `AGENT_PILOT_ARTIFACT_DIR`, rồi copy về repo.

### 3.4 Màn hình đen trên Linux headless / Wayland

Chạy kèm `xvfb-run -a` hoặc truyền `--disable-gpu --ozone-platform=x11` khi khởi chạy Chrome.

---

## 4. Guard Bảo Mật & Windows PowerShell

### 4.1 `403 Forbidden: Origin not allowed` trên `/ws` hoặc `/api`

Cả `/ws` và `/api` đều áp dụng `IsWebSocketOriginAllowed` nhằm chống CSWSH — origin trình duyệt tùy ý (kể cả `http://localhost:*`) đều bị từ chối. Request có header `Origin` bắt buộc phải kèm `Content-Type: application/json`.

### 4.2 Windows PowerShell Execution Policy & Escape đường dẫn JSON

- Chạy script cài với Bypass: `powershell -ExecutionPolicy Bypass -File .\install.ps1`
- Nhân đôi dấu gạch chéo ngược (hoặc dùng `/`) trong file JSON MCP: `"C:\\Users\\You\\.agent-pilot\\bin\\agent-pilot.exe"`.

---

## 5. Thu Thập Log Báo Lỗi

1. Kiểm tra Native Host: `agent-pilot native-host status --format json`.
2. Xem log service worker: `chrome://extensions` → **Agent Pilot** → **Inspect views: service worker**.
3. Tạo issue tại [GitHub Issues](https://github.com/ducconit/agent-pilot/issues/new) hoặc xem [Hỗ trợ cộng đồng](/vi/COMMUNITY_SUPPORT).
