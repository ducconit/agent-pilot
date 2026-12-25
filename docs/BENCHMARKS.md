<script setup>
import { withBase } from 'vitepress'
</script>

# 📊 MCP vs Standalone CLI Performance Benchmarks

This document records the empirical comparison between the **MCP Server** (`stdio` JSON-RPC) and the **Standalone CLI** (`agent-pilot`) on identical Chrome environments and browser automation workflows.

---

## 🔬 Benchmark Methodology

Both interfaces were tested against bridge `http://127.0.0.1:58766` on the same test page (`example.com`) executing the identical 7-step sequence:

1. **`open`**: Open a controlled background tab and await navigation completion.
2. **`snapshot`**: Capture interactive DOM elements (max 20 elements).
3. **`scroll`**: Scroll the viewport by 300px.
4. **`evaluate`**: Execute JavaScript extracting `title`, `url`, `links`, and `textLength`.
5. **`performance metrics`**: Capture Core Web Vitals, heap size, and DOM health.
6. **`screenshot`**: Capture visible viewport screenshot via CDP.
7. **`close`**: Close the tab and release memory.

Videos and screenshots recorded during benchmark:
- <a :href="withBase('/artifacts/browser-comparison/mcp-example-com.mp4')" target="_blank" rel="noopener">🎬 Video workflow via MCP</a> · <a :href="withBase('/artifacts/browser-comparison/mcp-example-com.png')" target="_blank" rel="noopener">🖼️ Screenshot MCP</a>
- <a :href="withBase('/artifacts/browser-comparison/cli-example-com.mp4')" target="_blank" rel="noopener">🎬 Video workflow via CLI</a> · <a :href="withBase('/artifacts/browser-comparison/cli-example-com.png')" target="_blank" rel="noopener">🖼️ Screenshot CLI</a>

<div class="ap-feature-grid">
  <div class="ap-feature-card">
    <div class="ap-feature-badge">MCP WORKFLOW RECORDING</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/browser-comparison/mcp-example-com.png')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/browser-comparison/mcp-example-com.mp4')" type="video/mp4" />
    </video>
  </div>
  <div class="ap-feature-card">
    <div class="ap-feature-badge">CLI WORKFLOW RECORDING</div>
    <video controls preload="metadata" :poster="withBase('/artifacts/browser-comparison/cli-example-com.png')" style="width: 100%; border-radius: 6px; margin-top: 0.5rem;">
      <source :src="withBase('/artifacts/browser-comparison/cli-example-com.mp4')" type="video/mp4" />
    </video>
  </div>
</div>

> **Note on "Token Proxy"**: Output-size proxy is calculated as `ceil(raw_bytes / 4)` representing the payload volume parsed by the agent model context (excluding hidden system prompt and reasoning tokens).

---

## 📈 Summary Results

| Channel | Successful Calls | Retries / Errors | Total Calls | Raw Output | Token Proxy | Execution Latency | Screen Recording Duration |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **MCP stdio** (`port 58766`) | 7 | 0 | 7 | 8,361 bytes | ≈ 2,091 tokens | 1.419 s | 68.1 s |
| **CLI** (`port 58766`) | 7 | 1 / 1 | 8 | 3,992 bytes | ≈ 998 tokens | 1.329 s | 61.1 s |

- **Context Savings**: CLI output consumes **~52.3% less payload volume** than MCP.
- **Speed**: CLI executed **~6.3% faster** in total request latency.

---

## 🔍 Step-by-Step Latency & Payload Breakdown

| Step | MCP Latency / Payload | CLI Latency / Payload | Notes |
| :--- | :---: | :---: | :--- |
| `open` | 1,148 ms / 1,186 B | 1,157 ms / 531 B | Both await page readyState |
| `snapshot` | 5 ms / 782 B | 10 ms / 417 B | MCP response includes `_meta` provenance |
| `scroll` | 154 ms / 667 B | 4 ms / 44 B | Synthetic DOM scroll |
| `scroll retry` | — | 7 ms / 67 B | CLI retry with valid flag |
| `evaluate` | 4 ms / 842 B | 8 ms / 231 B | Title, URL, links, text length |
| `performance metrics` | 5 ms / 3,404 B | 9 ms / 2,519 B | Core Web Vitals + DOM health |
| `screenshot` | 95 ms / 842 B | 123 ms / 133 B | CLI writes file, returns path |
| `close` | 8 ms / 638 B | 11 ms / 50 B | MCP response includes metadata |

---

## 🚀 Pure-Go MCP Code Mode (`--mode code`) Benchmarks

### 1. Schema & Multi-Agent Memory Footprint (Isolated Stdio)

Measured against the built `agent-pilot` binary (`v1.4.0`, `github.com/grafana/sobek`, zero Node.js):

| Metric | MCP Classic (`--mode classic`) | MCP Code Mode (`--mode code`) | Change |
| :--- | :---: | :---: | :---: |
| Tools advertised in `tools/list` | 68 | 2 (`pilot_search`, `pilot_execute`) | -66 tools |
| `tools/list` minified payload | 67,620 B (≈ 16,905 tok) | 2,077 B (≈ 519 tok) | **-96.9%** |
| `pilot_search({})` category index | — | 1,444 B (≈ 361 tok) | — |
| Cold VM + `pilot_execute` round-trip | — | ≈ 1 ms | — |
| Idle RSS (5 concurrent agents) | 79.9 MiB (avg 16.0 MiB/agent) | 79.8 MiB (avg 16.0 MiB/agent) | ≈ 0 MiB |
| Active RSS (5 agents, 10k JS loops) | — | 94.9 MiB (avg 19.0 MiB/agent, 3 ms wall) | +3.0 MiB/agent |

### 2. Real Multi-Route Web QA Workload: CLI vs MCP Code Mode

Measured across the same long-running multi-route QA session (CLI targeted localhost; Code Mode targeted remote HTTPS staging, so latency reflects network distance rather than sandbox overhead):

| Metric | CLI (`agent-pilot` via shell) | Code Mode (Mixed Session) | Code Mode (Heavy QA Session) |
| :--- | :---: | :---: | :---: |
| LLM turns | 32 | 22 | 35 (7 search + 28 execute) |
| Tool calls | 32 shell calls | 29 MCP calls (1 search + 28 execute) | 35 MCP calls |
| Browser/bridge actions executed | 96 | 273 | **1,062** (peak: 81 calls / script) |
| Actions per LLM turn | 3.00 | 12.41 | **30.34** (**10× CLI**) |
| Combined I/O per action (args + resp) | 929 B (≈ 232 tok) | 466 B (≈ 116 tok) | **251 B (≈ 63 tok, -73% vs CLI)** |
| Sustained MCP process RSS | — | 25.1 MiB (56 min) | — |

---

## 💡 Recommendations for AI Agents

1. **Use MCP Code Mode (`agent-pilot mcp --mode code`) — Recommended default for MCP & multi-step QA**:
   - Best when scanning multiple routes, paginating, filtering noisy DevTools/DOM payloads inside JS, running in MCP-only hosts without shell access, or reducing turn count on long context sessions.
   - Keep script return values compact (< 2 KB) and always close tabs in `finally`.
2. **Use Standalone CLI (`agent-pilot`) when combining with shell workflows**:
   - Ideal for CI, DB/file seeding, pipes (`jq`), authenticated binary downloads (`agent-pilot download`), and quick 1–2 command checks.
3. **Use Classic MCP (`agent-pilot mcp`) only for step-by-step exploration & granular approvals**:
   - Best when each individual browser action must pass a separate host-side permission prompt.
4. **Concurrency Rule**:
   - When running multiple concurrent agents, use per-agent tab groups (`--agent-name` / MCP `clientInfo.name`), explicit `--tab <id>`, and `--port <58765>` to avoid cross-agent tab collision.
