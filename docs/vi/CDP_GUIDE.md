# ⚡ Hướng Dẫn Chrome DevTools Protocol (CDP) Trong Agent Pilot

**Chrome DevTools Protocol (CDP)** cung cấp giao tiếp cấp thấp trực tiếp với nhân Chromium thông qua API `chrome.debugger` chuẩn Manifest V3.

---

## 1. Kiến Trúc Mô-Đun (`cdp-manager.js` Barrel)

`extensions/background/cdp-manager.js` tái xuất khẩu các mô-đun tách biệt:
- `cdp-connection.js`: vòng đời attach/detach, `enableCdpDomains` và `reconcileDebuggerState` song song.
- `cdp-events.js`: thu thập sự kiện `Runtime`, `Log`, `Network`, `Page` kèm ring-buffer giới hạn.
- `cdp-input.js`: click chuột tin cậy, `dispatchCdpMouseDrag`, phím modifier độc lập và tổ hợp phím.
- `cdp-page.js`: kiểm duyệt upload (chặn đường dẫn nhạy cảm + chuẩn hóa dấu `/`), xử lý dialog, điều hướng.
- `cdp-emulation.js` & `cdp-performance.js`: giả lập thiết bị/mạng/CPU/theme và đo hiệu năng.

---

## 2. Vòng Đời Gắn CDP & Pre-Attach Trên `about:blank`

Tab HTTP(S) mới luôn mở ở **`about:blank`**, gắn CDP **trước khi** gọi `chrome.tabs.update(url)`, rồi mới đưa vào Tab Group — đảm bảo bắt trọn lỗi mạng `404`/`500` và lỗi console ngay **lần tải đầu tiên** mà không cần reload.

```javascript
// Gắn CDP (Protocol v1.3) trong cdp-connection.js
await chrome.debugger.attach({ tabId }, "1.3");
// Kiểm tra lại attachedTabs.has(tabId) sau khi bật domains
await enableCdpDomains(tabId);
```

- **Các domain được bật:** `Runtime.enable`, `Log.enable`, `Network.enable`, `Performance.enable`, `Page.enable`.
- **`Console.enable` được chủ đích lược bỏ** trong `cdp-connection.js`: mọi log console và exception đều được bắt đầy đủ qua `Runtime.consoleAPICalled` và `Log.entryAdded`, tránh trùng lặp với `Console.messageAdded` cũ.
- **`reconcileDebuggerState`:** Đồng bộ lại trạng thái attach của các tab song song bằng `Promise.allSettled`.

> [!NOTE]
> **Thanh thông báo Chrome:** Chromium tự hiển thị `"Agent Pilot is debugging this browser"` khi debugger đang gắn vào tab.

---

## 3. Các DevTools Domain Được Khai Thác

### 3.1 Runtime & Log (Console & Exceptions)
Bắt `console.log`/`warn`/`error`/`info`/`table` qua `Runtime.consoleAPICalled` (kèm stack trace) và cảnh báo trình duyệt qua `Log.entryAdded`.

### 3.2 Network Domain
Theo dõi `Network.requestWillBeSent`, `Network.responseReceived`, `Network.loadingFinished` và `Network.loadingFailed` (kể cả CORS, bị hủy, lỗi DNS).

### 3.3 Performance Domain
Truy vấn `Performance.getMetrics` để lấy `JSHeapUsedSize`, `JSHeapTotalSize`, `Nodes`, `LayoutCount` và `RecalcStyleCount`.

### 3.4 Input Domain (Chuột, Kéo Thả & Bàn Phím Tin Cậy)
Phát sự kiện cấp hệ thống (`isTrusted: true`), bắt buộc cho **`<iframe>` cross-origin, HTML5 `<canvas>`, WebGL và bảng kéo thả**:

- **`page.drag` chỉ truyền tọa độ tự động chọn `via: "cdp"`** và chuyển tiếp `button`, `holdMs`.
- **Timeout động (`cli/bridge/timeout.go`):** `page.drag` tự scale timeout trong khoảng **`25s..120s`** theo `steps` và `holdMs`.
- **Đảm bảo nhả chuột:** `dispatchCdpMouseDrag` bọc `try { ... } finally { mouseReleased }` để thao tác bị gián đoạn không bao giờ treo nút chuột.
- **Điều nhịp theo frame:** Giữ chuyển động mượt cho các canvas drag handler mà không làm nghẽn renderer.
- **Hỗ trợ modifier độc lập:** `shift`, `control`, `ctrl`, `alt`, `meta`.

```javascript
await dispatchCdpMouseClick(tabId, x, y, { button: "left", clickCount: 1 });
await dispatchCdpMouseDrag(tabId, fromX, fromY, toX, toY, {
  steps: 10,
  holdMs: 800,
  button: "left"
});
```

### 3.5 Page Domain (Chụp Không Viền & `fromSurface: true`)
- `Page.captureScreenshot` luôn đặt **`fromSurface: true`** và bỏ `captureBeyondViewport` khi chụp khung nhìn hiện tại, triệt tiêu lỗi treo tab nền đổi kích thước (`>3000ms` timeout → `57–64ms`).
- `page.setCaptureOverlay` tạm ẩn viền khóa viewport của Agent Pilot khi chụp ảnh/quay MP4; con trỏ ảo chỉ hiện khi opt-in (`showCursor: true`).
- `captureBeyondViewport: true` được giữ nguyên khi retry CDP cho ảnh toàn trang.

---

## 4. Bảo Mật Upload & Chẩn Đoán
- `cdp-page.js` chuẩn hóa dấu gạch chéo (`//`) và chặn đường dẫn nhạy cảm (`.env`, `.npmrc`, `.netrc`, `/.config/`, `/.docker/`, `/dev/`, `id_rsa`, `authorized_keys`).
- Kiểm tra trạng thái: `agent-pilot cdp status --tab <id>`.
- Lỗi tường minh: `ensureCdpAttached()` ném `CDP_UNAVAILABLE: <reason>` thay vì fallback âm thầm khi gọi `--via cdp`.
