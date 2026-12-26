# 🍎 Hướng Dẫn Cài Đặt Agent Pilot — macOS

> **Nền tảng:** macOS Apple Silicon (`darwin-arm64`) • **Phiên bản:** `v2.0.0` • **Giao vận chính:** Native Messaging IPC (`~/.agent-pilot/bridge.sock`, không mở port TCP, không cần `launchd`)

## 1. Cài Đặt Nhanh Tự Động

### Cách A — 1 Lệnh Cài Đặt Đa Nền Tảng
```bash
npx -y github:ducconit/agent-pilot install
```

### Cách B — Từ Gói Tải Về (`agent-pilot-*-macos.zip`)
```bash
unzip agent-pilot-*-macos.zip
cd agent-pilot-*-macos
xattr -dr com.apple.quarantine .
chmod +x install.sh
./install.sh
```

Script `install.sh` tự động:
1. Gỡ cờ cách ly Gatekeeper (`xattr -cr`).
2. Cài binary tĩnh vào `~/.agent-pilot/bin/agent-pilot` và thêm vào `PATH` (`.zshrc` / `.bashrc` / `.profile` / `fish`).
3. Đồng bộ extension MV3 vào `~/.agent-pilot/extensions` (giữ nguyên `inbox/` và `artifacts/`).
4. Đăng ký **Chrome Native Messaging Host** (`com.ducconit.agent_pilot`) cho Chrome / Chromium / Brave / Edge (chỉ fallback `service install` khi đăng ký lỗi).
5. Cài đặt Agent Skill `agent-pilot`.

## 2. Nạp Extension Vào Chrome
1. Mở Chrome → `chrome://extensions` → bật **Developer mode**.
2. Bấm **Load unpacked** → chọn `~/.agent-pilot/extensions`.
3. Ghim **Agent Pilot (📌)** lên thanh công cụ.

## 3. Kiểm Tra Kết Nối
```bash
agent-pilot --version
agent-pilot native-host status
```
*(Khi Native IPC hoạt động, cổng `58765` chủ đích để trống và không cần `launchd`. Daemon WS dự phòng tùy chọn: `agent-pilot service install`.)*

## 4. Cấu Hình MCP Server (`stdio` — Code Mode Mặc Định)

| AI Client | File cấu hình |
| :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` |
| **Claude Desktop** | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| **Claude Code** | `claude mcp add agent-pilot -- agent-pilot mcp` |
| **Cursor** | `~/.cursor/mcp.json` |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` |

```json
{
  "mcpServers": {
    "agent-pilot": {
      "command": "/Users/YOUR_USER/.agent-pilot/bin/agent-pilot",
      "args": ["mcp"]
    }
  }
}
```
*(Luôn dùng đường dẫn tuyệt đối vì ứng dụng GUI từ Finder/Dock có thể không kế thừa `PATH` shell. Chỉ thêm `"--mode", "classic"` nếu cần đủ 68 tool `browser_*`.)*

## 5. Cài Skill & Ví Dụ CLI
```bash
npx skills add https://github.com/ducconit/agent-pilot -g --all
# Hoặc:
agent-pilot skill install --force
agent-pilot skill install --agy --force

# Ví dụ CLI nhanh
agent-pilot open "http://127.0.0.1:3000" --settle --agent-name "QA-macOS"
agent-pilot snapshot --diff
agent-pilot screenshot -o /tmp/check.webp --format webp -i --title "macOS QA"
agent-pilot extensions reload
```

## 6. Xử Lý Sự Cố Trên macOS
- **"cannot be opened because the developer cannot be verified":** Chạy `xattr -dr com.apple.quarantine ~/.agent-pilot`.
- **`spawn agent-pilot ENOENT`:** Dùng đường dẫn đầy đủ `/Users/YOUR_USER/.agent-pilot/bin/agent-pilot` trong cấu hình MCP.
- **Đường dẫn socket >96 byte:** Tự động hash sang thư mục tạm riêng tư (`ap-*.sock`).
- **Chrome 137+ bỏ qua `--load-extension`:** Nạp thủ công qua `chrome://extensions`.
- **Daemon dự phòng tùy chọn:** `AGENT_PILOT_TRANSPORT=ws agent-pilot service install`.

Kho mã nguồn: https://github.com/ducconit/agent-pilot
