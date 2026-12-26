# AGENTS.md

## Purpose & Stack
- **Agent Pilot** (`v2.0.0`, `package.json` is version SSOT): local browser automation bridge for AI agents using **Hybrid Native Messaging + Unix IPC Socket** (`~/.agent-pilot/bridge.sock`, zero TCP port, zero `systemd`) with automatic **WebSocket fallback** (`58765`).
- **Go 1.26.7** (`go.mod`, Cobra + gorilla/websocket + `grafana/sobek`): CLI, Native Messaging host (`cli/nativehost/`), Unix IPC & HTTP/WS bridge (`cli/bridge/`), MCP stdio server with Classic & Pure-Go Code Mode (`cli/`).
- **Chrome MV3 Extension** (`extensions/`, ES modules): background service worker, CDP engine, content scripts, side panel.
- **Embedded Node.js DevTools Runtime** (`devtools/`, `puppeteer-core`, `lighthouse`, `ws`) + **VitePress docs** (`docs/`).

## Verified Commands
- **Lint & vet:** `npm run lint` (JS/MJS syntax + `go vet ./...`)
- **Unit tests (fast, browserless):** `npm run test:unit` (19 suites) | `npm run test:cli` (`go test -race -v ./...`)
- **E2E & platform tests:** `npm test` (core), `npm run test:group:bridge`, `npm run test:group:feedback`, `npm run test:group:devtools`, `npm run test:group:protocols`, `npm run test:group:platform`, `npm run test:devtools`, `npm run test:packaged-devtools`
- **Build CLI:** `npm run build:cli` (static binary with embedded DevTools runtime & `skills/agent-pilot/`) | fast dev: `go build -o cli/agent-pilot ./cli/cmd/agent-pilot`
- **MCP schemas & local sync:** `npm run export:mcp` (updates `mcp/agent-pilot/*.json` from `cli/mcp/tools.go`) | `npm run sync:mcp` (exports schemas, syncs local plugin/bin/extension, restarts daemon)
- **Packaging & docs:** `npm run pack` | `npm run pack:bundle` | `npm run docs:build`

## Landmines & Project Conventions
- **MCP SSOT:** Edit tool definitions in `cli/mcp/tools.go` and run `npm run export:mcp` to keep `mcp/agent-pilot/*.json` synced. **Code Mode** (`agent-pilot mcp --mode code` / `AGENT_PILOT_MCP_MODE=code`) auto-derives its 2-tool `pilot_search`/`pilot_execute` Pure-Go `sobek` catalog directly from `mcpTools` (zero drift).
- **Embedded skill tree:** `embed.go` embeds `skills/agent-pilot/` directly (no generated Go file). Rebuild `cli/agent-pilot` after editing `skills/agent-pilot/`, and keep skill markdown paths strictly relative (no URI schemes or machine-specific paths).
- **Multi-agent bridge invariants:** Primary transport is Chrome Native Messaging (`com.ducconit.agent_pilot`, `agent-pilot native-host install|status|uninstall`) over Unix socket `~/.agent-pilot/bridge.sock` (`0600`, Master/Relay failover across Chrome profiles) with automatic WS fallback on `58765` (`AGENT_PILOT_PORT`; custom ports or `AGENT_PILOT_TRANSPORT=ws` stay isolated on TCP). Per-agent Chrome Tab Groups use `🤖 <AgentName>` (CLI `--agent`/`--agent-name`/`AGENT_PILOT_AGENT_NAME`, MCP `initialize` `clientInfo.name` or `agentName`, fallback `🤖 Agent Pilot`). Ownership (`tabOwners`) is persisted in `chrome.storage.session`; same-tab work serializes via `runWithTabLock`.
- **CLI flag normalization:** `legacyLongFlags` in `cli/cli/root.go` rewrites single-dash flags (e.g., `-o` → `--o`); any custom parser outside pflag must match the normalized form. `extractGlobalOutputFormat` strips `--format json|text` globally while leaving `--format png|jpeg|webp` for `screenshot`.
- **Content script scoping:** Static `content_scripts` in `extensions/manifest.json` target loopback only (`localhost`/`127.0.0.1`); managed tabs get runtime injection on navigation/adoption. Reload unpacked extensions via `extensions reload` (or Chrome UI), not disable/enable.
- **Security boundaries:** `IsWebSocketOriginAllowed` (`cli/bridge/connections.go`) accepts only `chrome-extension://` or empty `Origin`. Upload/`evaluate -o`/`download` paths are confined to workspace or OS temp dir; body caps are `MaxAPIBodyBytes` (`32 MiB`, HTTP `413`) and `MaxForwardBody` (`50 MiB`). Keep Go (`cli/bridge/sanitize.go`) and JS (`extensions/background/secret-sanitizer.js`) redaction rules aligned.
- **Binary artifacts:** Do not commit built binaries or `cli/devtools/payload/runtime.zip` (all gitignored).
- **Commits:** Conventional Commits (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`).

## Project Skills
- **Repo-published skill:** `skills/agent-pilot/SKILL.md` (source of truth for `npx skills add` and `agent-pilot skill install`).
- **Installed local project skills** (`.agents/skills/`, excluded via `.git/info/exclude`): `golang-engineering`, `golang-debug`, `playwright-e2e`, `qa-testing`, `ui-ux-design`.
