# 🤖 Tích Hợp AI Agent (Skills + CLI & MCP)

**Agent Pilot** tương thích với mọi trợ lý AI coding hỗ trợ **Agent Skills + CLI** hoặc **Model Context Protocol (MCP)**: **Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Cline / Roo Code**, **OpenCode**, **Codex**, **Aider** và **Zed**.

---

## 1. Hybrid Native Messaging IPC Không Mở Port (Mặc Định)

Từ **v2.0.0**, mọi AI client (Antigravity, Claude, Cursor, các subagent song song và CLI) đều dùng chung **1 Unix IPC socket không mở cổng TCP** (`~/.agent-pilot/bridge.sock`, mode `0600`) do Chrome **Native Messaging Host** (`com.ducconit.agent_pilot`) quản lý.

- **Không mở cổng TCP `58765`** trong vận hành thông thường.
- **Không cần daemon `systemd` / `launchd` / Task Scheduler**.
- **Master/Relay failover đa profile Chrome:** Profile đầu tiên giữ OS lockfile (`flock`/`LockFileEx`) làm Master; profile thứ hai chờ ở chế độ Relay và tự nâng cấp khi Master thoát.
- **Tự fallback WebSocket:** Khi tắt Native Messaging (`AGENT_PILOT_TRANSPORT=ws`) hoặc chỉ định port riêng (`AGENT_PILOT_PORT=58766`), lưu lượng tự động chuyển qua TCP/WS.

Kiểm tra nhanh trạng thái bất cứ lúc nào:
```bash
agent-pilot native-host status
```

---

## 2. Hai Chế Độ Tích Hợp Song Song

### Chế độ A: Pure-Go MCP Server (Code Mode Mặc Định)

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "agent-pilot",
      "args": ["mcp"]
    }
  }
}
```
*(Không cần khai báo `AGENT_PILOT_PORT` — tự kết nối qua `~/.agent-pilot/bridge.sock`. Với ứng dụng GUI không kế thừa `PATH`, hãy dùng đường dẫn tuyệt đối `~/.agent-pilot/bin/agent-pilot` hoặc `C:\\Users\\<User>\\.agent-pilot\\bin\\agent-pilot.exe`.)*

| Chế độ MCP | Lệnh | Số Tool | Dung lượng `tools/list` | Phù hợp cho |
| :--- | :--- | :---: | :---: | :--- |
| **Code Mode (Mặc định)** | `agent-pilot mcp` | 2 (`pilot_search`, `pilot_execute`) | **2,077 B (`-96.9%`)** | Tự động hóa hàng ngày, vòng lặp, QA đa bước, tối ưu token |
| **Classic Mode (Tùy chọn)** | `agent-pilot mcp --mode classic` | 68 (`browser_*`) | 67,620 B | Client cần hộp thoại duyệt quyền từng tool rời rạc |

Code Mode chạy JavaScript trong sandbox thuần Go `grafana/sobek` (không cần Node.js; giới hạn script `256 KiB`, `timeoutMs` mặc định `60000` tối đa `300000`, `maxCalls` mặc định `150` tối đa `500`, tự che secret qua `bridge.SanitizeData`).

### Chế độ B: Agent Skills + CLI Độc Lập

```bash
# Cài qua hệ sinh thái skills.sh
npx skills add https://github.com/ducconit/agent-pilot -g --all

# Hoặc cài trực tiếp bằng CLI
agent-pilot skill install --force
agent-pilot skill install --agy --force   # Antigravity (~/.gemini/config/skills)
```

| AI Agent / Công cụ | File cấu hình / Lệnh |
| :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` và/hoặc `~/.gemini/config/skills/agent-pilot` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot mcp` |
| **Claude Desktop** | `claude_desktop_config.json` |
| **Cursor** | `.cursor/mcp.json` hoặc `~/.cursor/mcp.json` |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` |
| **Cline / Roo Code / Zed** | Cài đặt MCP JSON trong IDE |
| **OpenCode / Codex / Aider** | `npx skills add ...` hoặc cấu hình MCP dự án |

---

## 3. Đa Agent Song Song & Tab Group Riêng (`🤖 <AgentName>`)

Nhiều cửa sổ IDE hoặc subagent có thể điều khiển **cùng 1 trình duyệt Chrome song song**:
- **MCP:** Truyền `agentName` (và tùy chọn `agentColor`) trong `pilot_execute({ agentName: "UI-QA", agentColor: "blue", code: ... })` hoặc qua `clientInfo.name` khi `initialize`.
- **CLI:** Truyền `--agent-name "UI-QA"` (kèm `--agent-id "ui-qa"` nếu muốn dùng lại cùng phiên giữa nhiều lệnh rời) hoặc đặt `AGENT_PILOT_AGENT_NAME` / `AGENT_PILOT_AGENT_ID`.
- **Cô lập chặt chẽ:** `tabOwners` trong `chrome.storage.session` chặn chiếm tab chéo phiên (ngay cả khi trùng tên nhóm); `runWithTabLock` tuần tự hóa từng tab trong khi các tab khác nhau chạy song song.

```js
// Ví dụ Code Mode 1 lượt: settle + sticky-ref snapshot diff
const tab = pilot.openTab({ url: "http://127.0.0.1:3000", settle: true, quietMs: 80 });
const base = pilot.snapshot({ tabId: tab.id, format: "json", resetBaseline: true });
const save = base.elements.find((e) => (e.label || "").includes("Save"));
const after = pilot.click({ tabId: tab.id, selector: save.ref, settle: true, snapshotDiff: true });
return { tabId: tab.id, settledMs: after.settleResult?.waitedMs, delta: after.snapshot };
```

---

## 4. Kiến Trúc Giao Tiếp

```mermaid
flowchart TB
    AGY["Google Antigravity<br/>(~/.gemini/config/mcp_config.json)"] -->|stdio MCP<br/>Code Mode| IPC["~/.agent-pilot/bridge.sock<br/>(0600, không mở port TCP)"]
    CC["Claude Code / Cursor<br/>(Phiên song song)"] -->|stdio MCP / CLI| IPC
    IPC --> NMH["Go Native Messaging Host<br/>(com.ducconit.agent_pilot)"]
    NMH <-->|4-byte LE + AP_NATIVE_CHUNK| EXT["Chrome MV3 Extension"]
    EXT --> G1["🤖 Antigravity Group<br/>(runWithTabLock)"]
    EXT --> G2["🤖 Claude Group<br/>(runWithTabLock)"]
    EXT -.->|WS fallback<br/>127.0.0.1:58765| WS["Daemon tùy chọn / Port riêng"]
```

---

## 5. API Trong Trang (`window.__AGENT_PILOT__`) — Phạm Vi Loopback

Trong `extensions/manifest.json`, content script tĩnh chỉ inject vào **origin loopback (`http://localhost/*` và `http://127.0.0.1/*`)** để thu hẹp bề mặt tấn công. Các tab được Agent Pilot mở hoặc tiếp quản sẽ được **inject động lúc runtime** cả trên domain từ xa.

```javascript
await window.__AGENT_PILOT__.moveMouse(500, 300, 350);
await window.__AGENT_PILOT__.click(500, 300);
await window.__AGENT_PILOT__.type("#username-field", "admin@example.com");
const info = await window.__AGENT_PILOT__.getElement("#submit-button");
const color = await window.__AGENT_PILOT__.pickColor();
```

---

## 6. Nhóm Tool MCP Chính & Tham Chiếu Đầy Đủ

Các tool chính (gọi trực tiếp ở Classic Mode hoặc qua `pilot.<method>()` trong Code Mode): `browser_open_tab`, `browser_list_tabs`, `browser_navigate`, `browser_click`, `browser_drag` (timeout động `25s..120s`), `browser_type`, `browser_scroll`, `browser_snapshot` (`diff`), `browser_screenshot` (`annotateInteractive`, `showCursor`), `browser_get_devtools_data`, `browser_run_actions`, `browser_recorder_export`, `browser_lighthouse_audit`, `browser_get_pending_feedback`, `browser_wait_for_feedback`.

Xem danh mục đầy đủ tại [API & Message Reference](API_REFERENCE.md) và [DevTools Nâng Cao](DEVTOOLS.md).
