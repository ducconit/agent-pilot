#!/usr/bin/env bash
# Agent Pilot — Ubuntu / Linux One-Step Installer
# Cài đặt thống nhất vào ~/.agent-pilot/{bin,extensions}, thêm ~/.agent-pilot/bin vào PATH,
# đăng ký Chrome Native Messaging Host (IPC không cần port hay systemd) và cài Agent Skill.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BINARY_SRC="${SCRIPT_DIR}/skills/agent-pilot/scripts/agent-pilot"
INSTALL_ROOT="${HOME}/.agent-pilot"
INSTALL_DIR="${INSTALL_ROOT}/bin"
BINARY_DST="${INSTALL_DIR}/agent-pilot"
EXTENSIONS_SRC="${SCRIPT_DIR}/extensions"
EXTENSIONS_DST="${INSTALL_ROOT}/extensions"

echo "=================================================================="
echo "🐧 AGENT PILOT — CÀI ĐẶT CHO UBUNTU / LINUX"
echo "=================================================================="

if [[ ! -f "${BINARY_SRC}" ]]; then
  echo "❌ Không tìm thấy tệp thực thi: ${BINARY_SRC}" >&2
  exit 1
fi

mkdir -p "${INSTALL_DIR}"
chmod +x "${BINARY_SRC}"
cp -f "${BINARY_SRC}" "${BINARY_DST}"
chmod 0755 "${BINARY_DST}"
echo "✅ Đã cài đặt binary vào: ${BINARY_DST}"

# Đồng bộ thư mục extensions vào ~/.agent-pilot/extensions (giữ nguyên inbox/ và artifacts/)
if [[ -d "${EXTENSIONS_SRC}" ]]; then
  src_real="$(cd "${EXTENSIONS_SRC}" && pwd -P)"
  dst_real=""
  [[ -d "${EXTENSIONS_DST}" ]] && dst_real="$(cd "${EXTENSIONS_DST}" && pwd -P)"
  if [[ "${src_real}" != "${dst_real}" ]]; then
    rm -rf "${EXTENSIONS_DST}"
    cp -R "${EXTENSIONS_SRC}" "${EXTENSIONS_DST}"
  fi
  echo "✅ Đã cài đặt extension vào: ${EXTENSIONS_DST}"
fi

# Thêm ~/.agent-pilot/bin vào PATH một cách idempotent
add_to_path_file() {
  local rc_file="$1"
  local line='export PATH="$HOME/.agent-pilot/bin:$PATH"'
  if [[ -f "${rc_file}" ]] && (grep -qF '.agent-pilot/bin' "${rc_file}"); then
    return 0
  fi
  printf '\n# Agent Pilot\n%s\n' "${line}" >> "${rc_file}"
  echo "✅ Đã thêm \$HOME/.agent-pilot/bin vào PATH trong: ${rc_file}"
}

primary_rc="${HOME}/.bashrc"
[[ "$(basename "${SHELL:-}")" == "zsh" ]] && primary_rc="${HOME}/.zshrc"
add_to_path_file "${primary_rc}"
for rc in "${HOME}/.bashrc" "${HOME}/.zshrc" "${HOME}/.profile"; do
  if [[ -f "${rc}" && "${rc}" != "${primary_rc}" ]]; then
    add_to_path_file "${rc}"
  fi
done
if [[ -d "${HOME}/.config/fish" || -f "${HOME}/.config/fish/config.fish" ]]; then
  mkdir -p "${HOME}/.config/fish"
  if [[ ! -f "${HOME}/.config/fish/config.fish" ]] || ! grep -qF '.agent-pilot/bin' "${HOME}/.config/fish/config.fish"; then
    printf '\n# Agent Pilot\nfish_add_path -p "$HOME/.agent-pilot/bin"\n' >> "${HOME}/.config/fish/config.fish"
    echo "✅ Đã thêm \$HOME/.agent-pilot/bin vào PATH trong: ${HOME}/.config/fish/config.fish"
  fi
fi

# Đăng ký Chrome Native Messaging Host (kết nối IPC không cần mở TCP port hay systemd)
echo "→ Đang đăng ký Native Messaging Host (IPC không cần port)..."
if ! "${BINARY_DST}" native-host install --binary "${BINARY_DST}"; then
  echo "⚠️ Không thể đăng ký Native Messaging Host tự động. Fallback sang WebSocket port 58765."
  echo "   Nếu cần chạy daemon nền: ${BINARY_DST} service install"
fi

# Cài đặt Agent Skill
echo "→ Đang cài đặt Agent Skill..."
"${BINARY_DST}" skill install --force || true
"${BINARY_DST}" skill install --agy --force || true

echo ""
echo "=================================================================="
echo "🎉 HOÀN TẤT CÀI ĐẶT AGENT PILOT TRÊN UBUNTU / LINUX!"
echo "=================================================================="
echo "1. Mở Google Chrome -> chrome://extensions -> bật Developer mode"
echo "   -> bấm 'Load unpacked' và chọn thư mục: ${EXTENSIONS_DST}"
echo ""
echo "2. Thêm cấu hình MCP Server sau vào AI Agent của bạn"
echo "   (Antigravity: ~/.gemini/config/mcp_config.json | Claude: ~/.config/Claude/claude_desktop_config.json | Cursor: ~/.cursor/mcp.json):"
echo ""
cat <<EOF
{
  "mcpServers": {
    "agent-pilot": {
      "command": "${BINARY_DST}",
      "args": ["mcp"]
    }
  }
}
EOF
echo "=================================================================="
