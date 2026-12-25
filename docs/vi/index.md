---
layout: home

hero:
  name: "Agent Pilot"
  text: "Điều Khiển, Kiểm Thử & Debug Web Toàn Diện Cho AI"
  tagline: "Tốn Ít Token • Tương Thích Skills+CLI & MCP • Chụp Màn Hình & Ghi Chú Thích • Quay Video • Replay & Xuất Code Playwright • Đo Performance & Tìm Memory Leak"
  image:
    src: /logo.svg
    alt: Agent Pilot Logo
  actions:
    - theme: brand
      text: Bắt Đầu Nhanh 🚀
      link: /vi/USAGE_GUIDE
    - theme: alt
      text: Prompt Mẫu 💡
      link: /vi/PROMPT_RECIPES
    - theme: alt
      text: Lập Trình Viên 🛠️
      link: /vi/DEVELOPER_GUIDE

---

<BrowserShowcase />

<div class="ap-vibe-disclaimer">
  <div class="ap-vibe-header">
    <span>⚠️ Cảnh Báo: Dự Án 100% Vibe Coding</span>
    <span class="ap-vibe-badge">🤖 GOOGLE ANTIGRAVITY</span>
  </div>
  <div class="ap-vibe-body">
    <strong>Agent Pilot là sản phẩm được xây dựng 100% bằng hình thức "vibe coding" thông qua Google Antigravity.</strong> Toàn bộ thành phần—từ kiến trúc CLI Golang, Chrome Extension Manifest V3, MCP Server đến hệ thống tài liệu—đều do AI Agent tự động sinh mã, refactor và tối ưu hoá thông qua prompt engineering.
    <ul>
      <li><strong>Khuyến cáo trước khi sử dụng:</strong> Dù đã vượt qua các bộ kiểm thử đơn vị, tích hợp và lọc che giấu secret tự động, mã nguồn do AI tạo ra vẫn có thể phát sinh các trường hợp ngoại lệ (edge cases) ngoài ý muốn. <strong>Vui lòng thử nghiệm trên profile Chrome riêng biệt (sandbox) hoặc môi trường non-production</strong> trước khi trao quyền điều khiển cho AI trên các tài khoản quan trọng.</li>
      <li><strong>Tuyên bố miễn trừ trách nhiệm (Disclaimer):</strong> Phần mềm được cung cấp theo nguyên trạng ("AS IS"), không có bất kỳ sự bảo đảm nào. Tác giả và cộng đồng đóng góp hoàn toàn không chịu trách nhiệm đối với bất kỳ sự cố mất mát dữ liệu, lỗi trình duyệt, thiệt hại tài chính hay hành động ngoài ý muốn nào do AI Agent gây ra trong quá trình vận hành.</li>
    </ul>
  </div>
</div>

## 🎯 Giới Thiệu, Mục Đích & Bộ Công Cụ Kiểm Thử, QA/QC, Debug Web

**Agent Pilot** ban đầu được xây dựng phục vụ nhu cầu cá nhân nhằm **thay thế Chrome MCP mặc định trên Google Antigravity**, đồng thời giải quyết triệt để sự bất tiện khi **AI Agent phải tự sinh các đoạn code Python tạm bợ để thao tác trình duyệt hoặc vẽ chữ/khoanh vùng lên hình ảnh** trong quá trình kiểm thử web.

Hiện tại, dự án hỗ trợ mọi công cụ AI điều khiển trình duyệt với tiêu chí cốt lõi: **thao tác trình duyệt thuận tiện, tốn ít token nhất**, tích hợp sẵn trọn bộ công cụ chuyên dụng phục vụ **kiểm thử tự động (Web Testing), QA/QC và Debug ứng dụng web**.

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">01 // TIẾT KIỆM TOKEN</div>
    <div class="ap-feature-title">Điều Khiển Thuận Tiện & Ít Token</div>
    <div class="ap-feature-desc">
      Sticky-ref DOM/AX snapshot diff (<code>diff</code> / <code>snapshotDiff</code>, giảm tới 71.9% dung lượng nhiều turn), tự động chờ ổn định DOM bằng <code>MutationObserver</code> (<code>settle</code>) và MCP Code Mode thuần Go mặc định.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">02 // MINH CHỨNG QA/QC</div>
    <div class="ap-feature-title">Chụp Màn Hình & Ghi Chú Thích</div>
    <div class="ap-feature-desc">
      Chụp không viền khung nhìn hiện tại, toàn trang (full-page) hoặc từng phần tử (tùy chọn <code>--show-cursor</code>); hỗ trợ khoanh vùng highlight phần tử lỗi và đóng dấu tiêu đề báo cáo kiểm thử.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">03 // QUAY VIDEO</div>
    <div class="ap-feature-title">Ghi Video Luồng Kiểm Thử</div>
    <div class="ap-feature-desc">
      Quay video MP4 không viền quá trình tương tác, kiểm thử và tái hiện lỗi trên trình duyệt (tùy chọn <code>showCursor: true</code>) để làm bằng chứng báo cáo trực quan.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">04 // PLAYWRIGHT & REPLAY</div>
    <div class="ap-feature-title">Ghi Nhận, Replay & Xuất Playwright</div>
    <div class="ap-feature-desc">
      Tự động ghi lại chuỗi thao tác thực tế trên trang, phát lại (replay) kịch bản kiểm thử bất kỳ lúc nào và xuất (export) trực tiếp ra mã nguồn kiểm thử Playwright chuẩn chỉnh.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">05 // ĐO HIỆU NĂNG</div>
    <div class="ap-feature-title">Đo Performance & Lighthouse</div>
    <div class="ap-feature-desc">
      Chạy kiểm định Lighthouse thực tế ngay từ dòng lệnh hoặc qua AI, đo lường các chỉ số Core Web Vitals (LCP, CLS, INP), phân tích performance trace và tốc độ tải tài nguyên.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">06 // BẮT LỖI BỘ NHỚ</div>
    <div class="ap-feature-title">Tìm Memory Leak (V8 Heap Diff)</div>
    <div class="ap-feature-desc">
      Chụp và đối chiếu chênh lệch giữa các bản chụp bộ nhớ V8 Heap trước/sau thao tác để phát hiện chính xác rò rỉ bộ nhớ, các node DOM bị treo hoặc sự kiện chưa giải phóng.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">07 // DEBUG WEB</div>
    <div class="ap-feature-title">Bắt Lỗi Console, Network & DOM</div>
    <div class="ap-feature-desc">
      Giám sát lỗi Console thời gian thực, lọc các truy vấn mạng thất bại (HTTP 4xx/5xx), soi thuộc tính CSS thực tế và tự động che giấu thông tin nhạy cảm (13 mẫu regex & 23 khóa thuộc tính).
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">08 // TRỰC QUAN & CÁCH LY</div>
    <div class="ap-feature-title">Feedback Studio & Chạy Ngầm</div>
    <div class="ap-feature-desc">
      Ghim chú thích lỗi trực tiếp lên giao diện web, lấy mã màu pixel chuẩn xác để đẩy về AI; đồng thời gom tab tự động vào nhóm riêng không bao giờ cướp chuột của người dùng.
    </div>
  </div>
</div>

---

## ⚖️ Điểm Khác Biệt Giữa Agent Pilot & Chrome MCP Thông Thường

Tại sao nên dùng **Agent Pilot** thay vì Chrome MCP mặc định trên Antigravity hoặc các trình điều khiển MCP thông thường?

| Tiêu chí so sánh | Chrome MCP Thông Thường | 🚀 Agent Pilot |
| :--- | :--- | :--- |
| **Phương thức kết nối & Chi phí Token** | Chỉ hỗ trợ MCP; cấu trúc JSON-RPC và cây DOM thô tiêu tốn rất nhiều token ngữ cảnh. | Hỗ trợ song song cả **Skills + CLI** (tiết kiệm >50% token) lẫn **MCP Server**; rút gọn phần tử thành nhãn `@1, @2` và hỗ trợ gộp lệnh (Batch Execution). |
| **Chụp ảnh & Vẽ chú thích báo cáo QA** | Chỉ chụp ảnh màn hình thô; AI thường phải tự sinh code Python (`Pillow`/`OpenCV`) tạm bợ để vẽ chữ hoặc khoanh vùng lỗi lên ảnh. | **Tích hợp sẵn chụp ảnh kèm chú thích** (khung nhìn, full-page, từng phần tử), tự động vẽ khung viền highlight đỏ và đóng dấu tiêu đề báo cáo mà không cần sinh script Python. |
| **Phiên trình duyệt & Chạy ngầm** | Thường mở cửa sổ trình duyệt mới (mất trạng thái đăng nhập) hoặc liên tục cướp chuột/focus màn hình khi đang làm việc. | Chạy trực tiếp trên trình duyệt Chrome đang mở (giữ nguyên cookie/phiên đăng nhập), tự động gom tab vào nhóm riêng (`🤖 Agent Pilot`) chạy ngầm không cướp focus. |
| **Quay Video, Replay & Xuất Playwright** | Chỉ thực thi từng lệnh rời rạc, không có cơ chế lưu lại thao tác hay sinh mã kiểm thử tự động. | Quay trực tiếp video `.mp4` (kèm chuột ảo neon), ghi nhận & **Replay** lại kịch bản kiểm thử, và **xuất trực tiếp ra code Playwright**. |
| **Debug chuyên sâu & Bảo mật Secret** | Chủ yếu dừng ở thao tác DOM cơ bản và đọc log thô. | Tích hợp đo Core Web Vitals, chạy **Lighthouse**, so sánh **V8 Heap Diff** tìm Memory Leak, **Feedback Studio** ghim lỗi trên trang và tự động che giấu **thông tin nhạy cảm qua 2 lớp (13 mẫu regex + 23 khóa thuộc tính)**. |

---

## 🧭 Định Hướng Trong Tương Lai

::: info ƯU TIÊN ĐẢM BẢO SỰ ỔN ĐỊNH — CHƯA CÓ DỰ ĐỊNH PHÁT TRIỂN TÍNH NĂNG MỚI
Hiện tại bộ công cụ của **Agent Pilot** đã đáp ứng đầy đủ nhu cầu điều khiển trình duyệt, kiểm thử QA/QC và debug web. **Mục tiêu trọng tâm của dự án trong tương lai là duy trì, tối ưu và đảm bảo các tính năng hiện có hoạt động thật ổn định**, tương thích tốt với các bản cập nhật trình duyệt và hệ điều hành, **chưa có dự định phát triển thêm tính năng mới**.
:::

---

## 📦 Cài Đặt & Khởi Động

### ⚡ 1 Lệnh Cài Đặt Tự Động (Tự Nhận Diện OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Không phụ thuộc npm dependency — tự nhận diện `linux-x64` / `darwin-arm64` / `win32-x64`, kiểm tra SHA-256, cài thống nhất vào `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` trên Windows), tự thêm `bin/` vào `PATH`, bật dịch vụ nền, cài skill và in đường dẫn `extensions/` kèm cấu hình MCP Code Mode.

| OS / Arch | File Binary (tự thêm `PATH`) | Thư mục Extension (`Load unpacked`) | Dịch vụ nền | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`, log `~/Library/Logs/agent-pilot.{log,err}`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Task Scheduler (`AgentPilotBridge`) | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Lưu ý:** Dữ liệu người dùng (`inbox/`, `artifacts/`) trong `~/.agent-pilot` luôn được giữ nguyên khi nâng cấp. Việc thêm `PATH` là idempotent (`.bashrc`, `.zshrc`, `.profile`, `fish`, và Windows User `PATH`). Nếu chỉ dùng **1 IDE MCP duy nhất**, bạn có thể thêm `--no-service` vì `agent-pilot mcp` tự bật Embedded Bridge khi cổng `58765` trống (giữ service nếu chạy đa agent, CLI rời hoặc Feedback Studio). Hỗ trợ `--dry-run`, `--dir <path>`, `--bin-dir <path>`, `--no-path`, `--no-service`, `--no-skill`.

### 🤖 1 Prompt Tự Cài Đặt Bằng AI Agent (MCP Code Mode — Mặc Định)

Copy đúng prompt theo hệ điều hành của bạn gửi cho AI coding agent (**Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Codex** — hỗ trợ tốt cả tiếng Việt lẫn đa ngôn ngữ):

**🐧 Linux / Ubuntu (`linux-x64`):**
```text
Hãy tự cài đặt Agent Pilot trên Linux/Ubuntu và cấu hình sẵn MCP (Code Mode là mặc định):
1. Chạy `npx -y github:ducconit/agent-pilot install` (thêm `--no-service` nếu chỉ dùng 1 IDE MCP; nếu không có `npx`, tải `agent-pilot-*-linux.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm và chạy `./install.sh`, không dùng sudo nếu không bắt buộc).
2. Kiểm tra `~/.agent-pilot/bin/agent-pilot --version`, `~/.agent-pilot/bin/agent-pilot service status` (nếu có cài service) và `curl -sS http://127.0.0.1:58765/health`.
3. Cập nhật cấu hình MCP client của tôi (`mcpServers["agent-pilot"]`, ví dụ `~/.gemini/config/mcp_config.json`, Claude Desktop hoặc Cursor) với `"command": "<đường dẫn tuyệt đối tới ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
4. Kiểm tra qua stdio xác nhận `agent-pilot mcp` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
5. In ra đường dẫn tuyệt đối của thư mục extension (`~/.agent-pilot/extensions`) để tôi mở `chrome://extensions` và bấm Load unpacked.
```

**🍎 macOS (Apple Silicon `darwin-arm64`):**
```text
Hãy tự cài đặt Agent Pilot trên macOS và cấu hình sẵn MCP (Code Mode là mặc định):
1. Chạy `npx -y github:ducconit/agent-pilot install` (tự động gỡ cờ Gatekeeper quarantine và thêm `~/.agent-pilot/bin` vào PATH; thêm `--no-service` nếu chỉ dùng 1 IDE MCP). Nếu không có `npx`, tải `agent-pilot-*-macos.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm, chạy `xattr -dr com.apple.quarantine` trên thư mục đó rồi chạy `./install.sh`.
2. Kiểm tra `~/.agent-pilot/bin/agent-pilot --version`, `~/.agent-pilot/bin/agent-pilot service status` (nếu có cài service) và `curl -sS http://127.0.0.1:58765/health`.
3. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`) với `"command": "<đường dẫn tuyệt đối tới ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
4. Kiểm tra qua stdio xác nhận `agent-pilot mcp` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
5. In ra đường dẫn tuyệt đối của thư mục extension (`~/.agent-pilot/extensions`) để tôi nạp unpacked trong `chrome://extensions`.
```

**🪟 Windows (`win32-x64`, PowerShell):**
```text
Hãy tự cài đặt Agent Pilot trên Windows (PowerShell) và cấu hình sẵn MCP (Code Mode là mặc định):
1. Chạy `npx -y github:ducconit/agent-pilot install` (thêm `--no-service` nếu chỉ dùng 1 IDE MCP; nếu không có `npx`, tải `agent-pilot-*-windows.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm và chạy `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
2. Kiểm tra `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" --version`, `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" service status` (nếu có cài service) và `Invoke-RestMethod http://127.0.0.1:58765/health`.
3. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`) với `"command": "<đường dẫn tuyệt đối đã escape \\ tới %USERPROFILE%\\.agent-pilot\\bin\\agent-pilot.exe>"`, `"args": ["mcp"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
4. Kiểm tra qua stdio xác nhận `agent-pilot.exe mcp` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
5. In ra đường dẫn đầy đủ của thư mục extension (`%USERPROFILE%\.agent-pilot\extensions`) để tôi nạp unpacked trong `chrome://extensions`.
```

Lựa chọn phương thức cài đặt phù hợp với nhu cầu và môi trường làm việc của bạn:

| Phương thức | Phù hợp nhất cho | Đặc điểm & Lưu ý quan trọng |
| :--- | :--- | :--- |
| 🌟 **Cách 1: Bộ Cài Đặt Theo Hệ Điều Hành (Khuyến nghị)** | Người dùng hàng ngày, kỹ sư QA/QC, máy trạm làm việc chính | **Tối ưu hóa riêng cho hệ điều hành của bạn.** Mỗi gói phát hành chỉ chứa duy nhất binary cho OS tương ứng, script cài đặt tự động 1 bước (`install.sh` / `install.ps1`) tự động đưa CLI vào PATH và đăng ký dịch vụ chạy ngầm (`systemd` / `launchd` / Windows service), kèm thư mục tiện ích Chrome giải nén sẵn. |
| ⚡ **Cách 2: Cài Đặt Nhanh Cho AI Agent (`npx skills add`)** | Tích hợp nhanh vào AI coding agent (Claude Code, Cursor, Antigravity...) | **Cài đặt 1 dòng lệnh duy nhất.** Tích hợp kỹ năng Agent Pilot trực tiếp vào AI Assistant. *Lưu ý:* Nhằm hỗ trợ đa nền tảng tức thì cho agent, gói này chứa sẵn binary biên dịch cho **cả 3 hệ điều hành** (Linux, macOS, Windows) trong thư mục `skills/agent-pilot/scripts/`, do đó dung lượng tải về sẽ lớn hơn gói cài đặt riêng lẻ. |
| 🛠️ **Cách 3: Tự Biên Dịch Từ Mã Nguồn (Source Code)** | Lập trình viên, người đóng góp phát triển (Contributors) | Tải toàn bộ repository, tự biên dịch mã nguồn Go bằng `go build` và nạp trực tiếp thư mục `extensions/` vào Chrome. |

---

### Cách 1: Cài Đặt Qua Bộ Cài Theo Hệ Điều Hành (Khuyên Dùng)

Đây là **phương pháp cài đặt được khuyến nghị hàng đầu** vì mỗi gói phát hành được đóng gói tối ưu riêng cho từng hệ điều hành, đảm bảo dung lượng nhẹ nhất và tích hợp trơn tru với các dịch vụ hệ thống của OS.

#### Bước 1: Tải Bản Phát Hành & Chạy Script Cài Đặt

| Hệ Điều Hành | Gói Cài Đặt | Lệnh Cài Đặt Tự Động | Hướng Dẫn Chi Tiết |
| :--- | :--- | :--- | :--- |
| 🐧 **Linux / Ubuntu** | `agent-pilot-*-linux.zip` | `./install.sh` | [Xem hướng dẫn Linux](/vi/bundles/README.ubuntu) |
| 🍎 **macOS** | `agent-pilot-*-macos.zip` | `./install.sh` | [Xem hướng dẫn macOS](/vi/bundles/README.macos) |
| 🪟 **Windows** | `agent-pilot-*-windows.zip` | `powershell -ExecutionPolicy Bypass -File .\install.ps1` | [Xem hướng dẫn Windows](/vi/bundles/README.windows) |

Script cài đặt sẽ tự động cài thống nhất vào `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` trên Windows), tự thêm `~/.agent-pilot/bin` vào `PATH`, đăng ký dịch vụ chạy ngầm tự khởi động cùng máy và đồng bộ tiện ích Chrome vào `~/.agent-pilot/extensions`.

Kiểm tra trạng thái dịch vụ nền:
```bash
agent-pilot service status
```

#### Bước 2: Nạp Extension vào Chrome
1. Mở Chrome, truy cập `chrome://extensions`.
2. Bật công tắc **Developer mode** ở góc trên bên phải.
3. Nhấp **Load unpacked** ở góc trên bên trái và chọn thư mục `extensions/` vừa giải nén.
4. Ghim biểu tượng **Agent Pilot (📌)** lên thanh công cụ Chrome.

---

### Cách 2: Cài Đặt Nhanh Cho AI Agent (`npx skills add`)

Nếu bạn muốn trang bị nhanh kỹ năng điều khiển trình duyệt cho AI Agent mà không cần tải thủ công các tệp nén release, hãy sử dụng lệnh từ hệ sinh thái [skills.sh](https://skills.sh/):

```bash
npx skills add https://github.com/ducconit/agent-pilot -g --all
```

> 💡 **Lưu ý về phương án cài nhanh**: Phương thức này được thiết kế để **bootstrap nhanh cho AI Agent** trên bất kỳ máy tính nào. Vì tính chất đa nền tảng, gói kỹ năng này chứa sẵn các file nhị phân biên dịch cho **cả 3 hệ điều hành** (Linux `agent-pilot`, macOS `agent-pilot`, Windows `agent-pilot.exe`) nằm trong thư mục `skills/agent-pilot/scripts/`. Nếu muốn cài đặt tinh gọn, tối ưu dung lượng và tự động đăng ký daemon hệ thống cho máy của bạn, hãy ưu tiên dùng **Cách 1 (Bộ cài đặt theo hệ điều hành)**.

Để nạp tiện ích vào Chrome, bạn chỉ cần mở thư mục kỹ năng vừa cài hoặc tải thư mục `extensions/` rồi nạp qua `chrome://extensions` (Load unpacked).

---

### Cách 3: Tự Biên Dịch & Cài Đặt Từ Mã Nguồn (Dành Cho Nhà Phát Triển)

Dành cho lập trình viên muốn nghiên cứu, tùy biến backend Go hoặc kiểm thử các tính năng mới của Chrome extension:

1. **Sao chép (clone) kho mã nguồn**:
   ```bash
   git clone https://github.com/ducconit/agent-pilot.git
   cd agent-pilot
   ```

2. **Biên dịch file nhị phân Go CLI**:
   ```bash
   go build -o bin/agent-pilot ./cli/cmd/agent-pilot
   ```

3. **Cài đặt dịch vụ chạy ngầm**:
   ```bash
   ./bin/agent-pilot service install
   ./bin/agent-pilot service status
   ```

4. **Nạp tiện ích mở rộng vào Chrome**:
   Mở Chrome → `chrome://extensions` → Bật **Developer mode** → Nhấn **Load unpacked** → Chọn thư mục `extensions/` trong repository.

---

## 🤖 Kết Nối Với Mọi Trợ Lý AI Coding

Sau khi cài đặt, Agent Pilot tương thích đa năng với mọi trợ lý AI coding hoặc công cụ tự động hóa qua **Agent Skills + Command Line (CLI)** hoặc **Model Context Protocol (MCP)**:

#### Cách A: Dùng Agent Skills + Command Line (CLI)
Hoạt động tức thì với **Claude Code**, **Cursor**, **Windsurf**, **Google Antigravity**, **Cline / Roo Code**, **OpenCode**, **Codex**, **Aider**, hoặc bất kỳ agent nào có quyền thực thi lệnh terminal:
```bash
# Cài đặt qua hệ sinh thái skills.sh
npx skills add https://github.com/ducconit/agent-pilot -g --all

# Hoặc cài trực tiếp bằng CLI độc lập
agent-pilot skill install --force
agent-pilot skill install --agy --force   # Antigravity (~/.gemini/config/skills)
```

#### Cách B: Cấu Hình MCP Server (`mcp.json`)
Tương thích với mọi MCP Client (**Claude Desktop**, **Claude Code**, **Cursor**, **Windsurf**, **Google Antigravity**, **Zed**, **Continue**, v.v.). **Pure-Go Code Mode là mặc định** (2 tool trong sandbox, giảm 96.9% schema, không cần Node.js; chỉ thêm `--mode classic` nếu cần Classic 68 tool):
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

---

## ⚠️ Tuyên Bố Miễn Trừ Trách Nhiệm & Vibe Coding

::: warning LƯU Ý QUAN TRỌNG TRƯỚC KHI VẬN HÀNH THỰC TẾ
Dự án này là sản phẩm thử nghiệm được xây dựng **100% bằng Vibe Coding với Google Antigravity**.

* **Không qua can thiệp viết code thủ công của con người**: Toàn bộ logic, kiểm thử và cấu hình đều do các AI coding agent tự động tổng hợp thông qua ngôn ngữ tự nhiên.
* **Khuyến nghị chạy môi trường cách ly (Sandbox)**: Luôn khởi chạy trình duyệt trong môi trường cô lập (`--user-data-dir` riêng biệt) hoặc các phiên làm việc không đăng nhập tài khoản nhạy cảm khi thử nghiệm các tác vụ tự động hóa.
* **Giới hạn trách nhiệm pháp lý**: Trong mọi tình huống, tác giả, nhóm phát triển hoặc Google không chịu trách nhiệm pháp lý đối với bất kỳ thiệt hại trực tiếp, gián tiếp, ngẫu nhiên hoặc do hậu quả phát sinh (bao gồm mất mát dữ liệu, mua hàng ngoài ý muốn, khóa tài khoản, hoặc tổn thất tài chính) xuất phát từ việc thực thi hành động của AI thông qua Agent Pilot.
:::

---

<div style="text-align: center; margin: 3rem 0; color: var(--ap-text-muted); font-size: 0.85rem;">
  Phát triển với Google Antigravity • Giấy phép Apache License 2.0 • Tự chịu trách nhiệm khi sử dụng
</div>
