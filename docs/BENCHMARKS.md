<script setup>
import { withBase } from 'vitepress'
</script>

# 📊 Performance Benchmarks & Live Verification

Empirical benchmarks comparing **MCP Classic**, **Pure-Go MCP Code Mode (default)**, **Standalone CLI**, **v1.7.0 Sticky-Ref Diff + Auto-Settle**, and **Hybrid Native Messaging IPC (Portless, Zero-Daemon)** live runs.

---

## 1. Hybrid Native Messaging IPC (Portless, Zero-Daemon) — Live Verification

All runs below executed on **ONE shared Chrome browser** over `~/.agent-pilot/bridge.sock` with **`port 58765` completely empty** and **no `systemd` daemon**, using `agy` CLI (`--model gemini-helium-medium`).

### 1.1 Complex UI + HTML5 `<canvas>` Studio (6 Real Tasks)

Tasks: Multi-step Modal Wizard, Shadow DOM (`<pilot-widget>`), Nested Scroll (`#scroll-item-28`), Kanban Drag & Drop, HTML5 `<canvas>` Rose Stroke Draw, and `<canvas>` Token Drag (`(130, 210) → (510, 200)`).

| Run | Tasks Passed | Duration | Total Tokens | Tool Errors | Port `58765` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Round 1** (surfaced 15s `page.drag` timeout) | **6 / 6 DONE** | 92.8 s | 39,315 | 0 | `""` (empty) |
| **Round 2** (after dynamic `page.drag` timeout `25s..120s`) | **6 / 6 DONE** | **76.0 s (-18.1%)** | **36,950 (-6.0%)** | 0 | `""` (empty) |

### 1.2 3-Agent Concurrent `<canvas>` Snake Tournament (1 Browser, 3 Tab Groups)

Three agents (`Snake-Alpha`, `Snake-Beta`, `Snake-Gamma`) competed **simultaneously** inside **one shared Chrome browser** using separate colored Chrome Tab Groups over **one shared `bridge.sock`** (no per-agent port allocation). Game tick accelerated from `200ms → 55ms` (+1 difficulty every apple eaten).

| Round (Seed) | `Snake-Alpha` | `Snake-Beta` | `Snake-Gamma` | Errors | Port `58765` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Round 1 (`1337`)** | 30 (Lv.31) | **34 (Lv.35, 55ms)** | 21 (Lv.22) | 0 / 3 | `""` |
| **Round 2 (`4242`)** | **29 (Lv.30)** | 27 (Lv.28) | 20 (Lv.21) | 0 / 3 | `""` |
| **Round 3 (`9001`)** | **21 (Lv.22)** | 20 (Lv.21) | 20 (Lv.21) | 0 / 3 | `""` |
| **Total** | **80 pts** | **81 pts 🏆** | **61 pts** | **0 / 9** | `""` |

### 1.3 Live Showcase Media (Captured Over Native IPC)

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">LIVE MP4 // ZERO FFMPEG (55 KB, 7.97s)</div>
    <div class="ap-feature-title">Canvas Snake Gameplay Recording</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/showcase/snake-multi-agent.webp')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/showcase/snake-multi-agent.mp4')" type="video/mp4" />
    </video>
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">COMPLEX UI + CANVAS // 6/6 DONE</div>
    <div class="ap-feature-title">Round 1 Completed Studio (Rose Stroke + Token Drop)</div>
    <img :src="withBase('/artifacts/showcase/complex-ui-canvas.webp')" alt="Complex UI and Canvas Studio 6/6" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">SET-OF-MARKS QA // FULL PAGE</div>
    <div class="ap-feature-title">SoM Badges + Highlights + Callouts + Banner</div>
    <img :src="withBase('/artifacts/showcase/annotated-som-qa.webp')" alt="Annotated Set-of-Marks Screenshot" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">CONCURRENT TAB GROUPS</div>
    <div class="ap-feature-title">Multi-Agent Canvas Snake Arena</div>
    <img :src="withBase('/artifacts/showcase/snake-multi-agent.webp')" alt="Multi-Agent Snake Arena" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;" />
  </div>
</div>

---

## 2. Pure-Go MCP Code Mode (Default) vs. Classic Mode

| Metric | MCP Classic (`--mode classic`) | MCP Code Mode (Default) | Change |
| :--- | :---: | :---: | :---: |
| Tools advertised in `tools/list` | 68 | 2 (`pilot_search`, `pilot_execute`) | -66 tools |
| `tools/list` minified payload | 67,620 B (≈ 16,905 tok) | 2,077 B (≈ 519 tok) | **-96.9%** |
| Cold VM + `pilot_execute` round-trip | — | ≈ 1 ms | — |
| Idle RSS (5 concurrent agents) | 79.9 MiB (avg 16.0 MiB) | 79.8 MiB (avg 16.0 MiB) | ≈ 0 MiB |
| Active RSS (5 agents, 10k JS loops) | — | 94.9 MiB (avg 19.0 MiB, 3 ms wall) | +3.0 MiB/agent |

### Real Multi-Route QA Workload: CLI vs. Code Mode

| Metric | CLI (`agent-pilot` shell) | Code Mode (Mixed) | Code Mode (Heavy QA) |
| :--- | :---: | :---: | :---: |
| LLM turns | 32 | 22 | 35 (7 search + 28 execute) |
| Browser/bridge actions executed | 96 | 273 | **1,062** (peak: 81 / script) |
| Actions per LLM turn | 3.00 | 12.41 | **30.34 (10× CLI)** |
| Combined I/O per action | 929 B (≈ 232 tok) | 466 B (≈ 116 tok) | **251 B (≈ 63 tok, -73% vs CLI)** |

---

## 3. v1.7.0 A/B: Pure Code Mode vs. Code Mode + DOM Diff + Auto-Settle

| Scenario | Pure Code Mode | Code Mode + Diff + Settle | Bytes Saved | Time Saved |
| :--- | :---: | :---: | :---: | :---: |
| **Case 1:** Banner + sticky `@ref` + async modal + form (6 turns) | 19,156 B / 3,369 ms | **9,686 B** / **2,640 ms** | **-49.4%** | **-21.6%** |
| **Case 2:** Live search filter (`24 → 1 → 0 → clear`, 4 turns) | 10,573 B / 2,960 ms | **9,565 B** / **2,581 ms** | **-9.5%** | **-12.8%** |
| **Case 3:** Same-URL SPA view switch (6 turns) | 12,640 B / 2,665 ms | **10,077 B** / **2,193 ms** | **-20.3%** | **-17.7%** |
| **Case 4:** Incremental editing (5 toggles, 6 turns) | 21,181 B / 2,815 ms | **5,959 B** / **2,353 ms** | **-71.9%** | **-16.4%** |
| **Case 5:** Scroll + Load More + verify (4 turns) | 15,088 B / 1,020 ms | **5,120 B** / **733 ms** | **-66.1%** | **-28.1%** |

---

## 4. Classic MCP vs. Standalone CLI (`example.com`, 7-Step Baseline)

Recordings: <a :href="withBase('/artifacts/browser-comparison/mcp-example-com.mp4')" target="_blank" rel="noopener">MCP MP4</a> · <a :href="withBase('/artifacts/browser-comparison/cli-example-com.mp4')" target="_blank" rel="noopener">CLI MP4</a>

| Channel | Calls | Raw Output | Token Proxy (`ceil(B/4)`) | Total Latency |
| :--- | :---: | :---: | :---: | :---: |
| **MCP stdio** (`58766`) | 7 (0 err) | 8,361 B | ≈ 2,091 tok | 1.419 s |
| **CLI** (`58766`) | 8 (1 retry) | 3,992 B | ≈ 998 tok | 1.329 s |

CLI uses **~52.3% less payload** and finishes **~6.3% faster** than Classic MCP on discrete 7-step sequences.
