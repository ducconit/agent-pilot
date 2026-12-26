# 🛠️ Developer Guide: Operational Flows & Contributing

Engineering and contribution guide for **Agent Pilot** (`v2.0.0`).

::: tip General Documentation & Support
- User installation & features: [Usage Guide](/USAGE_GUIDE) and [Prompt Recipes](/PROMPT_RECIPES).
- Bug reports & feature discussions: [Community Support](/COMMUNITY_SUPPORT).
:::

---

## 1. 🔄 End-to-End Operational Flow

```mermaid
sequenceDiagram
    autonumber
    participant Agent as "AI Agent\n(Skills+CLI or MCP Code Mode)"
    participant Host as "Go Native Host / Bridge\n(~/.agent-pilot/bridge.sock)"
    participant SW as "Extension Service Worker\n(Manifest V3)"
    participant Page as "Target Browser Tab\n(DOM / CDP Engine)"

    Agent->>Host: "1. Dispatch command (pilot_execute / batch / CLI)"
    Host->>Host: "2. Verify socket peer UID, route agentId & auth"
    Host->>SW: "3. Send 4B LE Native Messaging frame (or WS fallback)"
    SW->>Page: "4. Run synthetic DOM or trusted CDP + MutationObserver settle"
    Page-->>SW: "5. Return sticky-ref snapshot/delta, media, or telemetry"
    SW->>SW: "6. Redact secrets (JS layer, 13 regex + 23 keys)"
    SW-->>Host: "7. Stream chunked response (<= 48 MiB)"
    Host->>Host: "8. Redact secrets (Go layer SanitizeData)"
    Host-->>Agent: "9. Return compact payload to AI context"
```

---

## 2. 🧩 System Component Responsibilities

```mermaid
flowchart TB
    subgraph AI["AI & CLI Layer"]
        A1["CLI Commands (cli/cli/)"]
        A2["Pure-Go MCP Code Mode & Classic (cli/mcp/)"]
        A3["Embedded Skill Tree (skills/agent-pilot/)"]
    end

    subgraph Host["Go Host & Transport Layer"]
        H1["Native Messaging Host (cli/nativehost/)"]
        H2["Unix IPC Socket & WS Bridge (cli/bridge/)"]
        H3["Embedded DevTools Runtime (devtools/)"]
        H4["Feedback Store & Optional OS Daemon (cli/feedback/, cli/service/)"]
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

## 3. 📂 Repository Layout

| Path | Responsibility |
| :--- | :--- |
| `cli/cmd/agent-pilot/` | Main Go binary entry point |
| `cli/cli/` | Cobra CLI commands (`open`, `click`, `drag`, `screenshot`, `native-host`, `devtools`, `mcp`, `batch`, etc.) |
| `cli/nativehost/` | Chrome Native Messaging framing (`4B LE` + `AP_NATIVE_CHUNK`), Master/Relay host loop, OS manifest/registry installer |
| `cli/bridge/` | Unix IPC socket server (`ipc.go`, `ipc_lock_*.go`), HTTP/WS fallback (`server.go`, `api.go`, `connections.go`), dispatch, upload/screenshot confinement, `sanitize.go` |
| `cli/mcp/` | Classic 68-tool registry (`tools.go`), Pure-Go `grafana/sobek` Code Mode (`codemode_*.go`), MCP schema exporter |
| `cli/config/` | Tunable constants, `CanonicalBridgeSocketPath()`, env overrides |
| `cli/devtools/`, `cli/feedback/`, `cli/service/`, `cli/skill/` | Embedded runtime extractor, feedback long-poll inbox, optional daemon manager, skill installer |
| `extensions/` | Chrome MV3 extension: `background.js`, modular `background/*.js`, `content/*.js`, `sidepanel.*` |
| `devtools/` | Embedded Node.js DevTools runtime (`puppeteer-core`, `lighthouse`, `video.mjs`, `heap-analysis.mjs`, `traces.mjs`, `artifacts.mjs`) |
| `skills/agent-pilot/` | Source-of-truth skill embedded via `embed.go` |
| `scripts/` | Build, lint, MCP export, OS bundle packer (`scripts/bundles/`), release templates |
| `test/` | Browserless unit suites (19 suites) and E2E groups (`bridge`, `feedback`, `devtools`, `protocols`, `platform`) |
| `docs/` | VitePress EN & VI documentation site + showcase media (`docs/public/artifacts/showcase/`) |

---

## 4. ✅ Verified Engineering Commands

| Command | Purpose |
| :--- | :--- |
| `npm run lint` | JS/MJS syntax validation, manifest check, `gofmt`, `go vet ./...` |
| `go test -race -shuffle=on -count=1 ./...` | Full Go race-detector & shuffled test suite |
| `npm run test:unit` | **19 fast browserless unit suites** |
| `npm run build:cli` | Static CLI binary (`CGO_ENABLED=0`) with embedded DevTools runtime & `skills/agent-pilot/` |
| `npm run export:mcp` | Export authoritative Classic MCP schemas (`mcp/agent-pilot/*.json`) |
| `npm run sync:mcp` | Export schemas, sync local plugin/binary/extension |
| `npm run test:packaged-devtools` | Verify packaged binary's embedded DevTools, Code Mode & MP4 recording |
| `npm run test:group:platform` | Validate Windows installer UTF-8 BOM + CRLF & platform scripts |
| `npm run docs:build` | Build VitePress EN + VI documentation site |
| `npm run pack:bundle` | Build Linux/macOS/Windows release archives under `dist/bundles/` |

---

## 5. 🌿 Branching & Release Workflow

Agent Pilot uses trunk-based branching on `main` with Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`):

```mermaid
flowchart LR
    M1["main (v1.6.x)"] --> F1["feat/native-ipc"]
    F1 --> R1["PR Review + CI Gate"]
    R1 --> M2["main (v1.7.0)"]
    M2 --> F2["feat/native-ipc-and-hardening"]
    F2 --> R2["PR Review + Race Tests"]
    R2 --> M3["main (v2.0.0)"]
```

| Prefix | Scope |
| :--- | :--- |
| `feat/` | New user or agent capabilities |
| `fix/` | Bug fixes, race conditions, security hardening |
| `docs/` | Bilingual EN/VI documentation & showcase updates |
| `refactor/` | Modularization without contract breakage |
| `chore/` | CI, build scripts, packaging |

---

## 6. 🤝 Contribution Workflow

1. Inspect existing callers, types, and tests before modifying shared code.
2. Keep Go (`cli/bridge/sanitize.go`) and JS (`extensions/background/secret-sanitizer.js`) redaction rules aligned.
3. Update `cli/mcp/tools.go` as the MCP SSOT and run `npm run export:mcp` when changing tool schemas.
4. Maintain 100% EN/VI parity in `docs/` using strictly relative markdown paths (no URI schemes or machine-specific paths).
5. Rebuild `cli/agent-pilot` (`npm run build:cli`) after editing `skills/agent-pilot/`.
6. Ensure `lint`, Go `-race`, `19/19` unit suites, and relevant E2E/docs gates pass before opening a PR.

---

## 📚 Deep-Dive Technical References

- [System Architecture](/ARCHITECTURE) · [CDP Protocol Guide](/CDP_GUIDE) · [DevTools & Diagnostics](/DEVTOOLS) · [API Reference](/API_REFERENCE) · [Benchmarks](/BENCHMARKS)
