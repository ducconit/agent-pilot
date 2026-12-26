---
layout: home

hero:
  name: "Agent Pilot"
  text: "Điều Khiển, Kiểm Thử & Debug Web Không Mở Port Cho AI"
  tagline: "Hybrid Native Messaging IPC • Pure-Go MCP Code Mode • Tab Group Đa Agent • Chụp Chú Thích & Quay MP4 • Lighthouse & Heap Diff"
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

<script setup>
import { withBase } from 'vitepress'
</script>

<BrowserShowcase />

<div class="ap-vibe-disclaimer">
  <div class="ap-vibe-header">
    <span>⚠️ Cảnh Báo: Dự Án 100% Vibe Coding</span>
    <span class="ap-vibe-badge">🤖 GOOGLE ANTIGRAVITY</span>
  </div>
  <div class="ap-vibe-body">
    <strong>Agent Pilot được xây dựng 100% bằng hình thức "vibe coding" với Google Antigravity.</strong> Toàn bộ thành phần—từ Go CLI, Native Messaging Host, Chrome Extension Manifest V3, MCP Server đến tài liệu—đều do AI Agent sinh mã và tối ưu hóa.
    <ul>
      <li><strong>Khuyến cáo trước khi sử dụng:</strong> Luôn thử nghiệm trên profile Chrome riêng biệt (sandbox) hoặc môi trường non-production trước khi trao quyền điều khiển trên tài khoản quan trọng.</li>
      <li><strong>Miễn trừ trách nhiệm:</strong> Cung cấp theo nguyên trạng ("AS IS"). Tác giả và cộng tác viên không chịu trách nhiệm đối với bất kỳ mất mát dữ liệu hoặc hành động ngoài ý muốn nào.</li>
    </ul>
  </div>
</div>

## 🎯 Giới Thiệu & Bộ Công Cụ

**Agent Pilot** thay thế Chrome MCP mặc định trên Google Antigravity và loại bỏ nhu cầu viết script Python tạm bợ để điều khiển trình duyệt hoặc chú thích ảnh. Từ **v2.0.0**, hệ thống chạy qua **Hybrid Native Messaging + Unix IPC Socket** (`~/.agent-pilot/bridge.sock`, không mở cổng TCP, không cần `systemd`/`launchd`) kèm Master/Relay failover và fallback tự động sang **WebSocket `58765`**.

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">01 // IPC KHÔNG MỞ PORT</div>
    <div class="ap-feature-title">Native Messaging + Failover</div>
    <div class="ap-feature-desc">
      Không cần mở TCP port hay daemon nền qua <code>~/.agent-pilot/bridge.sock</code> (<code>0600</code>, OS lockfile Master/Relay failover giữa nhiều profile Chrome), tự fallback WS <code>58765</code>.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">02 // TIẾT KIỆM TOKEN</div>
    <div class="ap-feature-title">Code Mode &amp; Sticky-Ref Diff</div>
    <div class="ap-feature-desc">
      Pure-Go MCP Code Mode mặc định (giảm <code>96.9%</code> schema, 2 tool), sticky-ref DOM/AX diff (giảm tới <code>71.9%</code> nhiều turn) và tự động chờ ổn định <code>MutationObserver</code>.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">03 // MINH CHỨNG QA/QC</div>
    <div class="ap-feature-title">Chụp Chú Thích &amp; Set-of-Marks</div>
    <div class="ap-feature-desc">
      Chụp không viền viewport, full-page, element kèm nhãn <code>@1, @2</code> (<code>-i</code>), highlight, mũi tên, callout, che redact và banner QA (con trỏ opt-in <code>--show-cursor</code>).
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">04 // QUAY VIDEO</div>
    <div class="ap-feature-title">Quay MP4 Gốc Của Chrome</div>
    <div class="ap-feature-desc">
      Ghi video MP4 không viền bằng encoder có sẵn của Chrome, không cần FFmpeg (mặc định <code>showCursor: false</code>; tùy chọn <code>showCursor: true</code>).
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">05 // PLAYWRIGHT &amp; REPLAY</div>
    <div class="ap-feature-title">Ghi, Replay &amp; Xuất Code</div>
    <div class="ap-feature-desc">
      Ghi thao tác thực tế, phát lại qua <code>flow.replay</code>, xuất JSON qua CLI và xuất mã kiểm thử Playwright TypeScript qua MCP.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">06 // AUDIT &amp; BỘ NHỚ</div>
    <div class="ap-feature-title">Lighthouse &amp; V8 Heap Diff</div>
    <div class="ap-feature-desc">
      Chạy Lighthouse, Accessibility snapshot, Core Web Vitals, performance trace và đối chiếu V8 Heap chống ReDoS trên tab thực hoặc context cách ly.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">07 // ĐA AGENT</div>
    <div class="ap-feature-title">Tab Group Riêng Biệt</div>
    <div class="ap-feature-desc">
      Chạy nhiều agent song song trong các Chrome Tab Group riêng (<code>🤖 &lt;AgentName&gt;</code>) chống chiếm tab và tuần tự hóa theo tab qua <code>runWithTabLock</code>.
    </div>
  </div>

  <div class="ap-feature-card">
    <div class="ap-feature-badge">08 // BẢO MẬT</div>
    <div class="ap-feature-title">Che Secret &amp; Guard Đa Lớp</div>
    <div class="ap-feature-desc">
      Che secret 2 lớp (13 regex + 23 key), chống CSWSH trên <code>/api</code>, kiểm tra UID/symlink socket, allowlist content script và khóa đường dẫn an toàn.
    </div>
  </div>
</div>

---

## 🖼️ Hình Chụp & Video Thực Tế (Showcase)

Ghi lại trực tiếp qua **Hybrid Native Messaging IPC** (không mở cổng TCP `58765`):

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">VIDEO MP4 // KHÔNG CẦN FFMPEG</div>
    <div class="ap-feature-title">Game Rắn &lt;canvas&gt; Chạy Qua Native IPC</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/showcase/snake-multi-agent.webp')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/showcase/snake-multi-agent.mp4')" type="video/mp4" />
    </video>
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">CHỤP CHÚ THÍCH // SET-OF-MARKS</div>
    <div class="ap-feature-title">Full-Page SoM + Callout + Banner QA</div>
    <img :src="withBase('/artifacts/showcase/annotated-som-qa.webp')" alt="Chụp ảnh Set-of-Marks QA thực tế" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">COMPLEX UI + CANVAS // PASS 6/6</div>
    <div class="ap-feature-title">Modal, Shadow DOM, Scroll, Kanban &amp; Canvas</div>
    <img :src="withBase('/artifacts/showcase/complex-ui-canvas.webp')" alt="Complex UI và Canvas Studio 6/6" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">FEEDBACK STUDIO // HUD TRỰC TIẾP</div>
    <div class="ap-feature-title">Vùng Ghim, Hộp Chú Thích &amp; Kính Lúp</div>
    <img :src="withBase('/artifacts/showcase/feedback-studio-hud.png')" alt="Feedback Studio HUD và vùng ghim" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
</div>

---

## ⚖️ Điểm Khác Biệt: Agent Pilot vs. Chrome MCP Thông Thường

| Tiêu chí | Chrome MCP Thông Thường | 🚀 Agent Pilot |
| :--- | :--- | :--- |
| **Giao vận & Daemon** | Tiến trình rời / 1 phiên MCP đơn. | **Native Messaging IPC không mở port** (`bridge.sock`, không cần `systemd`) + fallback WS `58765`. |
| **Kết nối & Chi phí Token** | Chỉ MCP; schema lớn & DOM thô tốn token. | **Pure-Go MCP Code Mode** (`-96.9%` schema) + **Skills + CLI** (>50%) + **Snapshot Diff** (tới `-71.9%`). |
| **Chụp ảnh & Chú thích QA** | Chỉ ảnh thô; hay phải viết script Python vẽ đè. | **Chụp kèm chú thích tích hợp** (SoM `@1, @2`, highlight, mũi tên, callout, banner QA) — không cần Python. |
| **Phiên trình duyệt & Đa Agent** | Mở cửa sổ riêng hoặc cướp focus. | Dùng profile Chrome sẵn có trong **Tab Group riêng theo agent** (`🤖 <AgentName>`). |
| **Quay Video, Replay & Playwright** | Chỉ chạy từng lệnh rời rạc. | Quay `.mp4` gốc (opt-in `showCursor: true`, không FFmpeg), **Replay**, và xuất **Playwright**. |
| **Debug & Bảo mật** | Đọc DOM/console/network cơ bản. | **Lighthouse**, Core Web Vitals, **V8 Heap Diff**, **Feedback Studio** và **lọc secret 2 lớp**. |

---

## 📦 Cài Đặt & Khởi Động

### ⚡ 1 Lệnh Cài Đặt Tự Động (Tự Nhận Diện OS)

```bash
npx -y github:ducconit/agent-pilot install
```

Không npm dependency — tự nhận diện `linux-x64` / `darwin-arm64` / `win32-x64`, kiểm tra SHA-256, cài vào `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` trên Windows), thêm `bin/` vào `PATH`, đăng ký **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`), cài skill và in đường dẫn `extensions/` kèm cấu hình MCP Code Mode.

| OS / Arch | File Binary (tự thêm `PATH`) | Thư mục Extension (`Load unpacked`) | Giao vận chính (Không cần Daemon) | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Native Messaging Host (HKCU registry) + IPC | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Lưu ý:** Dữ liệu (`inbox/`, `artifacts/`) được giữ nguyên khi nâng cấp. Không cần `systemd`/`launchd`/Task Scheduler hay mở port `58765` khi đã cài Native Messaging Host; WebSocket `58765` chỉ dùng dự phòng (`agent-pilot service install` là tùy chọn). Hỗ trợ `--dry-run`, `--dir`, `--bin-dir`, `--no-path`, `--no-service`, `--no-skill`.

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
1. Chạy `npx -y github:ducconit/agent-pilot install` (tự động gỡ Gatekeeper và thêm `~/.agent-pilot/bin` vào PATH). Nếu không có `npx`, tải `agent-pilot-*-macos.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén vào thư mục tạm, chạy `xattr -dr com.apple.quarantine` rồi chạy `./install.sh`.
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

### Hướng Dẫn Theo Hệ Điều Hành & Cấu Hình MCP

| Hệ Điều Hành | Lệnh Cài Đặt Tự Động | Hướng Dẫn Chi Tiết |
| :--- | :--- | :--- |
| 🐧 **Linux / Ubuntu** | `./install.sh` | [Xem hướng dẫn Linux](/vi/bundles/README.ubuntu) |
| 🍎 **macOS** | `./install.sh` | [Xem hướng dẫn macOS](/vi/bundles/README.macos) |
| 🪟 **Windows** | `powershell -ExecutionPolicy Bypass -File .\install.ps1` | [Xem hướng dẫn Windows](/vi/bundles/README.windows) |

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
*(Chỉ thêm `"args": ["mcp", "--mode", "classic"]` nếu cần đầy đủ 68 tool `browser_*`.)*

---

## ⚠️ Tuyên Bố Miễn Trừ Trách Nhiệm & Vibe Coding

::: warning LƯU Ý QUAN TRỌNG TRƯỚC KHI VẬN HÀNH THỰC TẾ
Dự án được xây dựng **100% bằng Vibe Coding với Google Antigravity**. Hãy chạy trên profile Chrome cách ly (`--user-data-dir`) khi thử nghiệm tự động hóa. Cung cấp nguyên trạng ("AS IS"), không chịu trách nhiệm pháp lý hay thiệt hại phát sinh.
:::

<div style="text-align: center; margin: 3rem 0; color: var(--ap-text-muted); font-size: 0.85rem;">
  Phát triển với Google Antigravity • Giấy phép Apache License 2.0 • Tự chịu trách nhiệm khi sử dụng
</div>
