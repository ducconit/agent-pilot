# 🚀 Agent Pilot — Tài Liệu Gói Cài Đặt Theo Hệ Điều Hành (OS Bundles)

Mỗi gói phát hành (Release Bundle) của **Agent Pilot** được đóng gói riêng biệt cho từng hệ điều hành với **binary tĩnh (`CGO_ENABLED=0`)**, **script cài đặt tự động 1 lệnh** và **hướng dẫn cấu hình MCP Server / Background Service** chuyên biệt cho hệ điều hành đó:

## 📚 Chọn Tài Liệu Theo Hệ Điều Hành Của Bạn

| Hệ Điều Hành | Kiến Trúc | Tài Liệu Hướng Dẫn Chuyên Biệt | Script Cài Đặt Đi Kèm | Dịch Vụ Chạy Ngầm |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Ubuntu / Linux** | `linux-amd64` | [**Hướng Dẫn Cài Đặt Ubuntu / Linux**](/vi/bundles/README.ubuntu) | `install.sh` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) |
| 🍎 **macOS** | `darwin-arm64` (Apple Silicon M1-M4) | [**Hướng Dẫn Cài Đặt macOS**](/vi/bundles/README.macos) | `install.sh` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`) |
| 🪟 **Windows** | `windows-amd64` | [**Hướng Dẫn Cài Đặt Windows**](/vi/bundles/README.windows) | `install.ps1` | `Task Scheduler` (`AgentPilotBridge`) |

---

## 🤖 1 Prompt Tự Cài Đặt Bằng AI Agent (MCP Code Mode — Mặc Định)

Hoặc chạy trực tiếp trình cài đặt tự động đa nền tảng từ GitHub (không cần npm dependency):

```bash
npx -y github:ducconit/agent-pilot install
```

| OS / Arch | File Binary (tự thêm `PATH`) | Thư mục Extension (`Load unpacked`) | Dịch vụ nền | Agent Skill |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Linux (`linux-x64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `systemd --user` (`~/.config/systemd/user/agent-pilot.service`) | `~/.agents/skills/agent-pilot` |
| 🍎 **macOS (`darwin-arm64`)** | `~/.agent-pilot/bin/agent-pilot` | `~/.agent-pilot/extensions` | `launchd` (`~/Library/LaunchAgents/com.agentpilot.bridge.plist`, log `~/Library/Logs/agent-pilot.{log,err}`) | `~/.agents/skills/agent-pilot` |
| 🪟 **Windows (`win32-x64`)** | `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` | `%USERPROFILE%\.agent-pilot\extensions` | Task Scheduler (`AgentPilotBridge`) | `%USERPROFILE%\.agents\skills\agent-pilot` |

> **Lưu ý:** Dữ liệu người dùng (`inbox/`, `artifacts/`) trong `~/.agent-pilot` luôn được giữ nguyên khi nâng cấp. Việc thêm `PATH` là idempotent (`.bashrc`, `.zshrc`, `.profile`, `fish`, và Windows User `PATH`). Nếu chỉ dùng **1 IDE MCP duy nhất**, bạn có thể thêm `--no-service` vì `agent-pilot mcp` tự bật Embedded Bridge khi cổng `58765` trống. Hỗ trợ `--dry-run`, `--dir <path>`, `--bin-dir <path>`, `--no-path`, `--no-service`, `--no-skill`.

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

---

## 📦 Cấu Trúc Của Mỗi Gói Bundle

Khi chạy `npm run pack:bundle` (hoặc `npm run pack:bundle:ubuntu`, `npm run pack:bundle:macos`, `npm run pack:bundle:windows`), hệ thống tạo ra 3 gói `.zip` tại `dist/bundles/` với cấu trúc:

```text
agent-pilot-v1.7.0-<os>/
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
Apache-2.0 License · Tác giả **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot
