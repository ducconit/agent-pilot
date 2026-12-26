# 🛠️ Hướng Dẫn Lập Trình Viên: Luồng Hoạt Động & Đóng Góp

Tài liệu kỹ thuật và quy trình đóng góp cho **Agent Pilot** (`v2.0.0`).

::: tip Tài Liệu Chung & Báo Lỗi
- Hướng dẫn cài đặt và tính năng: [Hướng dẫn sử dụng](/vi/USAGE_GUIDE) và [Prompt Mẫu](/vi/PROMPT_RECIPES).
- Báo lỗi hoặc đề xuất: [Hỗ trợ cộng đồng](/vi/COMMUNITY_SUPPORT).
:::

---

## 1. 🔄 Luồng Vận Hành Đầu-Cuối

```mermaid
sequenceDiagram
    autonumber
    participant Agent as "AI Agent\n(Skills+CLI hoặc MCP Code Mode)"
    participant Host as "Go Native Host / Bridge\n(~/.agent-pilot/bridge.sock)"
    participant SW as "Extension Service Worker\n(Manifest V3)"
    participant Page as "Tab trình duyệt đích\n(DOM / CDP Engine)"

    Agent->>Host: "1. Gửi lệnh (pilot_execute / batch / CLI)"
    Host->>Host: "2. Kiểm tra UID socket, định tuyến agentId & auth"
    Host->>SW: "3. Gửi khung Native Messaging 4B LE (hoặc WS fallback)"
    SW->>Page: "4. Thực thi DOM synthetic hoặc CDP + MutationObserver settle"
    Page-->>SW: "5. Trả sticky-ref snapshot/delta, media hoặc telemetry"
    SW->>SW: "6. Lọc secret (tầng JS, 13 regex + 23 key)"
    SW-->>Host: "7. Truyền phản hồi chia chunk (<= 48 MiB)"
    Host->>Host: "8. Lọc secret (tầng Go SanitizeData)"
    Host-->>Agent: "9. Trả dữ liệu gọn cho AI context"
```

---

## 2. 🧩 Phân Tách Trách Nhiệm Thành Phần

```mermaid
flowchart TB
    subgraph AI["Tầng AI & CLI"]
        A1["Lệnh CLI (cli/cli/)"]
        A2["Pure-Go MCP Code Mode & Classic (cli/mcp/)"]
        A3["Thư mục Skill nhúng (skills/agent-pilot/)"]
    end

    subgraph Host["Tầng Go Host & Giao Vận"]
        H1["Native Messaging Host (cli/nativehost/)"]
        H2["Unix IPC Socket & WS Bridge (cli/bridge/)"]
        H3["DevTools Runtime nhúng (devtools/)"]
        H4["Feedback Store & OS Daemon tùy chọn (cli/feedback/, cli/service/)"]
    end

    subgraph Ext["Chrome Extension MV3 (extensions/)"]
        E1["SW Coordinator & Allowlist (background.js)"]
        E2["Transport & Tab Manager\n(bridge-transport.js, tab-manager.js)"]
        E3["CDP Barrel & Handlers\n(cdp-*.js, agent-handlers/*.js)"]
        E4["Batch, Recorder & Replay\n(batch-*.js, flow-recorder.js, flow-replay.js)"]
        E5["Content Scripts & Side Panel\n(cursor-*.js, dom-inspector.js, sidepanel/)"]
    end

    AI --> Host
    Host <--> Ext
```

---

## 3. 📂 Cấu Trúc Kho Mã Nguồn

| Đường dẫn | Vai trò |
| :--- | :--- |
| `cli/cmd/agent-pilot/` | Điểm vào binary Go chính |
| `cli/cli/` | Lệnh Cobra CLI (`open`, `click`, `drag`, `screenshot`, `native-host`, `devtools`, `mcp`, `batch`,...) |
| `cli/nativehost/` | Đóng khung Chrome Native Messaging (`4B LE` + `AP_NATIVE_CHUNK`), vòng lặp Master/Relay, đăng ký manifest/registry OS |
| `cli/bridge/` | Unix IPC socket (`ipc.go`, `ipc_lock_*.go`), HTTP/WS fallback (`server.go`, `api.go`, `connections.go`), dispatch, khóa đường dẫn, `sanitize.go` |
| `cli/mcp/` | Registry Classic 68 tool (`tools.go`), Code Mode `grafana/sobek` thuần Go (`codemode_*.go`), xuất schema MCP |
| `cli/config/` | Hằng số cấu hình, `CanonicalBridgeSocketPath()`, đọc biến môi trường |
| `cli/devtools/`, `cli/feedback/`, `cli/service/`, `cli/skill/` | Giải nén runtime nhúng, hộp thư feedback long-poll, daemon tùy chọn, cài skill |
| `extensions/` | Chrome MV3 extension: `background.js`, module `background/*.js`, `content/*.js`, `sidepanel.*` |
| `devtools/` | Runtime Node.js nhúng (`puppeteer-core`, `lighthouse`, `video.mjs`, `heap-analysis.mjs`, `traces.mjs`, `artifacts.mjs`) |
| `skills/agent-pilot/` | Nguồn chuẩn skill được nhúng trực tiếp qua `embed.go` |
| `scripts/` | Build, lint, xuất MCP, đóng gói OS bundle (`scripts/bundles/`), template |
| `test/` | 19 bộ unit test không cần trình duyệt và các nhóm E2E (`bridge`, `feedback`, `devtools`, `protocols`, `platform`) |
| `docs/` | Trang tài liệu VitePress EN & VI kèm showcase media (`docs/public/artifacts/showcase/`) |

---

## 4. ✅ Các Lệnh Kiểm Chứng Chuẩn

| Lệnh | Mục đích |
| :--- | :--- |
| `npm run lint` | Kiểm tra cú pháp JS/MJS, manifest, `gofmt`, `go vet ./...` |
| `go test -race -shuffle=on -count=1 ./...` | Chạy toàn bộ test Go với `-race` và đảo thứ tự |
| `npm run test:unit` | **19 bộ unit test nhanh không cần trình duyệt** |
| `npm run build:cli` | Biên dịch binary tĩnh (`CGO_ENABLED=0`) nhúng DevTools runtime & `skills/agent-pilot/` |
| `npm run export:mcp` | Xuất schema Classic MCP chuẩn (`mcp/agent-pilot/*.json`) |
| `npm run sync:mcp` | Xuất schema, đồng bộ plugin/binary/extension cục bộ |
| `npm run test:packaged-devtools` | Kiểm chứng DevTools nhúng, Code Mode & quay MP4 trên binary đóng gói |
| `npm run test:group:platform` | Kiểm tra `install-windows.ps1` (UTF-8 BOM + CRLF) & script nền tảng |
| `npm run docs:build` | Build trang tài liệu VitePress EN + VI |
| `npm run pack:bundle` | Đóng gói bộ cài Linux/macOS/Windows vào `dist/bundles/` |

---

## 5. 🌿 Quy Trình Nhánh & Phát Hành

Dự án dùng trunk-based trên `main` theo chuẩn Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`):

```mermaid
flowchart LR
    M1["main (v1.6.x)"] --> F1["feat/native-ipc"]
    F1 --> R1["PR Review + CI Gate"]
    R1 --> M2["main (v1.7.0)"]
    M2 --> F2["feat/native-ipc-and-hardening"]
    F2 --> R2["PR Review + Race Tests"]
    R2 --> M3["main (v2.0.0)"]
```

| Tiền tố | Phạm vi |
| :--- | :--- |
| `feat/` | Tính năng mới cho người dùng hoặc agent |
| `fix/` | Sửa lỗi, race condition, tăng cường bảo mật |
| `docs/` | Cập nhật tài liệu song ngữ EN/VI & showcase |
| `refactor/` | Tái cấu trúc mô-đun giữ nguyên hợp đồng |
| `chore/` | CI, script build, đóng gói release |

---

## 6. 🤝 Quy Trình Đóng Góp

1. Đọc kỹ nơi gọi, kiểu dữ liệu và test liên quan trước khi sửa mã dùng chung.
2. Giữ quy tắc che secret Go (`cli/bridge/sanitize.go`) và JS (`extensions/background/secret-sanitizer.js`) luôn đồng nhất.
3. Sửa `cli/mcp/tools.go` làm nguồn duy nhất (SSOT) và chạy `npm run export:mcp` khi thay đổi schema MCP.
4. Giữ đồng bộ 100% EN/VI trong `docs/` và chỉ dùng đường dẫn Markdown tương đối (không dùng URI scheme hay đường dẫn máy cục bộ).
5. Biên dịch lại `cli/agent-pilot` (`npm run build:cli`) sau mỗi lần sửa `skills/agent-pilot/`.
6. Chạy xanh `lint`, Go `-race`, `19/19` unit suite và các gate E2E/docs liên quan trước khi mở PR.

---

## 📚 Tài Liệu Kỹ Thuật Chuyên Sâu

- [Kiến trúc hệ thống](/vi/ARCHITECTURE) · [Hướng dẫn CDP](/vi/CDP_GUIDE) · [DevTools & Diagnostics](/vi/DEVTOOLS) · [API Reference](/vi/API_REFERENCE) · [Benchmarks](/vi/BENCHMARKS)
