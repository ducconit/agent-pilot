# 📝 Changelog

All notable changes to **Agent Pilot** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.0.0] - 2026-12-27

### ⚠️ Breaking / Major Architecture Shift
- **Hybrid Native Messaging + Unix IPC Socket (`cli/nativehost/`, `cli/bridge/ipc.go`, `cli/bridge/ipc_lock_*.go`, `extensions/background/bridge-transport.js`)**:
  - Primary transport is now portless Chrome Native Messaging (`com.ducconit.agent_pilot`) over a user-private Unix IPC socket (`~/.agent-pilot/bridge.sock`, mode `0600`, automatically hashing into `$XDG_RUNTIME_DIR/agent-pilot/ap-*.sock` when path >96B) with **zero open TCP port `58765`** and **zero `systemd`/`launchd`/Task Scheduler daemon** required.
  - Added exclusive OS lockfile Master/Relay failover (`flock` / `LockFileEx`), peer UID & symlink verification before dialing, `os.SameFile`-guarded unlink, incremental 3-byte-aligned base64 `AP_NATIVE_CHUNK` framing (`768 KiB` host→ext, `48 MiB` ext→host cap, bounded in-flight reassembly), and automatic WebSocket `58765` fallback.
  - Added `agent-pilot native-host install|status|uninstall` (alias `nativehost`) and updated `bin/agent-pilot.mjs` + OS installers (`install-{ubuntu,macos}.sh`, `install-windows.ps1`) to register Native Messaging Host primary with daemon fallback.
- **Strict Non-Hijacking Multi-Agent Tab Ownership (`extensions/background/tab-manager.js`)**:
  - `canAdoptSameGroupTab` now permits adoption only when `!existingOwner || existingOwner === callerAgentId`, preventing cross-session tab hijacking even when two sessions share the same Chrome Tab Group name.

### 🐛 Fixed & Security Hardening
- **Initial-Load Console & Network Capture Race (`extensions/background/agent-handlers/tabs.js`, `extensions/background/batch-navigation.js`)**: New HTTP(S) tabs now open at `about:blank`, pre-attach CDP (`attachDebugger` + `applyPreNavigationOptions`), then navigate and assign the tab group (and reused tabs attach CDP before `tabs.update`), ensuring first-load `404`/`500` requests and console errors are captured without reloading.
- **Background Resized Screenshot Stall (`extensions/background/screenshot-service.js`)**: Enabled `fromSurface: true` unconditionally and omitted `captureBeyondViewport` when capturing visible viewports (eliminating `>6s` timeouts on resized background tabs: `>3000ms` timeout → `57–64ms`).
- **Isolated `performance.metrics` Summary Shape (`devtools/pages.mjs`)**: Added normalized `memory` (`jsHeapUsedMB`, `jsHeapTotalMB`, `domNodes`, `jsEventListeners`, `documents`, `frames`) alongside raw `metrics` to match extension-tab responses.
- **Go Backend, NativeHost & Bridge Hardening (`cli/bridge/`, `cli/nativehost/`, `cli/devtools/`, `cli/mcp/`, `cli/cli/`)**:
  - Fixed `serveDone` double-receive deadlock in `cli/nativehost/host.go`, `initUnderlyingToolIndex` data race in `cli/mcp/codemode_exec.go`, Go `SanitizeData` copy-on-write map mutation bug, URL query parameter double-masking, `github_pat_` prefix masking, case-insensitive Bearer fast-check, `json.Number` sanitization, and `devtoolsHost.CallWithContext` error redaction.
  - Added `/api` CSWSH guard (`IsWebSocketOriginAllowed` + `application/json`), `MaxFeedbackTimeoutSec = 3600`, `page.drag` dynamic timeout scaling (`25s..120s`), 64 KiB pre-auth WebSocket limit + timeout, dangling symlink resolution & shared `WriteValidatedOutputFile` helper, Windows HKCU registry check + shared manifest preservation, bounded MCP session caches, `batch -` stdin fix, Sobek `int64` `extractPositiveInt` fix, `tabIDMatches` scientific-notation fix, and atomic `InstallSkill` swap.
- **Extension MV3 & DevTools Hardening (`extensions/`, `devtools/`)**:
  - Fixed Set-of-Marks snapshot unwrapping in `screenshot-service.js`, replaced content-script denylist with explicit `CONTENT_SCRIPT_ALLOWED_ACTIONS` allowlist, wrapped `dispatchCdpMouseDrag` in `try/finally mouseReleased`, parallelized `reconcileDebuggerState`, removed premature `el.removeAttribute(desc.attr)` breaking strict-CSP `evaluate`, and added `feedback-client.js` 15s native timeout & `tabId` injection.
  - Added ReDoS-safe heap regex filter, `validateSafeReadPath` with `gunzip` `maxOutputLength`, normalized `page.pressKey`/`page.drag`, `cleanupAbortedCommand` guard against clearing unrelated global traces, `heap-analysis.mjs` sparse node ID fixes, `browser.mjs` single-flight relay connect, and loopback-only `window.__AGENT_PILOT__` / `__AGENT_PILOT_REQ__` scoping.

### ⚡ Performance & Refactored
- **Pruned Embedded DevTools Runtime & Binary Size (`scripts/build_devtools_runtime.mjs`, `devtools/audits.mjs`)**: Replaced full `node_modules` copy with a deterministic `package-lock.json` BFS runtime closure (`116` packages, `6` background modules) and lazy-loaded Lighthouse, cutting `cli/agent-pilot` from `128 MB → 77 MB (-39.8%)`, `runtime.zip` from `103 MB → 59 MB (-42.7%)`, uncompressed payload from `340 MB (17,574 files) → 199 MB (7,053 files) (-59.9% files)`, and `go test -race -shuffle=on ./cli/mcp` from `25.42s → 2.04s (12.5× faster)`.
- **Modularization & Dead-Code Removal**: Extracted `extensions/background/snapshot-helpers.js`, `extensions/background/screenshot-spec-parser.js`, and leaf `extensions/background/flow-replay.js` (with barrel re-exports); deleted 27 dead files (`extensions/popup.{html,js,css}` and 24 legacy `scripts/` stubs); redirected E2E verification PNGs to `TEST_ARTIFACTS_DIR` (`UPDATE_TEST_ASSETS=1` opt-in); expanded `npm run test:unit` from 13 to **19** browserless suites.

### 📚 Showcase Media, Docs & Skills Overhaul
- **Real Showcase Media**: Captured fresh full-page Set-of-Marks annotated screenshot (`annotated-som-qa.webp`) and zero-FFmpeg MP4 `<canvas>` Snake gameplay recording (`snake-multi-agent.mp4`) over Native Messaging IPC (`port 58765` empty), alongside Complex UI + `<canvas>` Studio (`6/6`), Feedback Studio HUD, and 3-Agent Snake Arena screenshots (`docs/public/artifacts/showcase/`, `assets/showcase/`).
- **Complete Bilingual EN/VI Documentation & Mermaid Diagrams**: Rewrote READMEs, VitePress landing pages, end-user guides, 11 OS bundle guides/templates, and developer guides with Mermaid architecture, Hybrid Native IPC Master/Relay failover, and Multi-Agent Tab Group isolation diagrams (replacing unsupported Mermaid branching syntax with `flowchart LR`).
- **Zero-Preflight `SKILL.md` & Verified Short-Prompt Playbooks (`skills/agent-pilot/`)**: Fixed `diag.consoleErrors?.length` / `diag.failedRequests?.length` doc bug, removed `"omitDataUrls": true` from CLI `batch` screenshot playbook, switched mobile overflow checks to `clientWidth`, and added Instant MCP→CLI fallback + compact AX/Lighthouse in-sandbox aggregation.

---

## [1.7.0] - 2026-12-26

### 🌟 Added
- **Sticky-Ref DOM / Accessibility Snapshot Diff (`extensions/content/dom-inspector.js`, `devtools/pages.mjs`)**:
  - Added `diff` / `snapshotDiff`, `resetBaseline`, and `diffThreshold` (default `0.6`) options across `page.snapshot`, inline post-action hooks (`includeSnapshot` / `snapshotDiff`), batch actions, isolated DevTools contexts, MCP (Classic + auto-derived Code Mode), and CLI (`--diff`, `--reset-baseline`, `--diff-threshold`, `--snapshot-diff`).
  - Live DOM elements keep stable sticky `@ref` identifiers (`WeakMap`) even when banners or dynamic nodes are inserted ahead of them; removed refs are cleared safely instead of shifting onto neighboring elements. React/Vue node replacements with matching structural signatures automatically rebind to their prior `@ref`.
  - Baselines are isolated per scope (`agentId` / `baselineScope`) with a bounded LRU cache (16 scopes) so concurrent subagents sharing a tab never clobber each other's diffs, and inline `snapshotDiff` calls automatically inherit the scope's `maxElements` limit (falling back with `max_elements_changed` when explicitly changed while truncated).
  - Auto-falls back to a compact full snapshot on `no_baseline`, `reset`, `url_changed`, `max_elements_changed`, or `threshold_exceeded` (including modal-backdrop / mass-removal states where `denom > 5` and `removed > current` so deltas never blow up larger than a full snapshot; pass `diffThreshold: 1.0` to opt out). Non-diff calls remain 100% backward compatible with v1.6.3 output shapes.
- **Event-Driven Local Auto-Settle & `MutationObserver`-Accelerated `waitFor` (`extensions/content/cursor-wait.js`, `extensions/background/`, `devtools/pages.mjs`)**:
  - Added `waitForSettle` (`wait_for_settle`, `settle: true`, `quietMs`, `settleTimeoutMs`) using a `MutationObserver` quiet window that ignores Agent Pilot's own overlay mutations (`#agent-pilot-*`, `.agent-pilot-virtual-cursor`, `.agent-pilot-toast`) and caps gracefully (`{ success: true, settled: false, timedOut: true }`) on continuous tickers/animations or late mutations near timeout.
  - Upgraded `cursorWait.waitFor` to wake via `MutationObserver` microtasks instead of waiting a full 100ms polling tick, retaining a safety poll interval for pure CSS visibility transitions.
  - Exposed `--settle`, `--quiet-ms`, and `--settle-timeout` across CLI `wait` and inline-wait commands, plus MCP tool schemas and Code Mode (`pilot_search` / `pilot_execute`).
- **Borderless Screenshots & Video Recording with Optional Virtual Cursor (`extensions/background/screenshot-service.js`, `screenshot-annotator.js`, `devtools/video.mjs`, `extensions/background/agent-handlers/page-session.js`)**:
  - Added `showCursor` (default `false`) and `cursorTarget` on `browser_screenshot` / CLI (`--show-cursor`, `--cursor-target`), plus `showCursor` (default `false`) on `browser_screencast_start`.
  - Added `page.setCaptureOverlay` (`set_capture_overlay`) so the Agent Pilot viewport lock border is automatically hidden during screenshots and MP4 screencasts while keeping virtual cursor rendering opt-in.

### 🐛 Fixed
- **CLI Global `--format json` Override (`cli/cli/commands_page.go`, `cli/cli/commands_cdp.go`)**: Fixed `open`, `navigate`, `click`, `key`, and `emulate` defaulting local `format` to `"text"`, which previously shadowed the global `--format json` flag.

---

## [1.6.3] - 2026-12-26

### 🐛 Fixed
- **Preserve Tab Group Case & Color (`extensions/background/tab-manager.js`)**: `assignTabToAgentGroupInner` now preserves an existing Agent Pilot Tab Group when follow-up calls omit an explicit `agentName`/`groupName` (carrying only a lowercased scoped `agentId`) and matches existing group titles case-/separator-insensitively so colored groups like `🤖 R3-Security` (red) are never split into duplicate lowercased groups.
- **Allow Antigravity Brain Scratch Eval Output (`cli/bridge/upload.go`)**: Added `~/.gemini/antigravity/brain` as an allowed root in `isWithinAllowedEvalOutputRoot` so `browser_evaluate` `filePath` writes cleanly to conversation scratch directories while keeping `mcp_config.json`, inner dot-directories (`.system_generated/`, `.env`), and executable extensions strictly blocked.
- **Isolated Context `id` Alias & Validation (`devtools/browser.mjs`)**: `contexts.create` and `contexts.list` now return `id: contextId` alongside `contextId`, and `contexts.close` reports a clear `Missing required parameter 'contextId'` error when omitted.

### 🔄 Changed
- **Default DevTools Artifacts to OS Temp Dir (`devtools/artifacts.mjs`)**: Changed default `artifactRoot` from `~/.agent-pilot/artifacts` to `<os.tmpdir()>/agent-pilot/artifacts` so temporary screenshots, MP4 recordings, traces, Lighthouse reports, and heap snapshots reclaim automatically on reboot (override via `AGENT_PILOT_ARTIFACT_DIR` or pass explicit paths for long-term artifacts).
- **Visible-First Parallel Subagent & Storage Guidance (`cli/mcp/codemode_tools.go`, `cli/mcp/tools.go`, `cli/mcp/tools_devtools.go`, `skills/agent-pilot/`, `docs/DEVTOOLS.md`)**: Updated schemas, skill docs, and examples to prefer visible Chrome Extension Tab Groups when parallel subagents share one login (reserving `createContext` for separate cookies/RBAC, defaulting to visible `headless: false`) and default temporary media captures to the OS temp directory.

---

## [1.6.2] - 2026-12-26

### 🐛 Fixed
- **Strict Per-Group Tab Reuse & Concurrency Reservation (`extensions/background/tab-manager.js`, `extensions/background/agent-handlers/tabs.js`)**: `findReusableAgentTab` now strictly scopes reuse to the caller's target Chrome Tab Group (`groupTitlesMatch`, case- and separator-insensitive) so concurrent subagents never hijack or pull tabs from another group — even when older MCP clients send a shared `agentId`. Added atomic `pendingReuseTabIds` reservation so concurrent `tabs.create` calls targeting the same group never double-book one idle tab.
- **Cross-Session Keep-Alive Re-Adoption & User-Close Recovery (`extensions/background/bridge-commands.js`, `extensions/background/agent-handlers/tabs.js`)**: Added `canAdoptSameGroupTab` and `recordAgentTab` `forceOwner` so idle tabs kept open in a named group (`🤖 <AgentName>`) are cleanly re-adopted across sessions/restarts (without stealing sibling scopes from the same live MCP process). When the user closes a kept tab (including mid-flight before `chrome.tabs.update`), `tabs.create` transparently creates a fresh tab in that exact group.
- **MCP `:run_<n>` Ephemeral ID Parsing (`extensions/background/constants.js`)**: Added `parseMcpAgentId` so `resolveAgentGroupSpec` maps ephemeral `:run_<n>` concurrent runs back to default `🤖 Agent Pilot` instead of leaking raw IDs as tab group titles.

### 🔄 Changed
- **Keep-Alive Tab Guidance (`cli/mcp/codemode_tools.go`, `cli/mcp/tools.go`, `skills/agent-pilot/`)**: Updated MCP tool descriptions, `SKILL.md`, `references/mcp.md`, and `examples/codemode-examples.js` so agents leave their group's primary tab open for reuse instead of wrapping it in `finally { pilot.closeTab(...) }`, while still closing extra `newTab: true` tabs and isolated headless contexts (`pilot.closeContext`).

---

## [1.6.1] - 2026-12-26

### 🐛 Fixed
- **Extension screenshot `overwrite` parity & safety guards (`cli/bridge/screenshot.go`, `cli/mcp/dispatch.go`)**: Added `SaveScreenshotDataURLWithOptions` so extension captures honor `overwrite` consistently with isolated DevTools captures (`O_EXCL` when `overwrite: false`, refusing symbolic links and directories when `overwrite: true`).
- **Parent-to-subagent isolated context cleanup (`devtools/browser.mjs`, `devtools/runner.mjs`)**: Added `Browsers.owns(entryOwner, callerOwner)` so parent MCP sessions can list and close leaked child contexts (`<parent>:<subagent>` / `<parent>:run_*`) while keeping sibling subagents and foreign sessions strictly isolated.
- **MCP affinity fallback & orphan pruning (`cli/mcp/dispatch.go`, `cli/mcp/codemode_exec.go`)**: Added `contextId` affinity fallback when a `tabId` is untracked, pruned child tab identities and `agentLastTabId` on `closeContext`, and tracked implicitly created `isolatedContext` instances plus child-tab cleanup in Code Mode (`unclosedContextIds` / `unclosedTabIds`).

---

## [1.6.0] - 2026-12-25

### ⚠️ Breaking Change (Default MCP Mode)
- **Pure-Go MCP Code Mode is now the default for `agent-pilot mcp`**:
  - Running `agent-pilot mcp` (with no `--mode` flag and `AGENT_PILOT_MCP_MODE` unset) now launches **Code Mode** (2 sandboxed tools: `pilot_search`, `pilot_execute`, **96.9% smaller `tools/list` schema**, zero Node.js required).
  - Existing MCP configs with `"args": ["mcp", "--mode", "code"]` remain 100% compatible; new configs can be shortened to `"args": ["mcp"]`.
  - **Migration for Classic Mode (68 discrete `browser_*` tools):** pass `"args": ["mcp", "--mode", "classic"]` or set `AGENT_PILOT_MCP_MODE=classic`.

### 🌟 Added
- **`export-mcp --mode code|classic` (`cli/mcp/export.go`, `scripts/export_mcp.mjs`)**:
  - `agent-pilot export-mcp` now accepts `--mode code|classic` (default: `code`) and automatically prunes stale `*.json` schema files from other modes.
  - `npm run export:mcp` exports the 68 authoritative Classic schemas into `mcp/agent-pilot/` (repo SSOT) and the 2 Code Mode schemas (`pilot_search.json`, `pilot_execute.json`) into `~/.gemini/antigravity/mcp/agent-pilot/` without clobbering local Code Mode setups.
- **Parallel Subagent Isolation & Concurrency Hardening (`cli/mcp/codemode_exec.go`, `cli/mcp/dispatch.go`, `extensions/background/tab-manager.js`, `devtools/`)**:
  - Added optional `agentName` and `agentColor` scoping on `pilot_execute` (plus automatic ephemeral run scoping when concurrent runs share one session) so parallel subagents get isolated Chrome Tab Groups and per-agent tab affinity.
  - Hardened tab reuse to skip busy tabs (`tabLockStates.autoCount > 0`) and serialized per-window tab-group updates (`runInWindowGroupQueue`).
  - Added single-flight DevTools browser launch (`Browsers.browser()`), HTTP bridge connection-pool tuning (`MaxIdleConnsPerHost: 64`), and safe `overwrite` support for screenshots/artifacts (refusing symlinks, non-regular files, and `.git` paths).

### 🔄 Changed
- **Simplified Installers, Commands & Docs**: Updated `bin/agent-pilot.mjs`, OS installer scripts (`install.sh` / `install.ps1`), templates, skills, `llms.txt`, and EN/VI guides to use `"args": ["mcp"]` by default and documented `--no-service` for single-IDE MCP-only users (who can rely on MCP's built-in Embedded Bridge).

---

## [1.5.2] - 2026-12-25

### 🔄 Changed
- **Ungroup Before Closing Tabs (`safelyRemoveTab`)**: All 4 tab-closing paths (`tabs.remove`, batch `close`, `session.end`, and `close_tab`) now call `chrome.tabs.ungroup(tabId)` before `chrome.tabs.remove(tabId)` so Chromium dissolves empty tab groups instead of saving/pinning stale groups onto the Bookmarks Bar.
- **Automatic Per-Agent Tab Reuse**: `tabs.create` / `browser_open_tab` now reuses an agent session's existing open tab in-place by default (`reused: true`, strict isolation across different `agentId`s); pass `newTab: true` / `--new-tab` (or `reuse: false`) to open a separate parallel tab. Updated CLI (`--reuse`, `--new-tab`) and Code Mode / skill instructions to reuse one tab across turns and close only when the entire task finishes.
- **Strict Background Focus Preservation**: Added per-window active tab restoration (`getWindowActiveTabMap`) when creating background tabs and tightened `browser_open_tab` / `pilot_execute` guidance to forbid passing `active: true` for routine browsing or screenshots (only when requested or measuring Web Vitals).

### 🛠️ Fixed
- **First-Tab Ownership Race Condition (`pendingGroupingTabIds`)**: Prevented `chrome.tabs.onUpdated` from clearing `ownerAgentId` when Chrome emits the empty initial title of a brand-new tab group before `chrome.tabGroups.update` finishes naming it.

---

## [1.5.1] - 2026-12-25

### 🔄 Changed
- **Unified `~/.agent-pilot` Default Install Root Across All 3 OSes**:
  - `npx -y github:ducconit/agent-pilot install` and OS bundle installers (`install.sh` / `install.ps1`) now install into `~/.agent-pilot` (`%USERPROFILE%\.agent-pilot` on Windows): native binary at `~/.agent-pilot/bin/agent-pilot(.exe)` and unpacked Chrome extension at `~/.agent-pilot/extensions` (removing the extra `/bundle/` nesting and non-destructively preserving `inbox/` and `artifacts/` on upgrade).
  - Automatically and idempotently adds `~/.agent-pilot/bin` to `PATH` (`.bashrc`, `.zshrc`, `.profile`, `fish`, and Windows User `PATH`), with opt-out flag `--no-path`.
- **Service Binary Priority Fix (`cli/service/service.go`)**:
  - `candidateBinaryPaths` now prioritizes `~/.agent-pilot/bin` ahead of legacy `~/.local/bin`, `%LOCALAPPDATA%\Programs\agent-pilot`, and `~/.agk/bin`, preventing `service install` from binding to an older binary.
- **Documentation & Skill Sync**:
  - Updated all EN/VI installation docs, 3 OS auto-install prompts, OS bundle guides, `skills/agent-pilot/references/setup.md`, and `release.yml` to reflect the unified `~/.agent-pilot` layout (and fixed stale `install-skill --all` → `skill install --force` in `ANTIGRAVITY_INTEGRATION.md`).

---

## [1.5.0] - 2026-12-25

### 🌟 Added
- **Zero-Dependency `npx -y github:ducconit/agent-pilot install` Launcher (`bin/agent-pilot.mjs`)**:
  - Auto-detects OS/arch (`linux-x64`, `darwin-arm64`, `win32-x64`), downloads the matching GitHub Release bundle + `checksums.txt`, verifies SHA-256, extracts with a pure-Node Zip-Slip-safe extractor, strips macOS quarantine, installs the native binary into `PATH`, starts the background daemon, and installs the skill.
  - Also supports direct passthrough (`npx -y github:ducconit/agent-pilot mcp --mode code`) while keeping `stdout` strictly clean for JSON-RPC.
- **Pure-Go MCP Code Mode (`--mode code` / `AGENT_PILOT_MCP_MODE=code`)**:
  - Embedded `github.com/grafana/sobek` Pure-Go JavaScript engine (zero Node.js, zero CGo) exposing just 2 compact MCP tools — `pilot_search` and `pilot_execute` — cutting `tools/list` minified payload from `67,620 B` (~16,905 tokens) to `2,077 B` (~519 tokens, **-96.9%**).
  - Auto-derived SDK catalog (`cli/mcp/codemode_catalog.go`) built directly from the authoritative `mcpTools` registry (68 unique `pilot.<camelCase>` methods, zero schema drift) with category index, keyword search, and exact-name TypeScript-style docs.
  - Hardened per-execution sandbox (`cli/mcp/codemode_exec.go`): fresh VM per run, zero host OS/FS/network globals (`pilot.*` + bounded `console` only), `SetMaxCallStackSize(128)`, hard `vm.Interrupt` timeout (`100ms–300s`, default `60s`), call-quota cap (`maxCalls`, default `150`, max `500`), script/log/output byte caps, `pilot.sleep(ms)` interruptible wait, `pilot.call(name, params?)`, `pilot.methods()`, `unclosedTabIds` + `failedCall` tracking, and `bridge.SanitizeData` redaction on the response envelope.
  - Supports both synchronous (`pilot.openTab(...)`) and `await` syntax inside `(async () => { ... })()`.
  - Added unit and multi-agent race tests (`cli/mcp/codemode_test.go`, `cli/cli/mcp_mode_test.go`), updated skill references, and added 6 copy-paste patterns in `skills/agent-pilot/examples/codemode-examples.js` (including Playwright `.spec.ts` export via Recorder).
- **Standard `llms.txt` & `llms-full.txt` Generation**:
  - Added zero-dependency `scripts/generate_llms_txt.mjs` wired into `npm run docs:build` to emit `llms.txt`, `llms-full.txt`, `vi/llms.txt`, `vi/llms-full.txt`, and clean `.md` mirrors on GitHub Pages.
  - Added 3 OS-specific 1-prompt AI agent auto-install recipes (Linux, macOS, Windows) recommending MCP Code Mode across EN/VI docs.

### 🛠️ Fixed
- **Screenshot Format Auto-Inference & Isolated Context Support**: `devtools/pages.mjs` and `devtools/artifacts.mjs` now support `png`, `jpeg`, and `webp` (including `.jpg`/`.jpeg` aliases) and auto-infer format from the output file extension in both the DevTools runtime and Chrome extension (`extensions/background/screenshot-service.js`).
- **CDP Background-Tab Resilience**: Auto-evicts stale `attachedTabs` on `not attached` / `no debugger` errors and retries; adds safe `captureVisibleTab` activate-and-restore fallback when a third-party extension iframe blocks CDP on unfocused windows (plus opt-in `bringToFront: true` / `--bring-to-front`).

### 🔄 Changed
- Moved build-only packages (`lighthouse`, `puppeteer-core`, `ws`) to `devDependencies` so `npx -y github:ducconit/agent-pilot install` installs with zero runtime npm dependencies.

---

## [1.4.0] - 2026-11-02

### 🌟 Added
- **Native Set-of-Marks (SoM) Visual Overlay**:
  - Automatically overlays high-contrast interactive element badges (`@1, @2, @3...`) and bounding boxes directly onto captured screenshots.
  - **Zero Page DOM Mutation**: Rendered 100% on `OffscreenCanvas` in the background Service Worker, eliminating CSS layout distortion, mutation observer triggers, and bot detection risks.
  - Supported via CLI flag `--annotate-interactive` (or `-i`) on `agent-pilot screenshot`.
  - Customizable color themes via `--som-color` (or `somColor`: `amber`, `cyan`, `green`, `red`, `purple`).
  - Supported in MCP via `browser_screenshot(annotateInteractive=true, somColor="amber")`.
- **Smart DOM Pruning & Collision Filtering**:
  - Upgraded `dom-inspector.js` to automatically filter out non-clickable elements with `pointer-events: none`.
  - 3-point collision and occlusion detection using `document.elementFromPoint` (sampling element center and opposite corners) to prune elements obscured behind modal dialogs, backdrops, and sticky overlays.
  - Fully immune to false-positives when target elements contain child SVGs/icons or when covered by Agent Pilot's internal UI overlays (`[id^='agent-pilot']`).
  - Bounding box top-left coordinates (`bounds: { x, y, width, height }`) and viewport metadata (`viewport`, `scrollX`, `scrollY`) added to JSON snapshot output alongside `rect` (center x, y) for 100% backward compatibility.
- **Dual-Mode Snapshot**:
  - Added `includeScreenshot: true` (`--screenshot` / `-s`) to `agent-pilot snapshot` and MCP `browser_snapshot`.
  - Enables AI Coding Agents to receive both compact accessibility text tree and Set-of-Marks annotated screenshot in a single tool round-trip.
- **Automated Verification Suite**:
  - Added `test/unit/core/som_annotation.test.mjs` with 5 automated test cases covering SoM canvas rendering, custom color themes, JSON bounds, pointer-events pruning, and backdrop occlusion.
  - Verified 100% pass across all 8 unit test modules and 4 core E2E browser test suites.

### 🔄 Changed
- Updated Go CLI parameter parsers and Cobra commands for `screenshot` and `snapshot`.
- Updated MCP server tool schemas in `cli/mcp/tools.go` for `browser_screenshot` and `browser_snapshot`.
- Updated Agent Skills documentation (`skills/agent-pilot/SKILL.md`) with Set-of-Marks prompt engineering recipes.
- Version bump to `1.4.0` across extension manifest, service worker constants, and packaging manifests.

---

## [1.3.0] - 2026-10-31

### 🌟 Added
- **Visual Feedback Studio**: In-page HUD overlay for pinning bug reports, region annotations, and exporting markdown reproduction prompts.
- **Side Panel Control Center**: 5-format eyedropper (HEX, RGB, RGBA, HSL, OKLCH), agent session monitor, and manual reconnect.
- **Chrome DevTools Protocol (CDP) Hardware Capture**: Background tab screenshots, console interception, and network request monitoring without stealing user focus.
- **Tab Group Isolation**: Strict security containment inside `🤖 Agent Pilot` tab groups to protect user personal tabs.

---

## [1.2.1] - 2026-10-25

### 🛠️ Fixed
- Resolved focus stealing race conditions when running concurrent agent sessions.
- Fixed clipboard delegate permissions in Linux headless environments with Xvfb.

---

## [1.2.0] - 2026-10-15

### 🌟 Added
- Multi-platform Go CLI standalone engine with dual-mode port forwarding (Port 58765).
- Model Context Protocol (MCP) server support for Claude Code, Cursor, Windsurf, and Google Antigravity.
- Dual-layer secret sanitization engine redacting 13 regex patterns and 23 sensitive property keys.
