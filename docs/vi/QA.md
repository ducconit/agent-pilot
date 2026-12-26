# ❓ Hỏi & Đáp Thường Gặp (Q&A)

Tài liệu giải đáp các câu hỏi phổ biến nhất về **Agent Pilot**: kiến trúc, Hybrid Native Messaging IPC, tích hợp AI coding agent và quy trình kiểm thử QA/QC thực tế.

::: info Định hướng ổn định (Stability First)
Agent Pilot đã hoàn thiện trọn bộ tính năng điều khiển trình duyệt, kiểm thử trực quan QA/QC và debug chuyên sâu. Định hướng tiếp theo tập trung vào độ ổn định, bảo mật và tương thích trình duyệt/OS.
:::

---

## 1. Câu Hỏi Chung & Kiến Trúc

### Q1: Agent Pilot khác gì Chrome MCP thông thường?

Chrome MCP thông thường hay mở cửa sổ riêng, cướp chuột/focus, trả cây DOM thô tốn token và buộc AI viết script Python tạm bợ (`Pillow`/`OpenCV`) để vẽ chú thích lên ảnh.

**Agent Pilot** khắc phục bằng:
1. **Không cướp focus & Tab Group riêng theo agent**: Chạy ngay trên profile Chrome hiện có trong các Tab Group tách biệt (`🤖 <AgentName>`), giữ nguyên phiên đăng nhập.
2. **Hybrid Native Messaging IPC không mở port**: Giao tiếp qua `~/.agent-pilot/bridge.sock` (`0600`), không mở cổng TCP và không cần daemon `systemd`/`launchd` (tự fallback WebSocket `58765`).
3. **Siêu tiết kiệm token**: Pure-Go MCP Code Mode mặc định (`-96.9%` schema), sticky-ref snapshot diff (giảm tới `-71.9%` nhiều turn) và auto-settle bằng `MutationObserver`.
4. **QA & Debug gốc**: Chụp ảnh Set-of-Marks (`-i`) kèm chú thích, quay MP4 gốc của Chrome (không cần FFmpeg), Lighthouse, V8 Heap diff và xuất Playwright.

---

### Q2: Hybrid Native Messaging IPC vs. WebSocket `58765` fallback — nên dùng kênh nào?

- **Native Messaging IPC (Chính, mặc định):** Không mở port TCP, không cần `systemd`/`launchd`/Task Scheduler, tự bầu chọn Master/Relay bằng OS lockfile (`flock`/`LockFileEx`) khi mở nhiều profile Chrome, và kiểm tra UID/symlink trước khi dial socket. Được đăng ký tự động bởi `npx -y github:ducconit/agent-pilot install` hoặc `agent-pilot native-host install`.
- **WebSocket `127.0.0.1:58765` (Tự fallback):** Chỉ kích hoạt khi Native Messaging chưa đăng ký, bị tắt (`AGENT_PILOT_TRANSPORT=ws`), hoặc khi dùng port riêng (`AGENT_PILOT_PORT=58766` cho test E2E cách ly).

---

### Q3: MCP Code Mode vs. Classic Mode khác nhau thế nào?

- **Code Mode (Mặc định, `agent-pilot mcp`):** Nhúng sandbox JS thuần Go `grafana/sobek`, chỉ expose **2 tool** (`pilot_search`, `pilot_execute`). Giảm **96.9%** dung lượng schema `tools/list` (`67,620 B` → `2,077 B`), cho phép vòng lặp/lọc/dọn tab `try/finally` trong 1 lượt gọi, không cần Node.js.
- **Classic Mode (Tùy chọn, `agent-pilot mcp --mode classic` hoặc `AGENT_PILOT_MCP_MODE=classic`):** Expose đầy đủ **68 tool `browser_*`**. Chỉ dùng khi client cần duyệt quyền từng tool rời rạc.

---

### Q4: Agent Pilot giảm lượng token ngữ cảnh bằng cách nào?

4 cơ chế cộng hưởng cùng lúc:
1. **MCP Code Mode (`-96.9%` schema):** Chỉ 2 tool thay vì 68.
2. **Sticky-Ref Snapshot Diff (`--diff` / `snapshotDiff: true`):** Chỉ trả phần tử `+thêm`, `-xóa`, `~đổi` và giữ nguyên `@1, @2` qua các lần biến đổi DOM (**giảm tới `-71.9%`** nhiều turn).
3. **Auto-Settle theo sự kiện (`--settle` / `settle: true`):** Đợi cửa sổ tĩnh `MutationObserver` thay vì sleep cứng.
4. **Batch Execution & CLI:** Gộp nhiều bước vào 1 lần gọi (`agent-pilot batch - --format json` hoặc `pilot_execute`), tự lưu ảnh ra đĩa thay vì nhồi base64 vào context.

---

### Q5: Agent Pilot có mất phí hay cần API key riêng không?

**Không.** Agent Pilot miễn phí 100%, mã nguồn mở theo giấy phép Apache License 2.0, chạy hoàn toàn cục bộ trên máy bạn không gửi telemetry.

---

### Q6: Những trình duyệt nào được hỗ trợ?

Google Chrome (Manifest V3) là mục tiêu chính, cùng các trình duyệt nhân Chromium hỗ trợ Manifest V3, Native Messaging và Side Panel:
- **Google Chrome** (khuyến nghị v116+)
- **Brave Browser**
- **Microsoft Edge**
- **Chromium / Chrome for Testing**

*(Lưu ý: Google Chrome bản chính thức từ v137+ vô hiệu hóa cờ `--load-extension` khi khởi chạy tự động; hãy nạp thủ công qua `chrome://extensions` khi dùng thực tế, hoặc dùng Playwright Chrome for Testing trong CI.)*

---

### Q7: Có kiểm thử được trang cần đăng nhập hoặc 2FA không?

**Có.** Vì chạy ngay trên profile Chrome hiện có nên kế thừa cookie, session và trạng thái đăng nhập. Luôn ưu tiên profile cách ly hoặc môi trường non-production khi thử nghiệm tự động hóa.

---

## 2. Đa Agent & Tương Tác

### Q8: Khi nào nên dùng `--via cdp` thay vì sự kiện DOM synthetic?

Dùng `--via cdp` (hoặc `--via auto`) khi:
1. Tương tác bên trong `<iframe>` khác nguồn (cross-origin).
2. Vẽ hoặc kéo thả trên HTML5 `<canvas>`, WebGL, bảng Kanban (lệnh `page.drag` chỉ truyền tọa độ sẽ tự chọn CDP và tự tăng timeout `25s..120s`).
3. Cần sự kiện chuột/bàn phím tin cậy cấp phần cứng (`isTrusted: true`).

---

### Q9: Nhiều AI agent có chạy song song trên CÙNG 1 trình duyệt được không?

**Có.** Truyền `agentName` (MCP) hoặc `--agent-name` / `--agent-id` (CLI) riêng cho từng agent. Hệ thống tách riêng Chrome Tab Group có màu (`🤖 <AgentName>`), lưu chủ sở hữu chặt chẽ trong `chrome.storage.session` (`tabOwners` ngăn chiếm tab chéo phiên), và tuần tự hóa **từng tab** qua `runWithTabLock` trong khi các tab khác nhau chạy song song.

---

## 3. Quy Trình QA & Kiểm Thử Web

### Q10: Làm sao xuất kịch bản đã ghi ra mã Playwright TypeScript?

- **Qua CLI (`agent-pilot recorder export`):** Xuất định dạng **Chrome DevTools Recorder JSON**:
  ```bash
  agent-pilot recorder export > flow.json
  ```
- **Qua MCP (`browser_recorder_export` / `pilot.recorderExport().playwright`):** Trả trực tiếp mã **Playwright TypeScript** sẵn sàng chạy:
  ```js
  const exp = pilot.recorderExport();
  return exp.playwright;
  ```

---

### Q11: Làm sao phát hiện Memory Leak bằng V8 Heap Snapshot?

Trên tab thông thường dùng `agent-pilot heap snapshot`; trên **context cách ly (tab ID âm)** truyền `--file <path>` (hoặc `filePath` trong MCP):

```bash
# 1. Chụp baseline trên tab cách ly (-1)
agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/baseline.heapsnapshot","setBaseline":true}'

# 2. Lặp lại thao tác nghi ngờ rò rỉ bộ nhớ rồi chụp đối chiếu
agent-pilot devtools heap-analyze --tab -1 --params '{"filePath":"/tmp/after.heapsnapshot","compareBaseline":true}'
```

Với tab thường, dùng `agent-pilot heap snapshot --file /tmp/baseline.heapsnapshot --tab 12345`.

---

### Q12: Làm sao quay video MP4 (con trỏ ảo có bật mặc định không)?

Quay video dùng trực tiếp **encoder gốc `Page.startScreenRecording` của Chrome** (không cần FFmpeg). Viền khóa luôn được ẩn, và **`showCursor` mặc định là `false`** (chỉ bật khi truyền `"showCursor": true`):

```bash
# Bắt đầu quay (không viền, opt-in hiện con trỏ ảo)
agent-pilot devtools video-start --tab 12345 --params '{"fps":15,"showCursor":true}'

# Thực hiện thao tác kiểm thử
agent-pilot click "@1" --settle --tab 12345
agent-pilot type "@2" "test message" --enter --tab 12345

# Dừng quay và lưu file MP4
agent-pilot devtools video-stop --tab 12345
```

---

### Q13: Làm sao chụp ảnh chú thích Set-of-Marks (`-i`) cho báo cáo lỗi?

```bash
agent-pilot screenshot -o bug-report.webp --mode full --format webp \
  -i --som-color cyan \
  --highlight "#checkout-btn" \
  --callout "#checkout-btn:Che mất footer|amber" \
  --step "1/3" --title "Issue #402: Lỗi nút Checkout" --tab 12345
```
