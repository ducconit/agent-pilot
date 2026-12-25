<script setup>
import { withBase } from 'vitepress'
</script>

# 📊 Đo Lường Hiệu Năng: MCP vs Standalone CLI (Benchmarks)

Tài liệu này ghi lại kết quả thực nghiệm so sánh giữa **MCP Server** (`stdio` JSON-RPC) và **Standalone CLI** (`agent-pilot`) trên cùng môi trường Chrome và kịch bản tự động hóa trình duyệt tương đương.

---

## 🔬 Phương Pháp Đo Lường

Cả hai giao thức đều được kiểm thử qua bridge `http://127.0.0.1:58766` trên cùng trang mẫu (`example.com`) với chuỗi 7 bước thao tác giống hệt nhau:

1. **`open`**: Mở một tab nền được kiểm soát và chờ trang tải xong.
2. **`snapshot`**: Chụp danh sách các phần tử DOM tương tác (tối đa 20 phần tử).
3. **`scroll`**: Cuộn khung nhìn xuống 300px.
4. **`evaluate`**: Thực thi biểu thức lấy `title`, `url`, `links` và `textLength`.
5. **`performance metrics`**: Thu thập chỉ số Core Web Vitals, kích thước bộ nhớ heap và sức khỏe DOM.
6. **`screenshot`**: Chụp ảnh màn hình khung nhìn hiện tại qua CDP.
7. **`close`**: Đóng tab và giải phóng bộ nhớ.

Video và ảnh chụp màn hình thực tế trong quá trình benchmark:
- <a :href="withBase('/artifacts/browser-comparison/mcp-example-com.mp4')" target="_blank" rel="noopener">🎬 Video thực thi qua MCP</a> · <a :href="withBase('/artifacts/browser-comparison/mcp-example-com.png')" target="_blank" rel="noopener">🖼️ Ảnh chụp MCP</a>
- <a :href="withBase('/artifacts/browser-comparison/cli-example-com.mp4')" target="_blank" rel="noopener">🎬 Video thực thi qua CLI</a> · <a :href="withBase('/artifacts/browser-comparison/cli-example-com.png')" target="_blank" rel="noopener">🖼️ Ảnh chụp CLI</a>

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">VIDEO THỰC THI QUA MCP</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/browser-comparison/mcp-example-com.png')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/browser-comparison/mcp-example-com.mp4')" type="video/mp4" />
    </video>
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">VIDEO THỰC THI QUA CLI</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/browser-comparison/cli-example-com.png')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/browser-comparison/cli-example-com.mp4')" type="video/mp4" />
    </video>
  </div>
</div>

> **Ghi chú về "Token Proxy"**: Chỉ số ước lượng token đầu ra được tính theo công thức `ceil(raw_bytes / 4)`, phản ánh dung lượng dữ liệu mà ngữ cảnh mô hình AI phải đọc (chưa bao gồm system prompt ẩn và suy luận nội bộ).

---

## 📈 Tổng Hợp Kết Quả

| Kênh Giao Tiếp | Lệnh Thành Công | Thử Lại / Lỗi | Tổng Lệnh | Dung Lượng Thô | Ước Lượng Token | Độ Trễ Thực Thi | Thời Lượng Quay Màn Hình |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **MCP stdio** (`port 58766`) | 7 | 0 | 7 | 8,361 bytes | ≈ 2,091 tokens | 1.419 s | 68.1 s |
| **CLI** (`port 58766`) | 7 | 1 / 1 | 8 | 3,992 bytes | ≈ 998 tokens | 1.329 s | 61.1 s |

- **Tiết kiệm ngữ cảnh (Context Savings)**: Kết quả đầu ra của CLI tiêu tốn **ít hơn ~52.3% dung lượng dữ liệu** so với MCP.
- **Tốc độ (Speed)**: CLI thực thi **nhanh hơn ~6.3%** về tổng độ trễ phản hồi.

---

## 🔍 Chi Tiết Độ Trễ & Dung Lượng Từng Bước

| Bước Thao Tác | Độ Trễ / Dung Lượng MCP | Độ Trễ / Dung Lượng CLI | Ghi Chú |
| :--- | :---: | :---: | :--- |
| `open` | 1,148 ms / 1,186 B | 1,157 ms / 531 B | Cả hai đều chờ trạng thái trang sẵn sàng |
| `snapshot` | 5 ms / 782 B | 10 ms / 417 B | Phản hồi MCP kèm thêm metadata `_meta` |
| `scroll` | 154 ms / 667 B | 4 ms / 44 B | Cuộn mượt qua Synthetic DOM |
| `scroll retry` | — | 7 ms / 67 B | CLI thử lại với cờ hợp lệ |
| `evaluate` | 4 ms / 842 B | 8 ms / 231 B | Lấy tiêu đề, URL, liên kết, độ dài văn bản |
| `performance metrics` | 5 ms / 3,404 B | 9 ms / 2,519 B | Core Web Vitals + sức khỏe DOM |
| `screenshot` | 95 ms / 842 B | 123 ms / 133 B | CLI lưu thẳng ra tệp và chỉ trả về đường dẫn |
| `close` | 8 ms / 638 B | 11 ms / 50 B | Phản hồi MCP bao gồm metadata |

---

## 🚀 Benchmark MCP Code Mode Thuần Go (Mặc Định)

### 1. Dung Lượng Schema & RAM Đa Agent (Stdio Cô Lập)

Đo trên binary `agent-pilot` thực tế (`github.com/grafana/sobek`, không cần Node.js):

| Chỉ số | MCP Classic (`--mode classic`) | MCP Code Mode (Mặc định) | Chênh lệch |
| :--- | :---: | :---: | :---: |
| Số tool trong `tools/list` | 68 | 2 (`pilot_search`, `pilot_execute`) | -66 tool |
| Payload `tools/list` (minified) | 67,620 B (≈ 16,905 tok) | 2,077 B (≈ 519 tok) | **-96.9%** |
| Index `pilot_search({})` | — | 1,444 B (≈ 361 tok) | — |
| Cold VM + `pilot_execute` round-trip | — | ≈ 1 ms | — |
| Idle RSS (5 agent song song) | 79.9 MiB (TB 16.0 MiB/agent) | 79.8 MiB (TB 16.0 MiB/agent) | ≈ 0 MiB |
| Active RSS (5 agent, vòng lặp 10k) | — | 94.9 MiB (TB 19.0 MiB/agent, 3 ms wall) | +3.0 MiB/agent |

### 2. Thực Chiến QA Nhiều Route: CLI vs MCP Code Mode

Đo trong cùng một phiên kiểm thử thực tế (CLI chạy trên localhost; Code Mode chạy trên môi trường HTTPS từ xa nên thời gian phản ánh độ trễ mạng, không phải overhead sandbox):

| Chỉ số | CLI (`agent-pilot` qua shell) | Code Mode (Phiên kết hợp) | Code Mode (Phiên QA nặng) |
| :--- | :---: | :---: | :---: |
| Số lượt LLM (turns) | 32 | 22 | 35 (7 search + 28 execute) |
| Số tool call | 32 shell calls | 29 MCP calls (1 search + 28 execute) | 35 MCP calls |
| Tổng hành động trình duyệt | 96 | 273 | **1,062** (đỉnh: 81 lệnh / script) |
| Hành động / 1 turn | 3.00 | 12.41 | **30.34** (**gấp 10× CLI**) |
| Tổng I/O / 1 hành động (args + resp) | 929 B (≈ 232 tok) | 466 B (≈ 116 tok) | **251 B (≈ 63 tok, -73% so với CLI)** |
| RSS tiến trình MCP chạy bền | — | 25.1 MiB (56 phút) | — |

---

## ⚡ Benchmark A/B v1.7.0: Code Mode Thuần vs. Code Mode + DOM Diff + Auto-Settle

Đo trực tiếp trên **Google Chrome thật headful** (không Puppeteer, không `--enable-automation`, `navigator.webdriver === false`, `active: false` không cướp focus) với 2 Chrome Tab Group chạy song song (`🤖 Arm-PureCodeMode` xanh dương vs. `🤖 Arm-CodeModeDiff` xanh lá) trên ứng dụng SPA động:

### 1. So Sánh 5 Kịch Bản Multi-Turn SPA

| Kịch bản | Pure Code Mode | Code Mode + Diff + Settle | Giảm Bytes / Tokens | Giảm Thời Gian |
| :--- | :---: | :---: | :---: | :---: |
| **Case 1:** Banner + sticky `@ref` + modal async (80 ms) + form + no-op (6 turns) | 19,156 B (≈ 4,789 tok) / 3,369 ms | **9,686 B** (≈ 2,422 tok) / **2,640 ms** | **-49.4%** | **-21.6%** |
| **Case 2:** Bộ lọc tìm kiếm trực tiếp (`24 → 1 → 0 rỗng → xóa`, 4 turns) | 10,573 B (≈ 2,644 tok) / 2,960 ms | **9,565 B** (≈ 2,392 tok) / **2,581 ms** | **-9.5%** | **-12.8%** |
| **Case 3:** Chuyển view tab cùng URL (`Tasks ↔ Settings`, 6 turns) | 12,640 B (≈ 3,160 tok) / 2,665 ms | **10,077 B** (≈ 2,520 tok) / **2,193 ms** | **-20.3%** | **-17.7%** |
| **Case 4:** Chỉnh sửa tăng dần (5 thao tác nhỏ liên tiếp, 6 turns) | 21,181 B (≈ 5,296 tok) / 2,815 ms | **5,959 B** (≈ 1,490 tok) / **2,353 ms** | **-71.9%** | **-16.4%** |
| **Case 5:** Cuộn + Load More (+6 dòng) + kiểm chứng (4 turns) | 15,088 B (≈ 3,772 tok) / 1,020 ms | **5,120 B** (≈ 1,280 tok) / **733 ms** | **-66.1%** | **-28.1%** |

- **Flow 1-turn đã biết trước (1 lần `pilot_execute`, TB 2 vòng):** `11 → 9` lời gọi nội bộ, `3,540 ms → 2,483 ms` (**nhanh hơn 29.9%**), sticky `@ref` vẫn bấm trúng nút gốc sau khi chèn banner đầu DOM (`data-hits=1`) mà không cần re-snapshot.
- **Bảo vệ modal backdrop & trạng thái rỗng:** Khi modal che màn hình hoặc bộ lọc trả về 0 dòng (`denom > 5` và `removed > current`), chế độ diff tự fallback về full snapshot gọn thay vì liệt kê hàng chục dòng `- removed` (ví dụ `filter_empty`: `556 B` so với `1,698 B`).
- **4 subagent chạy song song 100% headful (`TabGrp-Alpha` blue/CLI, `TabGrp-Beta` green/Code Mode, `TabGrp-Gamma` purple/Code Mode, `TabGrp-Delta` red/Code Mode):** cả 4 đều pass với `webdriver: false`, `hasHeadlessUA: false`, `active: false` (0 lần cướp focus) và `errors: []`.

---

## 💡 Khuyến Nghị Khi Cấu Hình Cho AI Agent

1. **Dùng MCP Code Mode (`agent-pilot mcp`) + `settle: true` + `diff: true` / `snapshotDiff: true` (v1.7.0)**:
   - Mặc định tối ưu nhất cho SPA động nhiều turn, quét nhiều route, lọc log/DOM ngay trong JS, giúp giảm **tới 71.9% dung lượng/token** và **nhanh hơn 12.8–29.9%**.
   - Giữ giá trị `return` gọn (< 2 KB), để lại tab chính của group để tái sử dụng và chỉ đóng tab phụ `newTab: true` hoặc `contextId` cô lập trong `finally`.
2. **Dùng Standalone CLI (`agent-pilot`) khi cần kết hợp chặt với shell**:
   - Lý tưởng cho CI, script seed DB/file, pipe qua `jq`, tải file nhị phân có cookie (`agent-pilot download`) và kiểm tra nhanh 1–2 lệnh rời.
3. **Dùng MCP Classic (`agent-pilot mcp --mode classic`) chỉ khi cần khám phá từng bước & duyệt quyền theo từng tool**:
   - Tốt nhất khi hệ thống yêu cầu xác nhận riêng từng hành động trình duyệt.
4. **Quy tắc chạy đồng thời nhiều Agent (Concurrency Rule)**:
   - Khi chạy nhiều agent đồng thời, đặt tên nhóm tab riêng (`--agent-name` / MCP `clientInfo.name`), truyền `--tab <id>` và `--port <58765>` rõ ràng để tránh xung đột tab giữa các agent.
