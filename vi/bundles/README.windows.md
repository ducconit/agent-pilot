# 🪟 Hướng Dẫn Cài Đặt Agent Pilot — Windows

> **Nền tảng:** Windows (`windows-amd64`) • **Phiên bản:** `v2.0.0` • **Giao vận chính:** Native Messaging Host (`HKCU`) + IPC (không mở port TCP, không cần Task Scheduler)

## 1. Cài Đặt Nhanh Tự Động

### Cách A — 1 Lệnh Cài Đặt Đa Nền Tảng (PowerShell)
```powershell
npx -y github:ducconit/agent-pilot install
```

### Cách B — Từ Gói Tải Về (`agent-pilot-*-windows.zip`)
```powershell
Expand-Archive -Path .\agent-pilot-*-windows.zip -DestinationPath .\agent-pilot
cd .\agent-pilot\agent-pilot-*-windows
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Script `install.ps1` tự động:
1. Cài `agent-pilot.exe` vào `%USERPROFILE%\.agent-pilot\bin\agent-pilot.exe`, gỡ chặn (`Unblock-File`) và thêm `bin\` vào User `PATH`.
2. Đồng bộ extension MV3 vào `%USERPROFILE%\.agent-pilot\extensions` (giữ nguyên `inbox\` và `artifacts\`).
3. Đăng ký **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) trong registry `HKCU` (chỉ fallback `service install` khi đăng ký lỗi).
4. Cài đặt Agent Skill `agent-pilot`.

## 2. Nạp Extension Vào Chrome
1. Mở Chrome → `chrome://extensions` → bật **Developer mode**.
2. Bấm **Load unpacked** → chọn `%USERPROFILE%\.agent-pilot\extensions`.
3. Ghim **Agent Pilot (📌)** lên thanh công cụ.

## 3. Kiểm Tra Kết Nối
```powershell
agent-pilot.exe --version
agent-pilot.exe native-host status
```
*(Khi Native IPC hoạt động, cổng `58765` chủ đích để trống và không cần Task Scheduler. Daemon WS dự phòng tùy chọn: `agent-pilot.exe service install`.)*

## 4. Cấu Hình MCP Server (`stdio` — Code Mode Mặc Định)

| AI Client | File cấu hình |
| :--- | :--- |
| **Google Antigravity** | `%USERPROFILE%\.gemini\config\mcp_config.json` |
| **Claude Desktop** | `%APPDATA%\Claude\claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot.exe mcp` |
| **Cursor** | `%USERPROFILE%\.cursor\mcp.json` |
| **Windsurf** | `%USERPROFILE%\.codeium\windsurf\mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "C:\\Users\\YOUR_USER\\.agent-pilot\\bin\\agent-pilot.exe",
      "args": ["mcp"]
    }
  }
}
```
*(Nhân đôi dấu `\\` hoặc dùng dấu `/` trong JSON. Chỉ thêm `"--mode", "classic"` nếu cần đủ 68 tool `browser_*`.)*

## 5. Cài Skill & Ví Dụ CLI
```powershell
npx skills add https://github.com/ducconit/agent-pilot -g --all
# Hoặc:
agent-pilot.exe skill install --force
agent-pilot.exe skill install --agy --force

# Ví dụ CLI nhanh
agent-pilot.exe open "http://127.0.0.1:3000" --settle --agent-name "QA-Win"
agent-pilot.exe snapshot --diff
agent-pilot.exe screenshot -o "$env:TEMP\check.webp" --format webp -i --title "Windows QA"
agent-pilot.exe extensions reload
```

## 6. Xử Lý Sự Cố Trên Windows
- **`running scripts is disabled`:** Luôn thêm `-ExecutionPolicy Bypass -File .\install.ps1`.
- **Lỗi escape đường dẫn JSON:** Dùng `\\` hoặc `/` trong file cấu hình MCP.
- **Chrome 137+ bỏ qua `--load-extension`:** Nạp thủ công qua `chrome://extensions`.
- **Daemon dự phòng tùy chọn:** `$env:AGENT_PILOT_TRANSPORT="ws"; agent-pilot.exe service install`.

Kho mã nguồn: https://github.com/ducconit/agent-pilot
