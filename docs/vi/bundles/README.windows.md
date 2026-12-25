# 🪟 Agent Pilot — Hướng Dẫn Cài Đặt Trên Windows

Gói cài đặt chuyên biệt dành cho **Windows 10 / Windows 11 (x86_64 / amd64)**, tích hợp sẵn Chrome Extension, MCP Server tĩnh và Agent Skill:

```text
agent-pilot-v1.5.2-windows\
├── extensions\            Chrome Extension (Manifest V3) — nạp trực tiếp vào Chrome/Edge/Brave
├── install.ps1            Script PowerShell cài đặt tự động 1 lệnh cho Windows
├── skills\agent-pilot\    Agent Skill + scripts\agent-pilot.exe native binary
└── README.md              Tài liệu hướng dẫn cho Windows
```

## Yêu cầu hệ thống
- **Hệ điều hành**: Windows 10 / Windows 11 (amd64)
- **Trình duyệt**: Google Chrome 116+, Microsoft Edge hoặc Brave (hỗ trợ Side Panel API)
- **Phụ thuộc**: Không cần cài Node.js hay Go (`skills\agent-pilot\scripts\agent-pilot.exe` chạy độc lập, không cần quyền Administrator)

---

## ⚡ Cài đặt nhanh 1 lệnh (Khuyên dùng)

Qua `npx` từ GitHub (tự tải, kiểm tra SHA-256, cài thống nhất vào `%USERPROFILE%\.agent-pilot` và thêm `%USERPROFILE%\.agent-pilot\bin` vào User `PATH`):

```powershell
npx -y github:ducconit/agent-pilot install
```

Hoặc mở **PowerShell** tại thư mục gói bundle vừa giải nén và chạy:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Script `install.ps1` sẽ tự động:
1. Gỡ chặn SmartScreen (`Unblock-File`) cho tệp thực thi tải từ Internet.
2. Sao chép `agent-pilot.exe` vào `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe` và đồng bộ extension vào `%USERPROFILE%\.agent-pilot\extensions` (giữ nguyên `inbox\` và `artifacts\`).
3. Thêm `%USERPROFILE%\.agent-pilot\bin` vào biến môi trường `PATH` của User (không cần quyền Admin).
4. Đăng ký và khởi chạy tác vụ chạy ngầm trong **Windows Task Scheduler** (`AgentPilotBridge`).
5. Cài đặt Agent Skill vào `%USERPROFILE%\.agents\skills\agent-pilot` và `%USERPROFILE%\.gemini\config\skills\agent-pilot` (Antigravity).
6. In ra đoạn cấu hình JSON MCP với đường dẫn `C:\\Users\\...` đã được escape chuẩn cho Windows.

Binary native cũng có sẵn tại `skills\agent-pilot\scripts\agent-pilot.exe`; skill
installer tự sao chép nó vào skill đã cài để agent có thể gọi khi GUI IDE không
truyền đúng `PATH`.

---

## 🛠️ Hoặc Cài Đặt Thủ Công Từng Bước

### Bước 1: Nạp Chrome / Edge Extension
1. Mở Google Chrome truy cập `chrome://extensions` (hoặc Microsoft Edge tại `edge://extensions`).
2. Bật công tắc **Developer mode** (Chế độ dành cho nhà phát triển).
3. Nhấn **Load unpacked** (Tải tiện ích đã giải nén) → chọn thư mục `%USERPROFILE%\.agent-pilot\extensions` (hoặc `extensions` bên trong gói này).
4. Ghim biểu tượng **Agent Pilot (📌)** lên thanh công cụ và nhấp vào biểu tượng để mở Side Panel (hoặc tự cấu hình phím tắt tại `chrome://extensions/shortcuts`).

### Bước 2: Cài Đặt `agent-pilot.exe` & Background Service (Task Scheduler)
Chạy trong **PowerShell**:
```powershell
# 1. Gỡ khóa SmartScreen (nếu tải file zip từ trình duyệt)
Unblock-File -Path .\skills\agent-pilot\scripts\agent-pilot.exe

# 2. Tạo thư mục cài đặt thống nhất trong %USERPROFILE%\.agent-pilot\bin
$installDir = "$env:USERPROFILE\.agent-pilot\bin"
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Copy-Item .\skills\agent-pilot\scripts\agent-pilot.exe -Destination "$installDir\agent-pilot.exe" -Force

# 3. Đăng ký và chạy dịch vụ nền qua Windows Task Scheduler
& "$installDir\agent-pilot.exe" service install
& "$installDir\agent-pilot.exe" service status
```

Quản lý dịch vụ nền trên Windows:
```powershell
agent-pilot.exe service status     # hoặc: schtasks /Query /TN AgentPilotBridge
agent-pilot.exe service restart    # Khởi động lại Task
agent-pilot.exe service stop       # Dừng Task
agent-pilot.exe service uninstall  # Xóa Task AgentPilotBridge khỏi Task Scheduler
```

---

## 🤖 Cấu Hình MCP Server Trên Windows

Thêm cấu hình dưới đây vào tệp cấu hình MCP của AI Agent bạn đang sử dụng.

> ⚠️ **Lưu ý cú pháp JSON trên Windows**: Trong file `.json`, dấu gạch chéo ngược `\` trong đường dẫn Windows **bắt buộc phải viết kép thành `\\`** (ví dụ `C:\\Users\\...\\agent-pilot.exe`). Sử dụng đường dẫn tuyệt đối giúp Claude Desktop, Cursor và Antigravity luôn gọi được MCP Server ngay cả khi bạn chưa khởi động lại máy sau khi sửa `PATH`.

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "C:\\Users\\<TenUserCuaBan>\\.agent-pilot\\bin\\agent-pilot.exe",
      "args": ["mcp", "--mode", "code"]
    }
  }
}
```
*(Khuyến nghị: **MCP Code Mode** `--mode code` chỉ expose 2 tool thuần Go trong sandbox, giảm 96.9% dung lượng schema. Chỉ bỏ `"--mode", "code"` nếu cần Classic 68 tool.)*

### Đường dẫn file cấu hình MCP trên Windows:
| AI Coding Agent | Đường dẫn file cấu hình trên Windows |
| :--- | :--- |
| **Google Antigravity** | `%USERPROFILE%\.gemini\config\mcp_config.json` (`C:\Users\<User>\.gemini\config\mcp_config.json`) |
| **Claude Desktop** | `%APPDATA%\Claude\claude_desktop_config.json` (`C:\Users\<User>\AppData\Roaming\Claude\claude_desktop_config.json`) |
| **Claude Code CLI** | `%USERPROFILE%\.claude.json` |
| **Cursor IDE** | `%USERPROFILE%\.cursor\mcp.json` (hoặc *Cursor Settings → MCP → Add Server*) |
| **OpenCode / Codex** | `%USERPROFILE%\.config\opencode\opencode.json` / `%USERPROFILE%\.codex\config.toml` |

Kiểm tra kết nối từ PowerShell:
```powershell
Invoke-RestMethod http://127.0.0.1:58765/health
agent-pilot.exe tabs
```

---

## 📦 Cài Đặt Agent Skill Cho AI Coding Assistant
```powershell
agent-pilot.exe skill install --force          # %USERPROFILE%\.agents\skills\agent-pilot
agent-pilot.exe skill install --agy --force    # %USERPROFILE%\.gemini\config\skills\agent-pilot
```

---

## 🧪 Lệnh CLI & Batch Automation Thường Dùng (PowerShell / CMD)
```powershell
agent-pilot.exe open "https://example.com" --active
agent-pilot.exe snapshot
agent-pilot.exe click "#login-button"
agent-pilot.exe type "#username" "testuser" --enter
agent-pilot.exe screenshot -o page.png --mode visible
agent-pilot.exe batch flow.json
agent-pilot.exe close
```

---

## 🔧 Xử Lý Sự Cố Thường Gặp Trên Windows
| Vấn đề | Nguyên nhân & Cách xử lý trên Windows |
| :--- | :--- |
| Windows Defender SmartScreen cảnh báo *"Windows protected your PC"* | Bấm **More info (Thêm thông tin)** → **Run anyway**, hoặc chạy lệnh PowerShell: `Unblock-File .\skills\agent-pilot\scripts\agent-pilot.exe`. |
| PowerShell báo *"cannot be loaded because running scripts is disabled"* | Chạy kèm cờ bypass: `powershell -ExecutionPolicy Bypass -File .\install.ps1`. |
| Lỗi JSON cú pháp khi thêm vào `mcp_config.json` | Kiểm tra lại dấu `\` trong đường dẫn `C:\Users\...` — phải viết thành `C:\\Users\\...` trong JSON. |
| Đổi cổng mặc định `58765` | Đặt biến môi trường trong PowerShell: `$env:AGENT_PILOT_PORT="58765"`. |
| `Another debugger is already attached` | Đóng cửa sổ DevTools (`F12`) trên tab đang điều khiển rồi thử lại. |

---
Apache-2.0 License · Tác giả **DNT** ([@ducconit](https://github.com/ducconit)) · https://github.com/ducconit/agent-pilot-extension
