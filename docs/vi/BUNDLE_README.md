# 🚀 Agent Pilot — Hướng Dẫn Gói Cài Đặt Theo Hệ Điều Hành

Mỗi bản phát hành chính thức của **Agent Pilot** được đóng gói riêng cho từng nền tảng với **binary tĩnh (`CGO_ENABLED=0`)**, **script cài đặt 1 bước** và kết nối mặc định **Hybrid Native Messaging IPC** (không mở port TCP, không cần daemon `systemd`/`launchd`).

## 📚 Hướng Dẫn Theo Nền Tảng

| Hệ Điều Hành | Kiến Trúc | Hướng Dẫn Cài Đặt | Script Cài Đặt | Giao Vận Chính |
| :--- | :--- | :--- | :--- | :--- |
| 🐧 **Ubuntu / Linux** | `linux-amd64` | [**Hướng dẫn Ubuntu / Linux**](bundles/README.ubuntu) | `install.sh` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) |
| 🍎 **macOS** | `darwin-arm64` (Apple Silicon M1-M4) | [**Hướng dẫn macOS**](bundles/README.macos) | `install.sh` | Native Messaging IPC (`~/.agent-pilot/bridge.sock`) |
| 🪟 **Windows** | `windows-amd64` | [**Hướng dẫn Windows**](bundles/README.windows) | `install.ps1` | Native Messaging Host (HKCU) + IPC |

---

## ⚡ 1 Lệnh Cài Đặt Tự Động Đa Nền Tảng

```bash
npx -y github:ducconit/agent-pilot install
```

Không npm dependency — kiểm tra SHA-256, gỡ Gatekeeper macOS, cài vào `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` trên Windows), thêm `bin/` vào `PATH`, đăng ký Native Messaging Host `com.ducconit.agent_pilot`, cài skill và in đường dẫn `extensions/` + cấu hình MCP Code Mode không mở port.

> **Lưu ý:** Thư mục dữ liệu (`inbox/`, `artifacts/`) được giữ nguyên khi nâng cấp. WebSocket `58765` luôn sẵn sàng làm kênh dự phòng tự động (`agent-pilot service install` là tùy chọn).

---

## 🤖 1 Prompt Tự Cài Đặt Bằng AI Agent (MCP Code Mode — Mặc Định)

**🐧 Linux / Ubuntu (`linux-x64`):**
```text
Hãy tự cài đặt Agent Pilot trên Linux/Ubuntu và cấu hình MCP (Code Mode mặc định, Native IPC không mở port):
1. Chạy `npx -y github:ducconit/agent-pilot install` (hoặc tải `agent-pilot-*-linux.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, giải nén tạm và chạy `./install.sh`).
2. Kiểm tra `~/.agent-pilot/bin/agent-pilot --version` và `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Cập nhật MCP client (`mcpServers["agent-pilot"]`, ví dụ `~/.gemini/config/mcp_config.json`) với `"command": "<đường dẫn tuyệt đối ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Kiểm tra qua stdio xác nhận `agent-pilot mcp` expose đúng `pilot_search` và `pilot_execute`.
5. In `~/.agent-pilot/extensions` để tôi nạp unpacked trong `chrome://extensions`.
```

**🍎 macOS (`darwin-arm64`):**
```text
Hãy tự cài đặt Agent Pilot trên macOS và cấu hình MCP (Code Mode mặc định, Native IPC không mở port):
1. Chạy `npx -y github:ducconit/agent-pilot install` (hoặc tải `agent-pilot-*-macos.zip` từ https://github.com/ducconit/agent-pilot/releases/latest, chạy `xattr -dr com.apple.quarantine`, rồi `./install.sh`).
2. Kiểm tra `~/.agent-pilot/bin/agent-pilot --version` và `~/.agent-pilot/bin/agent-pilot native-host status`.
3. Cập nhật MCP client (`mcpServers["agent-pilot"]`) với `"command": "<đường dẫn tuyệt đối ~/.agent-pilot/bin/agent-pilot>"`, `"args": ["mcp"]`.
4. Kiểm tra qua stdio xác nhận `agent-pilot mcp` expose đúng `pilot_search` và `pilot_execute`.
5. In `~/.agent-pilot/extensions` để tôi nạp unpacked trong `chrome://extensions`.
```

**🪟 Windows (`win32-x64`, PowerShell):**
```text
Hãy tự cài đặt Agent Pilot trên Windows (PowerShell) và cấu hình MCP (Code Mode mặc định, Native IPC không mở port):
1. Chạy `npx -y github:ducconit/agent-pilot install` (hoặc tải `agent-pilot-*-windows.zip` từ https://github.com/ducconit/agent-pilot/releases/latest và chạy `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
2. Kiểm tra `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" --version` và `& "$env:USERPROFILE\.agent-pilot\bin\agent-pilot.exe" native-host status`.
3. Cập nhật MCP client (`mcpServers["agent-pilot"]`) với `"command": "<đường dẫn tuyệt đối đã escape \\ tới %USERPROFILE%\\.agent-pilot\\bin\\agent-pilot.exe>"`, `"args": ["mcp"]`.
4. Kiểm tra qua stdio xác nhận `agent-pilot.exe mcp` expose đúng `pilot_search` và `pilot_execute`.
5. In `%USERPROFILE%\.agent-pilot\extensions` để tôi nạp unpacked trong `chrome://extensions`.
```

---

## 📦 Cấu Trúc Gói Bundle

```text
agent-pilot-v2.0.0-<os>/
├── extensions/            Chrome Extension (Manifest V3) — Load unpacked
├── install.sh / .ps1      Script cài đặt 1 bước (đăng ký Native Messaging Host)
├── skills/agent-pilot/    Agent Skill + scripts/agent-pilot(.exe)
└── README.md              Hướng dẫn chi tiết cho từng hệ điều hành
```

## 🛠️ Tự Đóng Gói Từ Mã Nguồn

```bash
npm run pack:bundle          # tất cả hệ điều hành
npm run pack:bundle:ubuntu   # linux-amd64
npm run pack:bundle:macos    # darwin-arm64
npm run pack:bundle:windows  # windows-amd64
```

Apache-2.0 License · Duy trì bởi **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot
