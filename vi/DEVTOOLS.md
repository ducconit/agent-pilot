# 🔬 Bộ Công Cụ DevTools & Chẩn Đoán Nâng Cao

Bản phát hành là một file nhị phân tĩnh duy nhất (`~77 MB`) nhúng sẵn DevTools runtime đã tối giản (`runtime.zip` `~59 MB`, `116` package, lazy-load Lighthouse). Máy người dùng chỉ cần Chrome, extension và binary đúng OS — **không cần cài Node.js, npm hay FFmpeg**.

Ở lần đầu gọi tính năng DevTools nâng cao, server tự giải nén runtime vào thư mục cache cách ly và khởi chạy. Các lệnh extension cơ bản tiếp tục chạy trực tiếp không cần bật runtime.

---

## 1. Danh Mục Tính Năng & Công Cụ DevTools

| Tool | Khả năng |
| :--- | :--- |
| `browser_get_css_styles` | Rule CSS khớp, style inline/kế thừa, specificity, `!important`, layer, media/supports/container/scope, vị trí file nguồn, computed style (phân trang). |
| `browser_lighthouse_audit` | Audit Lighthouse thực tế (Performance, Accessibility, Best Practices, SEO), trả điểm & audit lỗi (`limit: 10`) inline kèm báo cáo HTML/JSON. |
| `browser_lighthouse_analyze_audit` | Phân tích sâu theo `auditId`: nguyên nhân gốc, bảng chi tiết, node DOM bị ảnh hưởng; đọc lại báo cáo JSON sau khi khởi động lại. |
| `browser_performance_trace` | Ghi trace thô đầy đủ (`.json`/`.json.gz`) không bị giới hạn 2,000 event; `cleanupAbortedCommand` tránh xóa nhầm trace toàn cục. |
| `browser_performance_analyze_insight` | Insight từ DevTools trace engine: LCP breakdown, CLS, tài nguyên chặn render, sự kiện trace. |
| `browser_screencast_start` / `browser_screencast_stop` | Quay video MP4 gốc bằng `Page.startScreenRecording` của Chrome (**không cần FFmpeg**; luôn ẩn viền khóa; **`showCursor: false` mặc định**, opt-in `true`). |
| `browser_create_context` / `browser_list_contexts` / `browser_close_context` | Context trình duyệt cách ly thực sự (cookie, localStorage, IndexedDB, service worker riêng); chạy cả khi không gắn extension. |
| `browser_service_workers` | Liệt kê service worker, chạy JS async, đọc console log/error, gửi lệnh CDP, tách kết nối. |
| `browser_accessibility_snapshot` | Cây Accessibility thực của Chrome gồm role, accessible name, state và backend DOM node ID. |
| `browser_devtools_status` | Kiểm tra phiên bản và trạng thái runtime nhúng không cần `node` trên `PATH`. |
| `browser_analyze_heapsnapshot` | Phân tích V8 `.heapsnapshot`: constructor summary, retainers, dominator chain, chuỗi trùng lặp, diff so sánh và **lọc `/regex/` chống ReDoS**. |
| `browser_webauthn` | Bật authenticator WebAuthn/Passkey ảo (`ctap2`, `internal`) kiểm thử đăng nhập không mật khẩu. |
| `browser_list_3p_developer_tools` / `browser_execute_3p_developer_tool` | Khám phá/gọi công cụ `devtoolstooldiscovery` từ trang mà không nâng quyền trình duyệt. |
| `browser_list_webmcp_tools` / `browser_execute_webmcp_tool` | Khám phá/chạy công cụ WebMCP qua Puppeteer WebMCP runtime. |
| `browser_get_os_app_state` / `browser_install_pwa` / `browser_launch_pwa` / `browser_uninstall_pwa` | Kiểm tra và quản lý PWA qua CDP domain `PWA.*`. |
| `browser_get_network_request` | Lấy body request/response và xuất file `.network-request` / `.network-response`. |
| `browser_recorder_*` | Ghi, replay, chỉnh sửa, đo lường, xuất/nhập JSON Chrome DevTools Recorder (**mã Playwright TS** qua `browser_recorder_export`). |
| `browser_manage_extensions` | `list`, `setEnabled`, `toggle`, `install`, `reload`, `triggerAction`, `uninstall`. |

---

## 2. Lưu Trữ Artifact, Cờ `overwrite` & Khóa Đường Dẫn

- **Thư mục mặc định:** Khi bỏ trống `path` / `filePath`, file được lưu vào `<os.tmpdir()>/agent-pilot/artifacts/` (tự dọn khi khởi động lại máy). Có thể đổi qua biến **`AGENT_PILOT_ARTIFACT_DIR`**.
- **Khóa đường dẫn ghi chống symlink (`devtools/artifacts.mjs`):** `validateSafeOutputPath` giới hạn ghi trong workspace, thư mục tạm OS hoặc `AGENT_PILOT_ARTIFACT_DIR`, từ chối symlink, thư mục và `.git`.
- **Khóa đường dẫn đọc an toàn:** `validateSafeReadPath` kiểm tra regular file qua `lstat`, giới hạn byte và đặt `gunzip` `maxOutputLength` khi đọc lại trace/report/heap.
- **Cờ `overwrite`:** Cả ảnh từ extension và isolated context đều tuân thủ `overwrite` nhất quán (`O_EXCL` khi `false`; chặn symlink/thư mục khi `true`).
- **Lưu ý CWD của Native Host:** Khi do Chrome khởi chạy, hãy ghi output vào `/tmp/...` hoặc `AGENT_PILOT_ARTIFACT_DIR` nếu bị chặn đường dẫn tương đối theo repo.

---

## 3. Ví Dụ Gọi MCP

```json
{"tool":"browser_get_css_styles","arguments":{"tabId":123,"selector":"#submit","pageSize":10}}
{"tool":"browser_lighthouse_audit","arguments":{"tabId":123,"mode":"snapshot"}}
{"tool":"browser_lighthouse_analyze_audit","arguments":{"reportId":"<reportId>","auditId":"color-contrast","pageSize":20}}
{"tool":"browser_performance_trace","arguments":{"tabId":123,"action":"start","reload":true}}
{"tool":"browser_performance_trace","arguments":{"tabId":123,"action":"stop","filePath":"/tmp/trace.json.gz"}}
{"tool":"browser_screencast_start","arguments":{"tabId":123,"filePath":"/tmp/demo.mp4","fps":15,"showCursor":false}}
{"tool":"browser_screencast_stop","arguments":{"tabId":123}}
{"tool":"browser_webauthn","arguments":{"tabId":123,"action":"enable"}}
{"tool":"browser_analyze_heapsnapshot","arguments":{"action":"compare","baseFilePath":"/tmp/before.heapsnapshot","currentFilePath":"/tmp/after.heapsnapshot"}}
```

---

## 4. Giả Lập Môi Trường & Context Cách Ly

`browser_emulate` hỗ trợ giảm tốc CPU, mạng (`offline`/`slow-3g`/`slow-4g`/tùy chỉnh), dark/light theme, reduced motion, forced colors, geolocation, UA/client hints, HTTP header bổ sung, locale, timezone và viewport/mobile/touch/DPR.

```json
{"tool":"browser_create_context","arguments":{"name":"account-a"}}
{"tool":"browser_open_tab","arguments":{"url":"https://example.com/login","contextId":"<contextId>"}}
{"tool":"browser_close_context","arguments":{"contextId":"<contextId>"}}
```

---

## 5. Lệnh CLI Tương Ứng

```bash
agent-pilot devtools status
agent-pilot devtools css --tab 123 --params '{"selector":"#submit"}'
agent-pilot devtools audit --tab 123 --params '{"mode":"snapshot"}'
agent-pilot devtools audit-details --params '{"filePath":"/tmp/report.json","auditId":"image-alt"}'
agent-pilot devtools video-start --tab 123 --params '{"fps":15,"showCursor":false}'
agent-pilot devtools video-stop --tab 123
agent-pilot devtools context-create --params '{"name":"account-a"}'
agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/base.heapsnapshot","setBaseline":true}'
agent-pilot devtools workers --params '{"action":"list"}'
agent-pilot recorder export --tab 123 --format json > checkout.recorder.json
```

---

## 6. Dung Lượng Runtime & Đóng Gói

`npm run build:cli` chạy `scripts/build_devtools_runtime.mjs` (đóng gói tối giản `package-lock.json` BFS `116` package, lazy-load Lighthouse):
- Binary tĩnh `cli/agent-pilot` (`CGO_ENABLED=0`): **`~77 MB`**
- `cli/devtools/payload/runtime.zip` nhúng sẵn: **`~59 MB`** (gitignore)
- Payload giải nén: **`~199 MB` (`7,053` file)**

Chạy `go build` trực tiếp không qua bước chuẩn bị runtime sẽ tạo binary dev cơ bản không có tính năng DevTools nâng cao.
