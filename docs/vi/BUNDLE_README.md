# 🚀 Agent Pilot — Tài Liệu Gói Cài Đặt Theo Hệ Điều Hành (OS Bundles)

Mỗi gói phát hành (Release Bundle) của **Agent Pilot** được đóng gói riêng biệt cho từng hệ điều hành với **binary tĩnh (`CGO_ENABLED=0`)**, **script cài đặt tự động 1 lệnh** và **hướng dẫn cấu hình MCP Server / Background Service** chuyên biệt cho hệ điều hành đó:

## 📚 Chọn Tài Liệu Theo Hệ Điều Hành Của Bạn

| Hệ Điều Hành | Kiến Trúc | Tài Liệu Hướng Dẫn Chuyên Biệt | Script Cài Đặt Đi Kèm | Dịch Vụ Chạy Ngầm |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Ubuntu / Linux** | `linux-amd64` | [**Hướng Dẫn Cài Đặt Ubuntu / Linux**](/vi/bundles/README.ubuntu) | `install.sh` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) |
| 🍎 **macOS** | `darwin-arm64` (Apple Silicon M1-M4) | [**Hướng Dẫn Cài Đặt macOS**](/vi/bundles/README.macos) | `install.sh` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`) |
| 🪟 **Windows** | `windows-amd64` | [**Hướng Dẫn Cài Đặt Windows**](/vi/bundles/README.windows) | `install.ps1` | `Task Scheduler` (`AgentPilotBridge`) |

---

## 🤖 1 Prompt Tự Cài Đặt Bằng AI Agent (MCP Code Mode — Khuyên Dùng)

Hoặc chạy trực tiếp trình cài đặt tự động đa nền tảng từ GitHub (không cần npm dependency):

```bash
npx -y github:ducconit/agent-pilot install
```

Copy đúng prompt theo hệ điều hành của bạn gửi cho AI coding agent (**Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Codex** — hỗ trợ tốt cả tiếng Việt lẫn đa ngôn ngữ):

**🐧 Linux / Ubuntu (`linux-amd64`):**
```text
Hãy tự cài đặt Agent Pilot trên Linux/Ubuntu và cấu hình sẵn MCP Code Mode (`--mode code`):
1. Tải bản mới nhất `agent-pilot-*-linux.zip` từ https://github.com/ducconit/agent-pilot/releases/latest và giải nén vào thư mục cố định (`~/agent-pilot`).
2. Chạy `./install.sh` trong thư mục vừa giải nén (không dùng sudo nếu không bắt buộc).
3. Kiểm tra `agent-pilot --version`, `agent-pilot service status` và `curl -sS http://127.0.0.1:58765/health`.
4. Chạy `agent-pilot skill install --force` để cài skill `agent-pilot`.
5. Cập nhật cấu hình MCP client của tôi (`mcpServers["agent-pilot"]`, ví dụ `~/.gemini/config/mcp_config.json`, Claude Desktop hoặc Cursor) với `"command": "<đường dẫn đầy đủ tới agent-pilot>"`, `"args": ["mcp", "--mode", "code"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
6. Kiểm tra qua stdio xác nhận `agent-pilot mcp --mode code` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
7. In ra đường dẫn tuyệt đối của thư mục `extensions/` để tôi mở `chrome://extensions` và bấm Load unpacked.
```

**🍎 macOS (Apple Silicon `darwin-arm64`):**
```text
Hãy tự cài đặt Agent Pilot trên macOS và cấu hình sẵn MCP Code Mode (`--mode code`):
1. Tải bản mới nhất `agent-pilot-*-macos.zip` từ https://github.com/ducconit/agent-pilot/releases/latest và giải nén vào thư mục cố định (`~/agent-pilot`).
2. Gỡ cờ Gatekeeper quarantine trước khi chạy: `xattr -dr com.apple.quarantine ~/agent-pilot`.
3. Chạy `./install.sh` để cài binary và đăng ký dịch vụ chạy ngầm `launchd`.
4. Kiểm tra `agent-pilot --version`, `agent-pilot service status` và `curl -sS http://127.0.0.1:58765/health`.
5. Chạy `agent-pilot skill install --force`.
6. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`) dùng đường dẫn tuyệt đối tới binary (ví dụ `~/.local/bin/agent-pilot`), `"args": ["mcp", "--mode", "code"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
7. Kiểm tra qua stdio xác nhận `agent-pilot mcp --mode code` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
8. In ra đường dẫn tuyệt đối của thư mục `extensions/` để tôi nạp unpacked trong `chrome://extensions`.
```

**🪟 Windows (`windows-amd64`, PowerShell):**
```text
Hãy tự cài đặt Agent Pilot trên Windows (PowerShell) và cấu hình sẵn MCP Code Mode (`--mode code`):
1. Tải bản mới nhất `agent-pilot-*-windows.zip` từ https://github.com/ducconit/agent-pilot/releases/latest và giải nén vào `%LOCALAPPDATA%\AgentPilot`.
2. Chạy `powershell -ExecutionPolicy Bypass -File .\install.ps1` trong thư mục vừa giải nén để cài `agent-pilot.exe` và đăng ký tác vụ nền `AgentPilotBridge`.
3. Kiểm tra `agent-pilot.exe --version`, `agent-pilot.exe service status` và `Invoke-RestMethod http://127.0.0.1:58765/health`.
4. Chạy `agent-pilot.exe skill install --force`.
5. Cập nhật cấu hình MCP client (`mcpServers["agent-pilot"]`) với đường dẫn đầy đủ tới `agent-pilot.exe`, `"args": ["mcp", "--mode", "code"]`, `"env": { "AGENT_PILOT_PORT": "58765" }`.
6. Kiểm tra qua stdio xác nhận `agent-pilot.exe mcp --mode code` trả đúng 2 tool: `pilot_search` và `pilot_execute`.
7. In ra đường dẫn đầy đủ của thư mục `extensions\` để tôi nạp unpacked trong `chrome://extensions`.
```

---

## 📦 Cấu Trúc Của Mỗi Gói Bundle

Khi chạy `npm run pack:bundle` (hoặc `npm run pack:bundle:ubuntu`, `npm run pack:bundle:macos`, `npm run pack:bundle:windows`), hệ thống tạo ra 3 gói `.zip` tại `dist/bundles/` với cấu trúc:

```text
agent-pilot-v1.4.0-<os>/
├── extensions/            Chrome Extension (Manifest V3) — nạp trực tiếp vào Chrome (Load unpacked)
├── install.sh / .ps1      Script cài đặt 1 lệnh theo đúng hệ điều hành
├── skills/agent-pilot/    Agent Skill + scripts/agent-pilot(.exe) native CLI/MCP
└── README.md              Bản hướng dẫn đã được biên dịch riêng cho hệ điều hành tương ứng
```

---

## 🛠️ Lệnh Đóng Gói Từng Bản Từ Mã Nguồn

```bash
# Đóng gói toàn bộ 3 hệ điều hành (linux, macos, windows):
npm run pack:bundle

# Hoặc đóng gói riêng từng bản theo hệ điều hành:
npm run pack:bundle:ubuntu    # Chỉ đóng gói bản Ubuntu/Linux (linux-amd64)
npm run pack:bundle:macos     # Chỉ đóng gói bản macOS (darwin-arm64)
npm run pack:bundle:windows   # Chỉ đóng gói bản Windows (windows-amd64)
```

---
MIT License · Tác giả **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot
