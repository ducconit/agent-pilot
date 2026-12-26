# ⚡ Chrome DevTools Protocol (CDP) Guide in Agent Pilot

The **Chrome DevTools Protocol (CDP)** provides low-level communication directly with Chromium via Manifest V3's `chrome.debugger` API.

---

## 1. Modular Architecture (`cdp-manager.js` Barrel)

`extensions/background/cdp-manager.js` re-exports focused modules:
- `cdp-connection.js`: attach/detach lifecycle, `enableCdpDomains`, and parallel `reconcileDebuggerState`.
- `cdp-events.js`: `Runtime`, `Log`, `Network`, and `Page` event capture with ring-buffer limits.
- `cdp-input.js`: trusted mouse clicks, `dispatchCdpMouseDrag`, standalone modifiers, and key chords.
- `cdp-page.js`: upload validation (path blocklist + slash normalization), dialog handling, navigation helpers.
- `cdp-emulation.js` & `cdp-performance.js`: device/network/CPU/theme emulation and metrics.

---

## 2. Attachment Lifecycle & `about:blank` Pre-Attach

New HTTP(S) tabs open at **`about:blank`**, attach CDP **before** calling `chrome.tabs.update(url)`, and then join their target Chrome Tab Group — capturing initial-load `404`/`500` requests and console errors on the **first load** without reloading.

```javascript
// Attach CDP (Protocol v1.3) in cdp-connection.js
await chrome.debugger.attach({ tabId }, "1.3");
// Re-checks attachedTabs.has(tabId) after enabling domains
await enableCdpDomains(tabId);
```

- **Enabled domains:** `Runtime.enable`, `Log.enable`, `Network.enable`, `Performance.enable`, `Page.enable`.
- **`Console.enable` is intentionally omitted** in `cdp-connection.js`: all console output and uncaught exceptions are captured cleanly via `Runtime.consoleAPICalled` and `Log.entryAdded` without duplicating legacy `Console.messageAdded` entries.
- **`reconcileDebuggerState`:** Reconciles debugger attachment states across tabs in parallel via `Promise.allSettled`.

> [!NOTE]
> **Chrome Infobar:** Chromium shows `"Agent Pilot is debugging this browser"` while a debugger is attached to a tab.

---

## 3. Exploited DevTools Domains

### 3.1 Runtime & Log Domains (Console & Exceptions)
Captures `console.log`/`warn`/`error`/`info`/`table` via `Runtime.consoleAPICalled` (with stack traces) and browser/network entries via `Log.entryAdded`.

### 3.2 Network Domain
Tracks `Network.requestWillBeSent`, `Network.responseReceived`, `Network.loadingFinished`, and `Network.loadingFailed` (including CORS, aborted, and DNS errors).

### 3.3 Performance Domain
Queries `Performance.getMetrics` for `JSHeapUsedSize`, `JSHeapTotalSize`, `Nodes`, `LayoutCount`, and `RecalcStyleCount`.

### 3.4 Input Domain (Trusted Mouse, Drag & Keyboard)
Dispatches hardware-level trusted events (`isTrusted: true`) required for **cross-origin `<iframe>`s, HTML5 `<canvas>`, WebGL, and drag-and-drop boards**:

- **Coordinate-only `page.drag` auto-selects `via: "cdp"`** and forwards `button` and `holdMs`.
- **Dynamic timeout scaling (`cli/bridge/timeout.go`):** `page.drag` scales timeout automatically between **`25s` and `120s`** based on `steps` and `holdMs`.
- **Safe release guarantee:** `dispatchCdpMouseDrag` wraps pointer moves in `try { ... } finally { mouseReleased }` so interrupted drags never leave a stuck mouse button.
- **Frame-budget step pacing:** Avoids spamming the renderer during long drags while keeping motion smooth for `<canvas>` drag handlers.
- **Standalone modifiers supported:** `shift`, `control`, `ctrl`, `alt`, `meta`.

```javascript
await dispatchCdpMouseClick(tabId, x, y, { button: "left", clickCount: 1 });
await dispatchCdpMouseDrag(tabId, fromX, fromY, toX, toY, {
  steps: 10,
  holdMs: 800,
  button: "left"
});
```

### 3.5 Page Domain (Borderless Capture & `fromSurface: true`)
- `Page.captureScreenshot` always sets **`fromSurface: true`** and omits `captureBeyondViewport` for visible viewports, preventing background resized-tab stalls (`>3000ms` timeout → `57–64ms`).
- `page.setCaptureOverlay` temporarily suppresses Agent Pilot's viewport lock border during screenshots and MP4 screencasts; virtual cursor rendering is strictly opt-in (`showCursor: true`).
- `captureBeyondViewport: true` is preserved on full-page CDP retries.

---

## 4. Upload Security & Diagnostics
- `cdp-page.js` normalizes slashes (`//` collapse) and blocks sensitive paths (`.env`, `.npmrc`, `.netrc`, `/.config/`, `/.docker/`, `/dev/`, `id_rsa`, `authorized_keys`).
- Check debugger status: `agent-pilot cdp status --tab <id>`.
- Explicit errors: `ensureCdpAttached()` throws `CDP_UNAVAILABLE: <reason>` instead of silently falling back when `--via cdp` is requested.
