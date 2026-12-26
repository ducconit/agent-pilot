# 💡 Prompt Mẫu & Kịch Bản Điều Khiển AI

Tổng hợp prompt thực chiến cho **Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Cline / Roo Code**, **OpenCode**, **Codex** và **Aider**.

::: tip Ưu tiên MCP Code Mode (Mặc định)
Từ `v1.6.0`, **Pure-Go MCP Code Mode** (`pilot_search` + `pilot_execute`) là mặc định trên kênh **Hybrid Native Messaging IPC** không mở port. Agent có thể gộp mở tab, chờ `settle: true`, so sánh `snapshotDiff: true`, tương tác Shadow DOM / `<canvas>` và chụp ảnh trong **1 lượt gọi**.
:::

---

## ⚡ Prompt Ngắn 1 Dòng (Tối Ưu Với `SKILL.md` Zero-Preflight)

- *"Mở `http://localhost:3000`, kiểm tra lỗi console/network và chụp 1 ảnh WebP"*
- *"Vào `http://localhost:3000/login`, điền `qa@test.com` / `123456`, đăng nhập và báo diff sau khi xong"*
- *"Kiểm tra responsive desktop (1440×900) và mobile (375×812) trên `http://localhost:3000` xem có tràn ngang không"*
- *"Chạy Lighthouse và audit accessibility trên `http://localhost:3000`, liệt kê các mục lỗi"*

---

## 1. 🧪 Kiểm Thử Luồng Đăng Nhập & Dashboard End-to-End

```markdown
Dùng Agent Pilot (MCP Code Mode, agentName: "Auth-QA") kiểm thử http://localhost:3000:
1. Mở trang ở tab nền cách ly kèm `settle: true`.
2. Lấy baseline snapshot, điền email "demo@example.com" và mật khẩu "Password123!".
3. Submit form và đợi DOM ổn định kèm `snapshotDiff: true`.
4. Xác nhận dashboard hiển thị bình thường, không có lỗi console hay HTTP 4xx/5xx.
5. Chụp ảnh WebP không viền kèm `--title "Login Verified"`.
```

---

## 2. 🧩 Kiểm Thử UI Phức Tạp + Kéo/Vẽ HTML5 `<canvas>`

```markdown
Mở http://127.0.0.1:43123/complex-ui bằng MCP Code Mode (`agentName: "UI-Studio"`, `newTab: true`).
Hoàn thành trọn 6 nhiệm vụ trong 1–2 lần gọi `pilot_execute`:
1. Modal Wizard nhiều bước: mở modal, nhập tên dự án, next step, chọn độ ưu tiên "High", tích xác nhận và submit.
2. Shadow DOM Widget: đi vào shadowRoot của `<pilot-widget>`, bật Power ON và tăng counter >= 2.
3. Danh sách cuộn lồng nhau: cuộn bên trong `#nested-scroll` tới `#scroll-item-28` và bấm `#btn-ack-28`.
4. Kanban Drag & Drop: kéo `#kanban-card-ipc` thả vào `#lane-done` bằng `pilot.drag`.
5. Vẽ trên HTML5 Canvas: chọn màu `#swatch-rose`, kéo trên `#studio-canvas` để vẽ nét nhìn thấy rõ.
6. Kéo node trên HTML5 Canvas: tính tọa độ viewport từ `getBoundingClientRect()`, kéo hình tròn từ `(130, 210)` vào tâm drop zone `(510, 200)` qua CDP (`page.drag` tự scale timeout `25s..120s`).
Chụp ảnh full-page Set-of-Marks (`-i`, callout, banner) xác nhận 6/6 done.
```

---

## 3. 🤝 Chạy Đa Agent Song Song (Tab Group Riêng Biệt)

```markdown
Khởi chạy 3 subagent song song trên CÙNG 1 trình duyệt Chrome qua Native Messaging IPC:
- Agent 1 (`agentName: "Smoke-Auth"`): test đăng nhập/đăng xuất trong Tab Group `🤖 Smoke-Auth`.
- Agent 2 (`agentName: "Smoke-Checkout"`): test giỏ hàng/thanh toán trong Tab Group `🤖 Smoke-Checkout`.
- Agent 3 (`agentName: "Smoke-A11y"`): audit cấu trúc heading & độ tương phản trong Tab Group `🤖 Smoke-A11y`.
Mỗi subagent tự mở tab riêng (`newTab: true`), không chiếm tab của agent khác, trả về lỗi console/network và đường dẫn screenshot.
```

---

## 4. 🔬 Context Cách Ly: Lighthouse, Accessibility & Tìm Memory Leak

```markdown
Dùng isolated DevTools context (tab ID âm — chạy cả khi không gắn Chrome extension) để audit http://localhost:3000:
1. Tạo isolated context (`contexts.create`).
2. Chạy Lighthouse cho Performance, Accessibility, Best Practices và SEO (`limit: 10`).
3. Lấy Accessibility snapshot và liệt kê nút/ô nhập thiếu nhãn accessible name.
4. Chụp baseline V8 heap (`filePath: "/tmp/base.heapsnapshot"`, `setBaseline: true`), bật/tắt view 5 lần, chụp `/tmp/after.heapsnapshot` kèm `compareBaseline: true`, báo cáo constructor giữ bộ nhớ hoặc detached DOM.
5. Đóng isolated context sau khi xong.
```

---

## 5. 📸 Visual QA & Chụp Ảnh Chú Thích Set-of-Marks

```markdown
Audit giao diện http://localhost:3000/ ở 3 kích thước 375x812 (mobile), 768x1024 (tablet), 1440x900 (desktop):
1. Kiểm tra tràn ngang bằng `scrollWidth > clientWidth` (tránh `innerWidth` khi giả lập mobile).
2. Chụp ảnh không viền Set-of-Marks (`-i --som-color cyan`) kèm `--step`, `--title`, `--desc` và `--callout` chỉ vào chỗ lệch layout.
3. Đề xuất bản sửa CSS tối thiểu cho từng lỗi.
```

---

## 6. 🎭 Ghi Thao Tác, Replay & Xuất Playwright TypeScript

```markdown
Ghi lại hành trình thanh toán trên http://localhost:3000:
1. Bắt đầu ghi (`recorder start`), tìm sản phẩm, thêm vào giỏ, đi tới checkout, rồi dừng (`recorder stop`).
2. Phát lại (`recorder replay` / `flow.replay`) để xác nhận tính ổn định.
3. Xuất kịch bản:
   - Định dạng Chrome DevTools Recorder JSON qua CLI: `agent-pilot recorder export > checkout.json`
   - Mã Playwright TypeScript qua MCP: `browser_recorder_export` (hoặc `pilot.recorderExport().playwright`) -> lưu vào `./tests/checkout.spec.ts`.
```

---

## 7. 🎥 Quay Video MP4 Luồng Kiểm Thử (Không Cần FFmpeg)

```markdown
Quay video demo ngắn trên http://localhost:3000/pricing:
1. Bắt đầu quay (`devtools video-start`, `fps: 15`, `showCursor: true` — opt-in con trỏ; mặc định `false`).
2. Đổi gói Monthly/Annual, cuộn bảng giá và bấm Subscribe.
3. Dừng quay (`devtools video-stop`) và báo cáo đường dẫn file MP4 cùng thời lượng.
```

---

## 8. 🎨 Đọc Phản Hồi Từ Feedback Studio

```markdown
Kiểm tra các ghi chú người dùng vừa ghim trong Feedback Studio trên http://localhost:3000:
1. Đợi hoặc liệt kê feedback đang chờ (`browser_get_pending_feedback` / `browser_wait_for_feedback`).
2. Với mỗi vùng ghim/callout, đọc ảnh cắt đính kèm, CSS selector và gợi ý source component.
3. Sửa lỗi trong mã nguồn, chụp lại ảnh chú thích mới để xác minh và tóm tắt thay đổi.
```

---

## 💡 Nguyên Tắc Viết Prompt Hiệu Quả

| Mẹo | Nên làm | Tránh làm |
| :--- | :--- | :--- |
| **Dùng Code Mode** | Gộp vòng lặp & `try/finally` trong `pilot_execute` | Gọi 15 turn tool rời rạc liên tiếp |
| **Chờ thông minh** | Dùng `settle: true` + `snapshotDiff: true` | Sleep cứng `sleep(3000)` |
| **Đa Agent song song** | Đặt `agentName` riêng cho mỗi agent (`🤖 <AgentName>`) | Dùng chung 1 tab cho nhiều agent |
| **Minh chứng trực quan** | Yêu cầu ảnh WebP chú thích (`-i`, `--callout`) | Kết luận pass mù không kiểm chứng |
| **Dọn dẹp** | Đóng tab tạm & isolated context trong `finally` | Để tồn đọng hàng chục tab nhàn rỗi |
