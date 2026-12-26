<script setup>
import { withBase } from 'vitepress'
</script>

# 📊 Đo Lường Hiệu Năng & Kiểm Chứng Thực Tế

Báo cáo thực nghiệm so sánh **MCP Classic**, **Pure-Go MCP Code Mode (mặc định)**, **CLI độc lập**, **v1.7.0 Sticky-Ref Diff + Auto-Settle** và các phiên chạy thật trên **Hybrid Native Messaging IPC (Portless, Zero-Daemon)**.

---

## 1. Hybrid Native Messaging IPC (Portless, Zero-Daemon) — Kiểm Chứng Thực Tế

Tất cả các vòng chạy dưới đây diễn ra trên **1 trình duyệt Chrome duy nhất** qua `~/.agent-pilot/bridge.sock` với **port `58765` hoàn toàn trống** và **không dùng `systemd`**, chạy bằng `agy` CLI (`--model gemini-helium-medium`).

### 1.1 Complex UI + HTML5 `<canvas>` Studio (6 Tác Vụ Thực Tế)

Tác vụ: Modal Wizard nhiều bước, Shadow DOM (`<pilot-widget>`), cuộn lồng nhau (`#scroll-item-28`), kéo thả Kanban, vẽ nét hồng trên `<canvas>`, và kéo node `<canvas>` (`(130, 210) → (510, 200)`).

| Vòng chạy | Hoàn thành | Thời gian | Tổng Token | Lỗi Tool | Port `58765` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Round 1** (phát hiện timeout `page.drag` 15s) | **6 / 6 DONE** | 92.8 s | 39,315 | 0 | `""` (trống) |
| **Round 2** (sau khi scale timeout `page.drag` `25s..120s`) | **6 / 6 DONE** | **76.0 s (-18.1%)** | **36,950 (-6.0%)** | 0 | `""` (trống) |

### 1.2 Giải Đấu Rắn `<canvas>` 3 Agent Song Song (1 Trình Duyệt, 3 Tab Group)

Ba agent (`Snake-Alpha`, `Snake-Beta`, `Snake-Gamma`) thi đấu **đồng thời** trong **1 cửa sổ Chrome duy nhất** trên 3 Tab Group có màu riêng qua **1 socket `bridge.sock` dùng chung** (không cấp port riêng). Tốc độ tăng sau mỗi lần ăn mồi (`200ms → 55ms`).

| Vòng (Seed) | `Snake-Alpha` | `Snake-Beta` | `Snake-Gamma` | Lỗi | Port `58765` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Round 1 (`1337`)** | 30 (Lv.31) | **34 (Lv.35, 55ms)** | 21 (Lv.22) | 0 / 3 | `""` |
| **Round 2 (`4242`)** | **29 (Lv.30)** | 27 (Lv.28) | 20 (Lv.21) | 0 / 3 | `""` |
| **Round 3 (`9001`)** | **21 (Lv.22)** | 20 (Lv.21) | 20 (Lv.21) | 0 / 3 | `""` |
| **Tổng điểm** | **80 điểm** | **81 điểm 🏆** | **61 điểm** | **0 / 9** | `""` |

### 1.3 Hình Chụp & Video Thực Tế (Ghi Qua Native IPC)

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">VIDEO MP4 // KHÔNG FFMPEG (55 KB, 7.97s)</div>
    <div class="ap-feature-title">Quay Video Game Rắn &lt;canvas&gt;</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/showcase/snake-multi-agent.webp')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/showcase/snake-multi-agent.mp4')" type="video/mp4" />
    </video>
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">COMPLEX UI + CANVAS // PASS 6/6</div>
    <div class="ap-feature-title">Kết Quả Round 1 (Vẽ Nét Hồng + Kéo Token)</div>
    <img :src="withBase('/artifacts/showcase/complex-ui-canvas.webp')" alt="Complex UI và Canvas Studio 6/6" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">SET-OF-MARKS QA // TOÀN TRANG</div>
    <div class="ap-feature-title">Nhãn @ref + Highlight + Callout + Banner</div>
    <img :src="withBase('/artifacts/showcase/annotated-som-qa.webp')" alt="Chụp ảnh chú thích Set-of-Marks" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">TAB GROUP ĐA AGENT SONG SONG</div>
    <div class="ap-feature-title">Đấu Trường Rắn &lt;canvas&gt;</div>
    <img :src="withBase('/artifacts/showcase/snake-multi-agent.webp')" alt="Đấu trường Rắn đa Agent" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
</div>

---

## 2. Pure-Go MCP Code Mode (Mặc Định) vs. Classic Mode

| Chỉ số | MCP Classic (`--mode classic`) | MCP Code Mode (Mặc định) | Thay đổi |
| :--- | :---: | :---: | :---: |
| Số tool trong `tools/list` | 68 | 2 (`pilot_search`, `pilot_execute`) | -66 tool |
| Payload `tools/list` rút gọn | 67,620 B (≈ 16,905 tok) | 2,077 B (≈ 519 tok) | **-96.9%** |
| Cold VM + `pilot_execute` round-trip | — | ≈ 1 ms | — |
| Idle RSS (5 agent song song) | 79.9 MiB (tb 16.0 MiB) | 79.8 MiB (tb 16.0 MiB) | ≈ 0 MiB |
| Active RSS (5 agent, 10k vòng lặp JS) | — | 94.9 MiB (tb 19.0 MiB, 3 ms) | +3.0 MiB/agent |

### Tác Vụ QA Thực Tế Nhiều Route: CLI vs. Code Mode

| Chỉ số | CLI (`agent-pilot` shell) | Code Mode (Hỗn hợp) | Code Mode (QA nặng) |
| :--- | :---: | :---: | :---: |
| Số lượt LLM | 32 | 22 | 35 (7 search + 28 execute) |
| Số thao tác trình duyệt/bridge | 96 | 273 | **1,062** (đỉnh: 81 / script) |
| Thao tác trên mỗi lượt LLM | 3.00 | 12.41 | **30.34 (gấp 10× CLI)** |
| Tổng I/O trên mỗi thao tác | 929 B (≈ 232 tok) | 466 B (≈ 116 tok) | **251 B (≈ 63 tok, -73% vs CLI)** |

---

## 3. A/B v1.7.0: Code Mode Thuần vs. Code Mode + DOM Diff + Auto-Settle

| Kịch bản | Code Mode thuần | Code Mode + Diff + Settle | Giảm byte | Giảm thời gian |
| :--- | :---: | :---: | :---: | :---: |
| **Case 1:** Banner + sticky `@ref` + modal + form (6 turn) | 19,156 B / 3,369 ms | **9,686 B** / **2,640 ms** | **-49.4%** | **-21.6%** |
| **Case 2:** Bộ lọc tìm kiếm (`24 → 1 → 0 → xóa`, 4 turn) | 10,573 B / 2,960 ms | **9,565 B** / **2,581 ms** | **-9.5%** | **-12.8%** |
| **Case 3:** Chuyển view SPA cùng URL (6 turn) | 12,640 B / 2,665 ms | **10,077 B** / **2,193 ms** | **-20.3%** | **-17.7%** |
| **Case 4:** Chỉnh sửa nhỏ (5 toggle, 6 turn) | 21,181 B / 2,815 ms | **5,959 B** / **2,353 ms** | **-71.9%** | **-16.4%** |
| **Case 5:** Cuộn + Load More + kiểm chứng (4 turn) | 15,088 B / 1,020 ms | **5,120 B** / **733 ms** | **-66.1%** | **-28.1%** |

---

## 4. Classic MCP vs. CLI Độc Lập (`example.com`, 7 Bước Cơ Bản)

Video: <a :href="withBase('/artifacts/browser-comparison/mcp-example-com.mp4')" target="_blank" rel="noopener">MP4 MCP</a> · <a :href="withBase('/artifacts/browser-comparison/cli-example-com.mp4')" target="_blank" rel="noopener">MP4 CLI</a>

| Kênh | Số lệnh | Dung lượng thô | Token Proxy (`ceil(B/4)`) | Tổng độ trễ |
| :--- | :---: | :---: | :---: | :---: |
| **MCP stdio** (`58766`) | 7 (0 lỗi) | 8,361 B | ≈ 2,091 tok | 1.419 s |
| **CLI** (`58766`) | 8 (1 retry) | 3,992 B | ≈ 998 tok | 1.329 s |

CLI tiết kiệm **~52.3% payload** và nhanh hơn **~6.3%** so với Classic MCP ở luồng 7 bước rời rạc.
