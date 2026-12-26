# 🔬 Advanced DevTools & Diagnostics

The release binary ships as a self-contained static executable (`~77 MB`) with a pruned embedded DevTools runtime (`runtime.zip` `~59 MB`, `116` packages, lazy-loaded Lighthouse). Target machines need only Chrome, the extension, and the OS binary — **zero Node.js, npm, or FFmpeg installation required**.

On first use of an advanced DevTools capability, the server extracts the runtime into an isolated cache directory and starts it automatically. Basic extension commands keep running directly without spinning up the runtime.

---

## 1. DevTools Capabilities & Tools

| Tool | Capability |
| :--- | :--- |
| `browser_get_css_styles` | Matched rules, inline/inherited styles, specificity, `!important`, layers, media/supports/container/scope queries, source positions, computed styles (paginated). |
| `browser_lighthouse_audit` | Real Lighthouse audits (Performance, Accessibility, Best Practices, SEO) returning category scores + failing audits (`limit: 10`) inline and HTML/JSON reports. |
| `browser_lighthouse_analyze_audit` | Deep dive by `auditId`: root causes, item tables, affected DOM nodes; re-reads JSON reports across restarts. |
| `browser_performance_trace` | Full raw traces (`.json`/`.json.gz`) without 2,000-event caps; `cleanupAbortedCommand` avoids clearing unrelated global traces. |
| `browser_performance_analyze_insight` | DevTools trace engine insights: LCP breakdown, CLS, render-blocking resources, trace events. |
| `browser_screencast_start` / `browser_screencast_stop` | Native Chrome `Page.startScreenRecording` MP4 capture (**zero FFmpeg**; lock border always hidden; **`showCursor: false` default**, opt-in `true`). |
| `browser_create_context` / `browser_list_contexts` / `browser_close_context` | True isolated browser contexts (independent cookies, localStorage, IndexedDB, service workers); work even without Chrome extension attached. |
| `browser_service_workers` | List active service workers, evaluate async JS, read console logs/errors, send CDP commands, detach. |
| `browser_accessibility_snapshot` | Real Chrome accessibility tree with roles, names, states, and backend DOM node IDs. |
| `browser_devtools_status` | Inspect embedded runtime version and readiness without system `node` on `PATH`. |
| `browser_analyze_heapsnapshot` | V8 `.heapsnapshot` constructor summaries, retainers, dominators, duplicate strings, diff comparison, and **ReDoS-safe `/regex/` filtering**. |
| `browser_webauthn` | Enable virtual WebAuthn/Passkey authenticators (`ctap2`, `internal`) for passwordless auth testing. |
| `browser_list_3p_developer_tools` / `browser_execute_3p_developer_tool` | Discover/invoke page-exposed `devtoolstooldiscovery` tools without escalating privileges. |
| `browser_list_webmcp_tools` / `browser_execute_webmcp_tool` | Discover/execute page-exposed WebMCP tools via Puppeteer WebMCP runtime. |
| `browser_get_os_app_state` / `browser_install_pwa` / `browser_launch_pwa` / `browser_uninstall_pwa` | Inspect and manage PWAs via browser-scoped `PWA.*` CDP domain. |
| `browser_get_network_request` | Retrieve request/response bodies and export `.network-request` / `.network-response` artifacts. |
| `browser_recorder_*` | Record, replay, edit, measure, export/import Chrome DevTools Recorder JSON flows (**Playwright TS** via `browser_recorder_export`). |
| `browser_manage_extensions` | `list`, `setEnabled`, `toggle`, `install`, `reload`, `triggerAction`, `uninstall`. |

---

## 2. Artifact Storage, `overwrite` Safety & Path Confinement

- **Default directory:** Omitting `path` / `filePath` writes artifacts to `<os.tmpdir()>/agent-pilot/artifacts/` (auto-reclaimed on reboot). Override via **`AGENT_PILOT_ARTIFACT_DIR`**.
- **Symlink-safe output confinement (`devtools/artifacts.mjs`):** `validateSafeOutputPath` confines writes to the workspace, OS temp dir, or `AGENT_PILOT_ARTIFACT_DIR`, rejecting symlinks, directories, and `.git` paths.
- **Safe read confinement:** `validateSafeReadPath` enforces `lstat` regular-file checks, byte caps, and `gunzip` `maxOutputLength` when re-reading trace/report/heap files.
- **`overwrite` flag:** Both extension and isolated screenshots honor `overwrite` consistently (`O_EXCL` when `overwrite: false`; refuses symlinks/directories when `overwrite: true`).
- **Note on Native Host CWD:** When spawned by Chrome, write outputs to `/tmp/...` or `AGENT_PILOT_ARTIFACT_DIR` if the host rejects a repo-relative path.

---

## 3. MCP Usage Examples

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

## 4. Environment Emulation & Isolated Contexts

`browser_emulate` configures CPU throttling, network conditions (`offline`/`slow-3g`/`slow-4g`/custom), dark/light theme, reduced motion, forced colors, geolocation, UA/client hints, extra HTTP headers, locale, timezone, and viewport/mobile/touch/DPR.

```json
{"tool":"browser_create_context","arguments":{"name":"account-a"}}
{"tool":"browser_open_tab","arguments":{"url":"https://example.com/login","contextId":"<contextId>"}}
{"tool":"browser_close_context","arguments":{"contextId":"<contextId>"}}
```

---

## 5. CLI Commands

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

## 6. Runtime Footprint & Building

`npm run build:cli` runs `scripts/build_devtools_runtime.mjs` (deterministic `package-lock.json` BFS closure of `116` packages, lazy-loaded Lighthouse):
- `cli/agent-pilot` static binary (`CGO_ENABLED=0`): **`~77 MB`**
- Embedded `cli/devtools/payload/runtime.zip`: **`~59 MB`** (gitignored)
- Uncompressed payload: **`~199 MB` (`7,053` files)**

Running bare `go build` without preparing the embedded runtime produces a basic developer binary without DevTools features.
