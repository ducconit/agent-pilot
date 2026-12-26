---
---
<script setup>
import { withBase } from 'vitepress'
</script>

# 📖 Hướng Dẫn Sử Dụng Agent Pilot

Chào mừng đến với **Agent Pilot**! Được tạo ra để thay thế Chrome MCP mặc định trên Google Antigravity và loại bỏ việc AI phải sinh script Python tạm bợ để điều khiển trình duyệt hay chú thích ảnh, Agent Pilot mang lại khả năng **tự động hóa trình duyệt không mở port, không cần daemon**, kiểm thử trực quan và debug chuyên sâu.

::: warning ⚠️ Cảnh báo 100% Vibe Coding & Miễn trừ trách nhiệm
**Agent Pilot là công cụ mã nguồn mở thử nghiệm được xây dựng 100% bằng "vibe coding" cùng Google Antigravity.** Luôn kiểm thử trên profile Chrome riêng (`--user-data-dir`) hoặc môi trường non-production. Phần mềm cung cấp theo nguyên trạng ("AS IS"), không chịu trách nhiệm pháp lý.
:::

---

## 1. Cài Đặt & Thiết Lập

### ⚡ 1 Lệnh Cài Đặt Tự Động (Tự Nhận Diện OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Không npm dependency — tự tải bản khớp OS (`linux-x64` / `darwin-arm64` / `win32-x64`), kiểm tra SHA-256, gỡ Gatekeeper trên macOS, cài vào `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` trên Windows), thêm `bin/` vào `PATH`, đăng ký **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`), cài skill và in đường dẫn `extensions/` + cấu hình MCP Code Mode không mở port.

| OS / Arch | File Binary (tự thêm `PATH`) | Thư mục Extension (`Load unpacked`) | Giao vận chính (Không cần Daemon) | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Native Messaging Host (HKCU registry) + IPC | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Lưu ý:** Dữ liệu người dùng (`inbox/`, `artifacts/`) luôn được giữ nguyên khi nâng cấp. Khi đã đăng ký Native Messaging, **không cần `systemd`/`launchd`/Task Scheduler hay mở port `58765`**. WebSocket `58765` chỉ làm fallback tự động (`agent-pilot service install` là tùy chọn).

### Các Cách Cài Khác (Gói OS, `npx skills add`, Mã Nguồn)

- **Gói cài đặt theo OS (Khuyên dùng):** Tải gói khớp hệ điều hành ([Ubuntu/Linux](/vi/bundles/README.ubuntu), [macOS](/vi/bundles/README.macos), [Windows](/vi/bundles/README.windows)) và chạy `./install.sh` hoặc `powershell -ExecutionPolicy Bypass -File .\install.ps1`.
- **Agent Skills bootstrap (`npx skills add`):** `npx skills add https://github.com/ducconit/agent-pilot -g --all` (chứa sẵn binary cả 3 OS trong `skills/agent-pilot/scripts/`).
- **Biên dịch từ mã nguồn:** `git clone https://github.com/ducconit/agent-pilot.git && cd agent-pilot && npm run build:cli && ./cli/agent-pilot native-host install --binary ./cli/agent-pilot`.

### Nạp Extension Vào Chrome & Kiểm Tra

1. Mở `chrome://extensions` → bật **Developer mode** → bấm **Load unpacked** → chọn `~/.agent-pilot/extensions` (`%USERPROFILE%\.agent-pilot\extensions` trên Windows).
2. Ghim biểu tượng **Agent Pilot (📌)** lên thanh công cụ.
3. Kiểm tra kết nối Native Messaging IPC:
   ```bash
   agent-pilot native-host status
   ```

---

## 2. Mở Side Panel

Agent Pilot sử dụng **Side Panel** gốc của Chrome làm trung tâm điều khiển duy nhất (không có cửa sổ popup rời):
1. Bấm biểu tượng **Agent Pilot (📌)** trên thanh công cụ Chrome.
2. Hoặc chuột phải vào trang web → **Open Agent Pilot (Side Panel)**.
3. **Phím tắt:** Mặc định `Ctrl+Shift+P` (Linux/Windows) hoặc `Cmd+Shift+P` (macOS), có thể tùy chỉnh tại `chrome://extensions/shortcuts`.

---

## 3. Hướng Dẫn Tính Năng

### 3.1 Thanh Điều Hướng & Phím Nhanh
- Nhập URL trên thanh địa chỉ Side Panel (ví dụ `localhost:3000`) rồi nhấn **Enter** hoặc **Go**.
- Bấm 📖 để mở hoặc chuyển nhanh tới tab tài liệu không bị mở trùng.
- Bấm **Attach CDP** khi cần gắn DevTools thủ công.

### 3.2 Giám Sát AI Agent Thời Gian Thực (Native IPC)
Chuyển sang tab **🤖 AI Agent** trong Side Panel:
- **Trạng thái kênh kết nối:** Hiển thị `Kênh kết nối:` (`Native IPC` / `WebSocket fallback`), socket/port đang dùng và các phiên agent hoạt động.
- **Bộ lọc che giấu Secret:** Bật mặc định — che API key, JWT, PEM key và các thuộc tính nhạy cảm (13 mẫu regex + 23 key) trước khi gửi cho AI.
- **Luồng lệnh trực tiếp:** Theo dõi lệnh real-time (`open`, `click`, `drag`, `snapshot`, `screenshot`) kèm nút copy (📋) và xóa (🗑️).
- **Tự kiểm tra (🧪):** Kiểm tra quyền truy cập tab, content script và kết nối bridge.

### 3.3 DOM Inspector, Computed CSS & Ống Hút Màu
Chuyển sang **🎯 Inspector & Colors**:
- **Inspect Element:** Rê chuột để khoanh vùng phần tử (`W × H`), click để khóa và tự động thoát chế độ soi. Xem **Overview** (selector, XPath, tọa độ, text) và **Computed CSS** có ô tìm kiếm.
- **Ống hút màu chính xác:** Bấm **🎨 Pick Color** trong Side Panel để mở kính lúp 11×11 pixel và copy 1 click theo `HEX`, `RGB`, `RGBA`, `HSL`, `OKLCH`.

### 3.4 Screenshot Studio & Chụp Chú Thích Set-of-Marks
Chuyển sang **📸 Screenshots** hoặc chạy `agent-pilot screenshot`:
- Chụp **Viewport**, **Full Page**, **Element**, hoặc **Region Crop** kèm tùy chọn tự động copy clipboard.
- Gắn nhãn **Set-of-Marks (`-i`, `@1, @2...`)**, `--highlight`, `--arrow`, `--callout`, `--badge`, `--box`, `--circle`, `--redact`, `--step`, `--title` và `--desc` — **không cần script Python**.

<img :src="withBase('/artifacts/showcase/annotated-som-qa.webp')" alt="Ảnh chụp toàn trang Set-of-Marks kèm chú thích" style="width: 100%; max-width: 820px; border-radius: 8px; margin: 1rem 0;" />

### 3.5 Feedback Studio Trực Tiếp Trên Trang
Chuyển sang **✏️ UI Feedback** hoặc bấm thanh HUD Feedback Studio nổi ngay trên trang web:
- **4 chế độ chụp:** Element (kèm gợi ý source React/Vue/Astro), Region Crop (ghim số `#1, #2...`), Viewport và Full Page.
- **3 kênh xuất:** **Kênh A** đẩy trực tiếp về agent (`browser_wait_for_feedback`, ưu tiên Native IPC / fallback HTTP), **Kênh B** lưu inbox (`~/.agent-pilot/inbox/feedback/`), và **Kênh C** copy prompt Markdown 1 click.

<img :src="withBase('/artifacts/showcase/feedback-studio-hud.png')" alt="Feedback Studio HUD và vùng ghim" style="width: 100%; max-width: 820px; border-radius: 8px; margin: 1rem 0;" />

---

## 4. Go CLI Độc Lập & MCP Server (`agent-pilot`)

### 4.1 Đường Dẫn Cài Đặt & Kênh Giao Tiếp
- Mặc định: `~/.agent-pilot/bin/agent-pilot` (Linux/macOS) hoặc `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` (Windows) — tự động thêm vào `PATH`.
- Tự kết nối qua **Hybrid Native Messaging IPC** (`~/.agent-pilot/bridge.sock`).

### 4.2 Quản Lý Native Messaging Host & Daemon Dự Phòng
```bash
# Kênh chính (không mở port TCP, không cần daemon)
agent-pilot native-host install
agent-pilot native-host status
agent-pilot native-host uninstall

# Daemon fallback WebSocket 58765 (tùy chọn, không bắt buộc khi Native IPC hoạt động)
agent-pilot service install|start|stop|restart|status|uninstall
```

### 4.3 Cấu Hình MCP Server (`stdio`)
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
*(**Pure-Go Code Mode** là mặc định: 2 tool, giảm `96.9%` schema. Chỉ thêm `"args": ["mcp", "--mode", "classic"]` hoặc `AGENT_PILOT_MCP_MODE=classic` khi cần đủ 68 tool `browser_*`.)*

### 4.4 Bảng Tra Cứu Đầy Đủ Lệnh CLI

#### Giao Vận, MCP & Extension
| Lệnh | Mô tả |
| :--- | :--- |
| `native-host <install\|status\|uninstall>` | Đăng ký, kiểm tra hoặc gỡ Chrome Native Messaging Host (`com.ducconit.agent_pilot`) |
| `mcp [--mode code\|classic]` | Chạy MCP server stdio (`code` mặc định: `pilot_search`/`pilot_execute`; `classic`: 68 tool) |
| `check` | Kiểm tra nhanh trạng thái môi trường & kênh kết nối |
| `extensions <list\|reload\|toggle>` | Liệt kê, tải lại unpacked extension (`extensions reload`), hoặc bật/tắt |
| `service <install\|start\|stop\|restart\|status\|uninstall>` | Daemon fallback WebSocket `58765` (tùy chọn) |
| `skill install [--agy] [--force]` | Cài thư mục skill `agent-pilot` nhúng sẵn |
| `server [--port N]` | Chạy bridge foreground (chủ yếu cho WS fallback / port tùy chỉnh) |

#### Tương Tác Trang & Kiểm Thử Trực Quan
| Lệnh | Mô tả |
| :--- | :--- |
| `open <url>` | Mở URL trong tab nền được quản lý (`--settle`, `--agent-name`, `--agent-id`, `--include-snapshot`) |
| `navigate <url\|back\|forward\|reload>` | Điều hướng tab (`--ignore-cache`, `--settle`) |
| `click <selector>` | Click phần tử hoặc `--x`/`--y` (`--via auto\|cdp\|synthetic`, `--dblclick`, `--button`) |
| `drag <from> <to>` | Kéo thả selector hoặc tọa độ (tự chọn CDP khi chỉ truyền tọa độ; timeout động `25s..120s`) |
| `type <selector> <text>` | Nhập văn bản (`--clear`, `--enter`) |
| `fill <fields.json>` | Điền nhiều ô form và submit |
| `scroll [down\|up\|left\|right]` | Cuộn trang/phần tử (`--dx`, `--dy`) |
| `hover <selector>` | Rê chuột kích hoạt tooltip/menu |
| `key <keys...>` | Phím & tổ hợp phím (`Ctrl+a`, `ArrowUp`, `--delay`, `--repeat`) |
| `wait [selector\|text\|ms]` | Chờ bằng `MutationObserver` (`--settle`, `--quiet-ms`, `--settle-timeout`, `--network-idle`) |
| `upload <selector> <files...>` | Tải tệp lên (khóa đường dẫn an toàn) |
| `download` | Lấy/lưu tệp tải xuống đã xác thực |
| `dialog <accept\|dismiss>` | Xử lý hộp thoại JS alert/confirm/prompt |
| `inspect <selector>` | Soi bounds, XPath, selector và `--styles` |
| `snapshot` | Bản đồ tương tác `@1, @2` (`--diff`, `--reset-baseline`, `--settle`, `--format json\|text`) |
| `screenshot` | Chụp không viền (`-i`, `--som-color`, `--highlight`, `--arrow`, `--callout`, `--badge`, `--redact`, `--step`, `--title`, `--desc`, opt-in `--show-cursor`, `--cursor-target`) |
| `tabs` / `close [ids...\|--all]` | Liệt kê hoặc đóng tab quản lý |
| `batch <file\|->` | Thực thi chuỗi lệnh JSON trong 1 lượt |
| `recorder <start\|stop\|replay\|export\|import>` | Ghi, replay, xuất JSON DevTools Recorder (mã Playwright TS qua MCP `browser_recorder_export`) |
| `feedback <list\|wait\|get\|clear>` | Đọc hoặc long-poll phản hồi Feedback Studio |

#### DevTools, Audit & Chẩn Đoán
| Lệnh | Mô tả |
| :--- | :--- |
| `eval <script>` | Chạy JS trong `MAIN` world (`-f`, `-o`) |
| `console [list\|errors\|clear]` | Xem console log & lỗi runtime |
| `network [list\|get <id>\|clear]` | Kiểm tra request/response HTTP |
| `metrics` | Core Web Vitals (LCP, CLS, FCP, TTFB, TBT) & DOM health |
| `trace <start\|stop>` | Ghi performance timeline trace |
| `heap [snapshot\|baseline\|diff\|gc]` | Tìm memory leak V8 (`--file <path>` cho tab cách ly ID âm) |
| `devtools <op>` | Gọi trực tiếp DevTools RPC (`status`, `css`, `audit`, `audit-details`, `trace-insight`, `video-start`, `video-stop`, `context-create`, `contexts`, `context-close`, `workers`, `ax`, `emulate`, `heap-capability`, `heap-analyze`, `3p-*`, `webmcp-*`, `pwa-*`) |
| `resize <w> <h>` / `emulate` / `webauthn` / `cdp status` | Đổi kích thước viewport, giả lập mạng/CPU/theme, passkey ảo, trạng thái CDP |
| `session <start\|end\|status>` / `busy <on\|off>` | Phiên con trỏ liên tục & khiên khóa người dùng |

#### Cờ Tiết Kiệm Token & Đa Agent (v1.7.0)
- `--settle`, `--quiet-ms <ms>`, `--settle-timeout <ms>`: chờ yên DOM bằng `MutationObserver`.
- `--diff`, `--snapshot-diff`: sticky-ref delta snapshot (`+thêm`, `-xóa`, `~đổi`, giảm tới `-71.9%`).
- `--show-cursor`, `--cursor-target`: opt-in hiện con trỏ ảo trên screenshot (mặc định `false`; luôn ẩn viền khóa).
- `--agent`, `--agent-id`, `--agent-name`: gán session ID và tên Chrome Tab Group (`🤖 <AgentName>`).

### 4.5 Đa Agent Song Song & Cô Lập Tab Group

Nhiều AI agent chạy đồng thời trên **1 trình duyệt Chrome duy nhất** qua 1 socket `~/.agent-pilot/bridge.sock`:
- Mỗi agent được cấp 1 Chrome Tab Group có màu riêng (`🤖 <AgentName>`).
- Quyền sở hữu (`tabOwners`) lưu trong `chrome.storage.session`, chặn triệt để chiếm tab chéo phiên — ngay cả khi trùng tên nhóm.
- `runWithTabLock` tuần tự hóa thao tác trên **cùng tab** trong khi các tab khác chạy song song không cướp focus.

<img :src="withBase('/artifacts/showcase/snake-multi-agent.webp')" alt="Đấu trường Rắn canvas đa agent song song" style="width: 100%; max-width: 640px; border-radius: 8px; margin: 1rem 0;" />

---

## 5. Tài Liệu Liên Quan
- [Tích hợp AI Agent & MCP](/vi/ANTIGRAVITY_INTEGRATION) · [Prompt Mẫu](/vi/PROMPT_RECIPES) · [Hỏi Đáp](/vi/QA) · [Xử lý sự cố](/vi/TROUBLESHOOTING) · [Benchmarks](/vi/BENCHMARKS)
