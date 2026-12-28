<div align="center">

![Agent Pilot Banner](assets/banner.svg)

# 🚀 AGENT PILOT
### Bộ Điều Khiển Trình Duyệt Đa Năng Cho AI Agent • Hybrid Native IPC • Skills + CLI & MCP

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-blue?style=flat-square&logo=googlechrome)](extensions/manifest.json)
[![Documentation](https://img.shields.io/badge/Docs-VitePress-06b6d4?style=flat-square&logo=vitepress)](https://ducconit.github.io/agent-pilot/)
[![Status: Public Beta](https://img.shields.io/badge/Status-Public%20Beta-amber?style=flat-square&logo=statuspage)](#)
[![CDP Protocol](https://img.shields.io/badge/Engine-Chrome%20DevTools%20Protocol-06b6d4?style=flat-square)](docs/vi/CDP_GUIDE.md)
[![Transport: Native IPC](https://img.shields.io/badge/Transport-Native%20Messaging%20IPC-10b981?style=flat-square)](docs/vi/ARCHITECTURE.md)
[![Cross-Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blueviolet?style=flat-square)](#)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square)](LICENSE)
[![100% Vibe Coded](https://img.shields.io/badge/100%25-Vibe%20Coded-purple?style=flat-square&logo=visualstudiocode)](#disclaimer)
[![Built with Antigravity](https://img.shields.io/badge/Built%20with-Google%20Antigravity-4285F4?style=flat-square&logo=google)](#disclaimer)

[English](README.md) • [Tiếng Việt](README.vi.md) • [Trang tài liệu Public](https://ducconit.github.io/agent-pilot/) • [Đóng góp](CONTRIBUTING.md)

<p align="center">
  <b>Agent Pilot</b> là bộ công cụ điều khiển trình duyệt không mở port, không cần daemon nền dành cho mọi <b>AI Coding Agent hoặc Công cụ tự động hóa</b> hỗ trợ <b>Agent Skills + Command Line (CLI)</b> hoặc <b>Model Context Protocol (MCP)</b> (Google Antigravity, Claude Code, Cursor, Windsurf, Cline, OpenCode, Codex, Aider).
</p>

</div>

> [!WARNING]
> ### ⚠️ Cảnh Báo: Dự Án 100% Vibe Coding & Miễn Trừ Trách Nhiệm
>
> **Agent Pilot là dự án thử nghiệm mã nguồn mở được kiến tạo 100% bằng hình thức "Vibe Coding" với Google Antigravity.**
>
> - **Mã nguồn hoàn toàn do AI sinh ra**: Mọi thành phần (binary Go CLI, Native Messaging Host, Chrome extension Manifest V3, MCP Server, DevTools runtime nhúng và các bộ kiểm thử tự động) đều do AI coding agent tự động thiết kế, triển khai và tái cấu trúc thông qua prompt engineering.
> - **Khuyến cáo cẩn trọng**: Dù dự án có kiểm thử unit/E2E, linting và lọc secret 2 lớp (13 mẫu regex và 23 khóa thuộc tính), mã nguồn AI vẫn có thể tiềm ẩn trường hợp ngoại lệ (edge cases). **Luôn thử nghiệm trên profile Chrome riêng biệt (sandbox) hoặc môi trường non-production** trước khi cấp quyền điều khiển trên tài khoản quan trọng.
> - **Tuyên bố miễn trừ trách nhiệm (Disclaimer)**: Phần mềm được cung cấp theo nguyên trạng **"AS IS"**, không có bất kỳ bảo đảm nào. Tác giả và cộng tác viên không chịu trách nhiệm đối với bất kỳ thiệt hại dữ liệu, lỗi trình duyệt, tài khoản bị khóa hay thao tác ngoài ý muốn do AI Agent gây ra.

---

## 🎯 Giới Thiệu & Kiến Trúc Tổng Quan

**Agent Pilot** được xây dựng để **thay thế Chrome MCP mặc định trên Google Antigravity**, chấm dứt tình trạng **AI Agent phải tự sinh script Python để thao tác trình duyệt hoặc vẽ chữ/chú thích lên ảnh** khi kiểm thử web.

Từ **v2.0.0**, Agent Pilot sử dụng kiến trúc **Hybrid Native Messaging + Unix IPC Socket** (`~/.agent-pilot/bridge.sock`, không mở cổng TCP, không cần `systemd`/`launchd`) kèm cơ chế **Master/Relay failover** khi mở nhiều profile Chrome, và tự động fallback sang **WebSocket `58765`** khi cần.

```mermaid
flowchart LR
    Agent1["AI Agent A<br/>(MCP Code Mode / CLI)"] -->|pilot_execute / batch| IPC["Unix IPC Socket<br/>(~/.agent-pilot/bridge.sock, 0600)"]
    Agent2["AI Agent B<br/>(Phiên song song)"] -->|agentName / CLI flag| IPC
    IPC -->|4-byte LE + chunking<br/>không mở port TCP| NMH["Go Native Host<br/>(Master + OS flock)"]
    NMH <-->|Chrome Native Messaging| Ext["Chrome MV3 Extension<br/>(SW + CDP + Content Scripts)"]
    Ext -->|🤖 Agent A| TabA["Tab Group A<br/>(runWithTabLock)"]
    Ext -->|🤖 Agent B| TabB["Tab Group B<br/>(runWithTabLock)"]
    Ext -.->|Fallback nếu chưa có IPC| WS["WS/HTTP Fallback<br/>(127.0.0.1:58765)"]
    NMH --> DevTools["DevTools Runtime nhúng<br/>(Lighthouse, Heap Diff, MP4)"]
```

---

## ✨ Danh Sách Đầy Đủ Tính Năng

| Nhóm tính năng | Chi tiết |
| :--- | :--- |
| **Giao vận & Cô lập đa Agent** | **Hybrid Native Messaging IPC** (`~/.agent-pilot/bridge.sock`, tự hash sang `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` nếu >96B), Master/Relay failover giữa nhiều profile Chrome, tự fallback WS `58765`; tách riêng **Chrome Tab Groups** (`🤖 <AgentName>`), chống chiếm tab (`tabOwners` trong `chrome.storage.session`), tuần tự hóa theo từng tab qua `runWithTabLock`. |
| **Điều khiển tiết kiệm token** | Mặc định **Pure-Go MCP Code Mode** (`pilot_search` & `pilot_execute`, **giảm 96.9% schema** so với 68 tool Classic, không cần Node.js); **Sticky-ref DOM/AX snapshot diff** (`diff` / `snapshotDiff`, giảm tới **71.9%** nhiều turn); chờ ổn định DOM bằng `MutationObserver` (`settle: true`); **Batch Execution** 1 roundtrip; hỗ trợ Shadow DOM & kéo/vẽ `<canvas>` (`page.drag` tự scale timeout `25s..120s`). |
| **Kiểm thử trực quan & Media** | **Chụp màn hình không viền kèm chú thích** (viewport, full-page, element) với Set-of-Marks (`-i`, `@1, @2...`), highlight, mũi tên, callout, badge, che mờ redact, banner báo cáo QA (con trỏ ảo **opt-in** qua `--show-cursor` / `--cursor-target`); **Quay video MP4 không viền** bằng encoder gốc của Chrome (không cần FFmpeg; `showCursor: false` mặc định). |
| **Ghi, Replay & Xuất Playwright** | Ghi lại thao tác người dùng/AI, phát lại (replay) xác định (`flow.replay`), xuất JSON qua CLI (`recorder export`) và xuất mã **Playwright TypeScript** qua MCP (`browser_recorder_export` / `pilot.recorderExport().playwright`). |
| **DevTools, Audit & Bộ nhớ** | Runtime DevTools nhúng (`puppeteer-core`, `lighthouse`): Core Web Vitals (LCP/CLS/INP), **Lighthouse audit**, **Accessibility snapshot**, soi **CSS**, **Performance Trace**, **V8 Heap Snapshot Diff** (lọc regex chống ReDoS), **Isolated Browser Context** (chạy cả khi không gắn extension), kiểm thử **WebAuthn** & **WebMCP**. |
| **Feedback Studio trực tiếp** | Ghim hộp chú thích lỗi trực tiếp lên trang web, lấy mã màu pixel bằng kính lúp/eyedropper, chỉnh sửa/xóa ghi chú và đẩy trực tiếp về AI agent (ưu tiên Native IPC, fallback HTTP, local inbox). |
| **Bảo mật & Chống lỗi** | **Che giấu secret 2 lớp** (13 mẫu regex + 23 khóa nhạy cảm ở cả Go & JS); OS lockfile chọn Master + kiểm tra UID/symlink trước khi kết nối socket; chống CSWSH tại `/api` (`IsWebSocketOriginAllowed` + `application/json`); allowlist action từ content script; giới hạn chunk native 48 MiB; khóa đường dẫn an toàn chống symlink escape cho upload/screenshot/download/DevTools. |

---

## 🖼️ Hình Chụp Thực Tế (Showcase)

Tất cả hình ảnh dưới đây được **Agent Pilot** chụp trực tiếp khi chạy qua **Hybrid Native Messaging IPC** (không mở cổng TCP `58765`, không dùng `systemd`). Video MP4 thực tế được nhúng trực tiếp trên [trang tài liệu VitePress](https://ducconit.github.io/agent-pilot/) và [trang Benchmarks](docs/vi/BENCHMARKS.md).

| Chụp ảnh Set-of-Marks + Callout + Banner (`-i`) | Complex UI + `<canvas>` Studio (Pass 6/6) |
| :---: | :---: |
| ![Chụp ảnh Set-of-Marks thực tế](assets/showcase/annotated-som-qa.webp) | ![Complex UI và Canvas Studio 6/6](assets/showcase/complex-ui-canvas.webp) |
| **Giải đấu Rắn `<canvas>` 3 Agent Song Song** | **Feedback Studio HUD & Vùng Ghim Chú Thích** |
| ![Đấu trường Rắn đa Agent](assets/showcase/snake-multi-agent.webp) | ![Feedback Studio HUD](assets/showcase/feedback-studio-hud.png) |

### ⚖️ Agent Pilot vs. Chrome MCP Thông Thường

| Tiêu chí | Chrome MCP Thông Thường | 🚀 Agent Pilot |
| :--- | :--- | :--- |
| **Giao vận & Daemon** | Tiến trình rời / 1 phiên MCP đơn. | **Native Messaging IPC không mở port** (`bridge.sock`, không cần `systemd`) kèm Master/Relay failover + fallback WS `58765`. |
| **Kết nối & Chi phí Token** | Chỉ MCP; schema lớn & DOM thô tốn token. | **Pure-Go MCP Code Mode** (giảm `96.9%` schema, 2 tool) + **Skills + CLI** (>50%) + **Snapshot Diff** (tới `-71.9%`). |
| **Visual QA & Chú thích ảnh** | Chỉ chụp thô; hay phải viết script Python vẽ đè. | **Chụp kèm chú thích tích hợp** (`@1, @2`, highlight, mũi tên, callout, banner QA) — không cần Python. |
| **Phiên trình duyệt & Đa Agent** | Hay mở cửa sổ riêng hoặc cướp focus. | Dùng ngay profile Chrome hiện tại trong các **Tab Group riêng** (`🤖 <AgentName>`) chạy ngầm, chống chiếm tab. |
| **Video, Replay & Playwright** | Chỉ chạy từng lệnh đơn lẻ. | Quay `.mp4` gốc (không FFmpeg; con trỏ opt-in `showCursor: true`), **Replay**, và xuất **Playwright**. |
| **Debug & Bảo mật** | Đọc console/network/DOM cơ bản. | **Lighthouse**, **Core Web Vitals**, **V8 Heap Diff**, **Feedback Studio** và **lọc secret 2 lớp**. |

### 🧭 Định Hướng Trong Tương Lai

> **Ưu tiên sự ổn định**: Bộ tính năng đã đáp ứng đầy đủ nhu cầu kiểm thử web, QA/QC và debug. **Mục tiêu trọng tâm là ổn định, bảo mật và tương thích trình duyệt/OS** thay vì mở rộng tính năng dàn trải.

---

## 🚀 Cài Đặt & Khởi Động Nhanh

### ⚡ 1 Lệnh Cài Đặt Tự Động (Tự Nhận Diện OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Không phụ thuộc npm dependency. Tự tải bản phát hành khớp OS (`linux-x64`, `darwin-arm64`, `win32-x64`), kiểm tra SHA-256 từ `checksums.txt`, gỡ Gatekeeper trên macOS, cài vào `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` trên Windows), thêm `bin/` vào `PATH`, đăng ký **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`, chỉ fallback sang daemon nền nếu đăng ký lỗi), cài skill và in đường dẫn `extensions/` + cấu hình MCP Code Mode không mở port.

| OS / Arch | File Binary (tự thêm `PATH`) | Thư mục Extension (`Load unpacked`) | Giao vận chính (Không cần Daemon) | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Native Messaging Host (HKCU registry) + IPC | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Lưu ý:** Dữ liệu (`inbox/`, `artifacts/`) trong `~/.agent-pilot` luôn được giữ nguyên khi nâng cấp. Khi đã đăng ký Native Messaging Host, bạn **không cần `systemd`/`launchd`/Task Scheduler hay mở port `58765`**; WebSocket `58765` vẫn tự động làm kênh dự phòng (`agent-pilot service install` là tùy chọn). Hỗ trợ `--dry-run`, `--dir <path>`, `--bin-dir <path>`, `--no-path`, `--no-service`, `--no-skill`.

### 🤖 1 Prompt Tự Cài Đặt Bằng AI Agent (MCP Code Mode — Mặc Định)

**🐧 Linux / Ubuntu (`linux-x64`):**
```text
Hãy tự cài đặt Agent Pilot trên Linux/Ubuntu và cấu hình MCP (Code Mode mặc định, Native IPC không mở port):
1. Chạy `npx -y github:ducconit/agent-pilot install` (nếu không có `npx`, tải `agent-pilot-*-linux.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm và chạy `./install.sh`, không dùng sudo nếu không bắt buộc).
2. Kiểm tra `~/.agent-pilot/bin/agent-pilot --version` và `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`, ví dụ `~/.gemini/config/mcp_config.json`, Claude Desktop hoặc Cursor) với `"command": "<đường dẫn tuyệt đối tới ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Kiểm tra qua stdio xác nhận `agent-pilot mcp` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
5. In ra đường dẫn thư mục extension (`~/.agent-pilot/extensions`) để tôi mở `chrome://extensions` và bấm Load unpacked.
```

**🍎 macOS (Apple Silicon `darwin-arm64`):**
```text
Hãy tự cài đặt Agent Pilot trên macOS và cấu hình MCP (Code Mode mặc định, Native IPC không mở port):
1. Chạy `npx -y github:ducconit/agent-pilot install` (tự động gỡ cờ Gatekeeper và thêm `~/.agent-pilot/bin` vào PATH). Nếu không có `npx`, tải `agent-pilot-*-macos.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm, chạy `xattr -dr com.apple.quarantine` rồi chạy `./install.sh`.
2. Kiểm tra `~/.agent-pilot/bin/agent-pilot --version` và `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`) với `"command": "<đường dẫn tuyệt đối tới ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Kiểm tra qua stdio xác nhận `agent-pilot mcp` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
5. In ra đường dẫn thư mục extension (`~/.agent-pilot/extensions`) để tôi nạp unpacked trong `chrome://extensions`.
```

**🪟 Windows (`win32-x64`, PowerShell):**
```text
Hãy tự cài đặt Agent Pilot trên Windows (PowerShell) và cấu hình MCP (Code Mode mặc định, Native IPC không mở port):
1. Chạy `npx -y github:ducconit/agent-pilot install` (nếu không có `npx`, tải `agent-pilot-*-windows.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm và chạy `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
2. Kiểm tra `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" --version` và `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" native-host status`.
3. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`) với `"command": "<đường dẫn tuyệt đối đã escape \\ tới %USERPROFILE%\\.agent-pilot\\bin\\agent-pilot.exe>"`, `"args": ["mcp"]`.
4. Kiểm tra qua stdio xác nhận `agent-pilot.exe mcp` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
5. In ra đường dẫn thư mục extension (`%USERPROFILE%\.agent-pilot\extensions`) để tôi nạp unpacked trong `chrome://extensions`.
```

---

### Các Cách Cài Thủ Công

1. **🌟 Bộ cài theo hệ điều hành (Khuyến nghị)**: Tải gói đúng OS và chạy `./install.sh` hoặc `.\install.ps1`.
   - 🐧 Ubuntu / Linux: [docs/vi/bundles/README.ubuntu.md](docs/vi/bundles/README.ubuntu.md)
   - 🍎 macOS: [docs/vi/bundles/README.macos.md](docs/vi/bundles/README.macos.md)
   - 🪟 Windows: [docs/vi/bundles/README.windows.md](docs/vi/bundles/README.windows.md)
2. **⚡ Cài nhanh cho AI Agent (`npx skills add`)**: Gói đa nền tảng chứa sẵn binary cả 3 OS trong `skills/agent-pilot/scripts/`:
   ```bash
   npx skills add https://github.com/ducconit/agent-pilot -g --all
   ```
3. **🛠️ Biên dịch từ mã nguồn**:
   ```bash
   git clone https://github.com/ducconit/agent-pilot.git
   cd agent-pilot
   npm run build:cli
   ./cli/agent-pilot native-host install --binary ./cli/agent-pilot
   ```

Sau khi cài, mở `chrome://extensions` → bật **Developer mode** → **Load unpacked** → chọn `~/.agent-pilot/extensions` (`%USERPROFILE%\.agent-pilot\extensions` trên Windows), sau đó kiểm tra:
```bash
agent-pilot native-host status
```

### Cấu Hình MCP Server (`stdio`)

**Pure-Go Code Mode là mặc định** — expose 2 tool `pilot_search` & `pilot_execute` (**giảm 96.9% schema**, không cần Node.js, không mở port TCP):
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
*(Chỉ truyền `"args": ["mcp", "--mode", "classic"]` hoặc đặt `AGENT_PILOT_MCP_MODE=classic` khi bạn cần đầy đủ 68 tool `browser_*`.)*

---

## 💻 Sử Dụng Nhanh (CLI Cheat Sheet)

```bash
# Kiểm tra Native Messaging Host & IPC socket (không mở port TCP)
agent-pilot native-host status

# Mở tab chạy ngầm trong Tab Group riêng (không cướp focus)
agent-pilot open "http://localhost:3000" --settle --agent-name "QA-Bot" --format json

# Trích xuất snapshot tương tác (@1, @2...) và diff siêu gọn
agent-pilot snapshot --tab 12345
agent-pilot snapshot --tab 12345 --diff

# Thao tác chuột & bàn phím
agent-pilot click "@1" --settle --tab 12345
agent-pilot type "@2" "test@example.com" --enter --tab 12345

# Chụp ảnh không viền kèm Set-of-Marks (-i), callout & banner QA
agent-pilot screenshot -o qa_step1.webp --format webp -i --callout "@1:Bấm đăng nhập|amber" --step "1/4" --title "Kiểm tra đăng nhập"

# Quay video MP4 gốc của Chrome (không cần FFmpeg)
agent-pilot devtools video-start --tab 12345 --params '{"fps":15,"showCursor":false}'
agent-pilot devtools video-stop --tab 12345

# Kiểm tra lỗi console qua CDP & tải lại unpacked extension
agent-pilot console errors --tab 12345
agent-pilot extensions reload
```

---

## 📚 Hệ Thống Tài Liệu Kỹ Thuật

- 🏛️ **[Kiến trúc Hệ thống (ARCHITECTURE.md)](docs/vi/ARCHITECTURE.md)**: Sơ đồ Hybrid Native IPC + Master/Relay failover, cô lập đa Agent Tab Group và bảo mật.
- 🌿 **[Hướng dẫn Lập trình viên (DEVELOPER_GUIDE.md)](docs/vi/DEVELOPER_GUIDE.md)**: Luồng vận hành, cấu trúc repo, lệnh kiểm thử và quy trình đóng góp.
- 🤖 **[Tích hợp AI Agent & MCP](docs/vi/ANTIGRAVITY_INTEGRATION.md)**: Cấu hình đa phiên không mở port cho Antigravity, Claude Code, Cursor, Codex, OpenCode.
- ⚡ **[Sổ tay CDP Protocol](docs/vi/CDP_GUIDE.md)**: `reconcileDebuggerState`, trusted drag/input và ẩn overlay khi chụp/quay.
- 🔬 **[DevTools Nâng cao](docs/vi/DEVTOOLS.md)**: Isolated context, Lighthouse, V8 heap diff, traces, WebAuthn và quay MP4.
- 📖 **[Sổ tay Sử dụng (USAGE_GUIDE.md)](docs/vi/USAGE_GUIDE.md)**: Hướng dẫn từng tính năng, Side Panel, CLI và Feedback Studio.
- 💡 **[Prompt Mẫu](docs/vi/PROMPT_RECIPES.md)**: Kịch bản kiểm thử UI phức tạp, `<canvas>`, đa Agent song song và audit.
- ❓ **[Hỏi Đáp (Q&A)](docs/vi/QA.md)** · 🔍 **[Xử lý sự cố](docs/vi/TROUBLESHOOTING.md)** · 📊 **[Benchmarks](docs/vi/BENCHMARKS.md)** · 📦 **[Gói cài theo OS](docs/vi/BUNDLE_README.md)** · 📋 **[API Reference](docs/vi/API_REFERENCE.md)**

---

## 🤝 Đóng Góp & Phát Triển

- 🛠️ [Hướng dẫn đóng góp (CONTRIBUTING.md)](CONTRIBUTING.md)
- 📜 [Quy tắc ứng xử (CODE_OF_CONDUCT.md)](CODE_OF_CONDUCT.md)
- 🛡️ [Chính sách bảo mật (SECURITY.md)](SECURITY.md)

---

<a id="disclaimer"></a>

## ⚠️ Tuyên Bố Miễn Trừ Trách Nhiệm & Vibe Coding

**Agent Pilot được phát triển 100% bằng Vibe Coding cùng Google Antigravity.**
- **Mã nguồn do AI sinh ra**: Toàn bộ kiến trúc, CLI và extension đều được xây dựng qua prompt ngôn ngữ tự nhiên.
- **Khuyến nghị Sandbox**: Luôn thử nghiệm với profile Chrome riêng biệt (`--user-data-dir`) khi chạy tự động hóa.
- **Miễn trừ trách nhiệm**: Nhóm phát triển không chịu trách nhiệm với mọi rủi ro phát sinh từ hành động của AI Agent.

---

## 📄 Bản Quyền & Giấy Phép

Phát hành theo giấy phép mã nguồn mở [Apache License 2.0](LICENSE).
Copyright (c) 2026 **DNT** ([@ducconit](https://github.com/ducconit)) & Agent Pilot Contributors.
