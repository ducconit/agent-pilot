import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { outputPath } from "../../../devtools/artifacts.mjs";
import { resolveDevtoolsScreenshotFormat } from "../../../devtools/pages.mjs";
import { screencast } from "../../../devtools/video.mjs";
import { attachedTabs } from "../../../extensions/background/constants.js";
import { normalizeScreenshotFormat, captureTabScreenshot } from "../../../extensions/background/screenshot-service.js";

console.log("==================================================================");
console.log("🧪 KIỂM THỬ: SCREENSHOT FORMAT INFERENCE & CDP FALLBACK RESILIENCE");
console.log("==================================================================");

const TINY_PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_B64}`;

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log(`✅ PASS: ${name}`);
  passed++;
}

// 1. outputPath accepts string or array of allowed extensions
await test("1. devtools/artifacts outputPath supports array extensions", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ap-shot-test-"));
  try {
    const jpgPath = await outputPath(path.join(tmpDir, "a.jpg"), [".jpg", ".jpeg"], "screenshot");
    assert.ok(jpgPath.endsWith(".jpg"));
    const jpegPath = await outputPath(path.join(tmpDir, "b.jpeg"), [".jpg", ".jpeg"], "screenshot");
    assert.ok(jpegPath.endsWith(".jpeg"));
    const webpPath = await outputPath(path.join(tmpDir, "c.webp"), [".webp"], "screenshot");
    assert.ok(webpPath.endsWith(".webp"));
    await assert.rejects(
      () => outputPath(path.join(tmpDir, "d.gif"), [".jpg", ".jpeg"], "screenshot"),
      /Output file must end with \.jpg or \.jpeg/
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

// 2. resolveDevtoolsScreenshotFormat infers from path & honors explicit format
await test("2. resolveDevtoolsScreenshotFormat infers from path extension", () => {
  assert.deepEqual(resolveDevtoolsScreenshotFormat({}, "/tmp/out.webp"), {
    type: "webp", mimeType: "image/webp", quality: 85, allowedExts: [".webp"]
  });
  assert.deepEqual(resolveDevtoolsScreenshotFormat({}, "/tmp/out.jpg"), {
    type: "jpeg", mimeType: "image/jpeg", quality: 85, allowedExts: [".jpg", ".jpeg"]
  });
  assert.deepEqual(resolveDevtoolsScreenshotFormat({ format: "png" }, "/tmp/out.png"), {
    type: "png", mimeType: "image/png", quality: undefined, allowedExts: [".png"]
  });
  assert.deepEqual(resolveDevtoolsScreenshotFormat({ format: "webp", quality: 75 }, ""), {
    type: "webp", mimeType: "image/webp", quality: 75, allowedExts: [".webp"]
  });
});

// 3. normalizeScreenshotFormat infers format from file path extension when omitted
await test("3. extension normalizeScreenshotFormat infers format from path", () => {
  assert.equal(normalizeScreenshotFormat("", undefined, "/tmp/shot.webp").format, "webp");
  assert.equal(normalizeScreenshotFormat("", undefined, "/tmp/shot.jpg").format, "jpeg");
  assert.equal(normalizeScreenshotFormat("", undefined, "/tmp/shot.jpeg").format, "jpeg");
  assert.equal(normalizeScreenshotFormat("png", undefined, "/tmp/shot.webp").format, "png");
  assert.equal(normalizeScreenshotFormat("", undefined, "").format, "png");
});

// 4. Stale attachedTabs self-heals on "Debugger is not attached" error
await test("4. captureTabScreenshot self-heals stale debugger and retries", async () => {
  const prevChrome = globalThis.chrome;
  let attachCalls = 0;
  let sendCalls = 0;
  attachedTabs.clear();
  attachedTabs.add(77);

  globalThis.chrome = {
    runtime: { lastError: null },
    tabs: {
      get: async () => ({ id: 77, active: false, windowId: 1, width: 1280, height: 800 }),
    },
    debugger: {
      getTargets: (cb) => cb([]),
      attach: (_target, _ver, cb) => {
        attachCalls++;
        globalThis.chrome.runtime.lastError = null;
        cb();
      },
      sendCommand: (_target, method, _params, cb) => {
        if (method === "Page.captureScreenshot") {
          sendCalls++;
          if (sendCalls === 1) {
            globalThis.chrome.runtime.lastError = { message: "Debugger is not attached to the tab with id: 77." };
            cb(undefined);
            return;
          }
          globalThis.chrome.runtime.lastError = null;
          cb({ data: TINY_PNG_B64 });
          return;
        }
        globalThis.chrome.runtime.lastError = null;
        cb({});
      }
    }
  };

  try {
    const res = await captureTabScreenshot(77, { mode: "visible" });
    assert.equal(res.success, true);
    assert.equal(sendCalls, 2);
    assert.equal(attachCalls, 1);
  } finally {
    attachedTabs.clear();
    globalThis.chrome = prevChrome;
  }
});

// 5. Third-party extension iframe blocking CDP: focused window gives actionable hint
await test("5. captureTabScreenshot explains cross-extension CDP block cleanly", async () => {
  const prevChrome = globalThis.chrome;
  attachedTabs.clear();

  globalThis.chrome = {
    runtime: { lastError: null },
    windows: { get: async () => ({ id: 1, focused: true }) },
    tabs: {
      get: async () => ({ id: 88, active: false, windowId: 1, width: 1280, height: 800, url: "http://127.0.0.1:3000" }),
    },
    debugger: {
      getTargets: (cb) => cb([]),
      attach: (_target, _ver, cb) => {
        globalThis.chrome.runtime.lastError = { message: "Cannot access a chrome-extension:// URL of different extension" };
        cb();
      }
    }
  };

  try {
    await assert.rejects(
      () => captureTabScreenshot(88, { mode: "visible" }),
      /bringToFront: true.*isolated DevTools context/
    );
  } finally {
    attachedTabs.clear();
    globalThis.chrome = prevChrome;
  }
});

// 6. Unfocused window automatically activates, captures visible tab, and restores previous tab
await test("6. captureTabScreenshot auto-falls back on unfocused window and restores tab", async () => {
  const prevChrome = globalThis.chrome;
  attachedTabs.clear();
  const updated = [];

  globalThis.chrome = {
    runtime: { lastError: null },
    windows: { get: async () => ({ id: 1, focused: false }) },
    tabs: {
      get: async () => ({ id: 99, active: false, windowId: 1, width: 1280, height: 800, url: "http://127.0.0.1:3000" }),
      query: async () => [{ id: 10, active: true, windowId: 1 }],
      update: async (id, opts) => { updated.push({ id, ...opts }); },
      captureVisibleTab: (_winId, _opts, cb) => {
        globalThis.chrome.runtime.lastError = null;
        cb(TINY_PNG_DATA_URL);
      }
    },
    debugger: {
      getTargets: (cb) => cb([]),
      attach: (_target, _ver, cb) => {
        globalThis.chrome.runtime.lastError = { message: "Cannot access a chrome-extension:// URL of different extension" };
        cb();
      }
    }
  };

  try {
    const res = await captureTabScreenshot(99, { mode: "visible" });
    assert.equal(res.success, true);
    assert.equal(res.fallbackCapture, "visibleTab");
    assert.deepEqual(updated, [
      { id: 99, active: true },
      { id: 10, active: true }
    ]);
  } finally {
    attachedTabs.clear();
    globalThis.chrome = prevChrome;
  }
});

// 7. Focused window with bringToFront: true activates, captures, and restores previous tab
await test("7. captureTabScreenshot bringToFront: true works on focused window", async () => {
  const prevChrome = globalThis.chrome;
  attachedTabs.clear();
  const updated = [];

  globalThis.chrome = {
    runtime: { lastError: null },
    windows: { get: async () => ({ id: 1, focused: true }) },
    tabs: {
      get: async () => ({ id: 101, active: false, windowId: 1, width: 1280, height: 800, url: "http://127.0.0.1:3000" }),
      query: async () => [{ id: 11, active: true, windowId: 1 }],
      update: async (id, opts) => { updated.push({ id, ...opts }); },
      captureVisibleTab: (_winId, _opts, cb) => {
        globalThis.chrome.runtime.lastError = null;
        cb(TINY_PNG_DATA_URL);
      }
    },
    debugger: {
      getTargets: (cb) => cb([]),
      attach: (_target, _ver, cb) => {
        globalThis.chrome.runtime.lastError = { message: "Cannot access a chrome-extension:// URL of different extension" };
        cb();
      }
    }
  };

  try {
    const res = await captureTabScreenshot(101, { mode: "visible", bringToFront: true });
    assert.equal(res.success, true);
    assert.equal(res.fallbackCapture, "visibleTab");
    assert.deepEqual(updated, [
      { id: 101, active: true },
      { id: 11, active: true }
    ]);
  } finally {
    attachedTabs.clear();
    globalThis.chrome = prevChrome;
  }
});

// 8. captureTabScreenshot suppresses border & cursor before capture and restores on success & failure
await test("8. captureTabScreenshot suppresses and restores overlays on success and failure", async () => {
  const prevChrome = globalThis.chrome;
  attachedTabs.clear();
  attachedTabs.add(102);

  const messages = [];
  let shouldFail = false;

  globalThis.chrome = {
    runtime: { lastError: null },
    tabs: {
      get: async () => ({ id: 102, active: true, windowId: 1, width: 1280, height: 800 }),
      sendMessage: (_tabId, msg, cb) => {
        messages.push(msg);
        globalThis.chrome.runtime.lastError = null;
        cb({ success: true });
      },
      captureVisibleTab: (_winId, _opts, cb) => {
        messages.push({ action: "__capture__" });
        if (shouldFail) {
          globalThis.chrome.runtime.lastError = { message: "capture boom" };
          cb(undefined);
          return;
        }
        globalThis.chrome.runtime.lastError = null;
        cb(TINY_PNG_DATA_URL);
      }
    },
    debugger: {
      getTargets: (cb) => cb([]),
      sendCommand: (_target, method, _params, cb) => {
        if (method === "Page.captureScreenshot") {
          messages.push({ action: "__cdp_capture__" });
          if (shouldFail) {
            globalThis.chrome.runtime.lastError = { message: "cdp boom" };
            cb(undefined);
            return;
          }
          globalThis.chrome.runtime.lastError = null;
          cb({ data: TINY_PNG_B64 });
          return;
        }
        globalThis.chrome.runtime.lastError = null;
        cb({});
      }
    }
  };

  try {
    const okRes = await captureTabScreenshot(102, { mode: "visible" });
    assert.equal(okRes.success, true);
    assert.equal(messages[0].action, "set_capture_overlay");
    assert.equal(messages[0].scope, "screenshot");
    assert.equal(messages[0].active, true);
    assert.equal(messages[0].hideBorder, true);
    assert.equal(messages[0].hideCursor, true);
    assert.equal(messages[1].action, "__cdp_capture__");
    assert.equal(messages[2].action, "set_capture_overlay");
    assert.equal(messages[2].scope, "screenshot");
    assert.equal(messages[2].active, false);

    messages.length = 0;
    shouldFail = true;
    await assert.rejects(() => captureTabScreenshot(102, { mode: "visible" }), /capture boom|cdp boom/);
    assert.equal(messages[0].action, "set_capture_overlay");
    assert.equal(messages[0].active, true);
    assert.equal(messages.at(-1).action, "set_capture_overlay");
    assert.equal(messages.at(-1).active, false);
  } finally {
    attachedTabs.clear();
    globalThis.chrome = prevChrome;
  }
});

// 9. captureTabScreenshot with showCursor & cursorTarget triggers OffscreenCanvas annotation cleanly
await test("9. captureTabScreenshot showCursor annotates via OffscreenCanvas while suppressing DOM overlays", async () => {
  const prevChrome = globalThis.chrome;
  const prevOffscreen = globalThis.OffscreenCanvas;
  const prevCreateBitmap = globalThis.createImageBitmap;
  const prevFileReader = globalThis.FileReader;
  attachedTabs.clear();
  attachedTabs.add(103);

  const messages = [];
  let drawnArcs = 0;
  let drawnPaths = 0;

  globalThis.createImageBitmap = async () => ({ width: 1280, height: 800, close: () => {} });
  globalThis.FileReader = undefined;
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() {
      return {
        drawImage: () => {},
        save: () => {},
        restore: () => {},
        beginPath: () => { drawnPaths++; },
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        arc: () => { drawnArcs++; },
        fill: () => {},
        stroke: () => {},
        fillRect: () => {},
        strokeRect: () => {},
        shadowColor: "",
        shadowBlur: 0,
        shadowOffsetY: 0,
        lineJoin: ""
      };
    }
    async convertToBlob() {
      return new Blob([Buffer.from(TINY_PNG_B64, "base64")], { type: "image/png" });
    }
  };

  globalThis.chrome = {
    runtime: { lastError: null },
    tabs: {
      get: async () => ({ id: 103, active: false, windowId: 1, width: 1280, height: 800 }),
      sendMessage: (_tabId, msg, cb) => {
        messages.push(msg);
        globalThis.chrome.runtime.lastError = null;
        if (msg.action === "get_cursor_pos") {
          cb({ success: true, x: 320, y: 240, hasMoved: true, viewport: { width: 1280, height: 800, scrollX: 0, scrollY: 0, devicePixelRatio: 1 } });
          return;
        }
        cb({ success: true });
      }
    },
    debugger: {
      getTargets: (cb) => cb([]),
      sendCommand: (_target, method, _params, cb) => {
        globalThis.chrome.runtime.lastError = null;
        if (method === "Page.captureScreenshot") {
          messages.push({ action: "__cdp_capture__" });
          cb({ data: TINY_PNG_B64 });
          return;
        }
        cb({});
      }
    }
  };

  try {
    const res1 = await captureTabScreenshot(103, { mode: "visible", showCursor: true, cursorTarget: "120,240" });
    assert.equal(res1.success, true);
    assert.equal(res1.annotated, true);
    assert.ok(drawnArcs >= 2);
    assert.ok(drawnPaths >= 4);
    assert.equal(messages[0].action, "set_capture_overlay");
    assert.equal(messages[0].active, true);
    assert.equal(messages[1].action, "__cdp_capture__");
    assert.equal(messages[2].action, "set_capture_overlay");
    assert.equal(messages[2].active, false);

    messages.length = 0;
    drawnArcs = 0;
    drawnPaths = 0;
    const res2 = await captureTabScreenshot(103, { mode: "visible", showCursor: true });
    assert.equal(res2.success, true);
    assert.equal(res2.annotated, true);
    assert.equal(messages[0].action, "get_cursor_pos");
    assert.equal(messages[1].action, "set_capture_overlay");
    assert.equal(messages[1].active, true);
    assert.equal(messages[2].action, "__cdp_capture__");
    assert.equal(messages[3].action, "set_capture_overlay");
    assert.equal(messages[3].active, false);
    assert.ok(drawnArcs >= 2);
  } finally {
    attachedTabs.clear();
    globalThis.chrome = prevChrome;
    globalThis.OffscreenCanvas = prevOffscreen;
    globalThis.createImageBitmap = prevCreateBitmap;
    globalThis.FileReader = prevFileReader;
  }
});

// 10. devtools/video.mjs screencast hides border & cursor by default on extension tabs and cleans up
await test("10. screencast hides border & cursor by default on extension tab and cleans up", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ap-vid-test-"));
  const cdpCalls = [];
  const extCalls = [];
  const client = {
    send: async (method, params) => {
      cdpCalls.push({ method, params });
      if (method === "Page.addScriptToEvaluateOnNewDocument") return { identifier: "doc-1" };
      if (method === "Page.startScreenRecording") return { stream: "s-1" };
      if (method === "IO.read") return { eof: true, data: Buffer.from("mp4").toString("base64"), base64Encoded: true };
      return {};
    }
  };
  const fakeTab = { tabId: 55, transport: {}, page: { mainFrame: () => ({ client }) } };
  const extFn = async (method, params) => { extCalls.push({ method, params }); return { success: true }; };
  try {
    const startRes = await screencast(fakeTab, "k-10", { action: "start", fps: 10, filePath: path.join(tmpDir, "a.mp4") }, extFn);
    assert.equal(startRes.success, true);
    assert.equal(startRes.showCursor, false);
    assert.equal(extCalls[0].method, "page.setCaptureOverlay");
    assert.equal(extCalls[0].params.hideBorder, true);
    assert.equal(extCalls[0].params.hideCursor, true);
    assert.equal(extCalls[0].params.scope, "screencast");
    assert.equal(extCalls[0].params.active, true);
    assert.ok(cdpCalls.some((c) => c.method === "Page.addScriptToEvaluateOnNewDocument"));

    const stopRes = await screencast(fakeTab, "k-10", { action: "stop" }, extFn);
    assert.equal(stopRes.success, true);
    assert.ok(cdpCalls.some((c) => c.method === "Page.removeScriptToEvaluateOnNewDocument" && c.params.identifier === "doc-1"));
    assert.equal(extCalls.at(-1).method, "page.setCaptureOverlay");
    assert.equal(extCalls.at(-1).params.active, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

// 11. devtools/video.mjs screencast cleans up overlay if Page.startScreenRecording throws
await test("11. screencast cleans up overlay when startScreenRecording fails", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ap-vid-err-"));
  const cdpCalls = [];
  const extCalls = [];
  const client = {
    send: async (method, params) => {
      cdpCalls.push({ method, params });
      if (method === "Page.addScriptToEvaluateOnNewDocument") return { identifier: "doc-err" };
      if (method === "Page.startScreenRecording") throw new Error("startScreenRecording failed");
      return {};
    }
  };
  const fakeTab = { tabId: 56, transport: {}, page: { mainFrame: () => ({ client }) } };
  const extFn = async (method, params) => { extCalls.push({ method, params }); return { success: true }; };
  try {
    await assert.rejects(
      () => screencast(fakeTab, "k-11", { action: "start", fps: 10, filePath: path.join(tmpDir, "err.mp4") }, extFn),
      /startScreenRecording failed/
    );
    assert.ok(cdpCalls.some((c) => c.method === "Page.removeScriptToEvaluateOnNewDocument" && c.params.identifier === "doc-err"));
    assert.equal(extCalls.at(-1).method, "page.setCaptureOverlay");
    assert.equal(extCalls.at(-1).params.active, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

// 12. devtools/video.mjs screencast with showCursor: true keeps border hidden & hides coords badge
await test("12. screencast showCursor: true hides border & coords badge on extension tab", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ap-vid-cur-"));
  const extCalls = [];
  const client = {
    send: async (method) => {
      if (method === "Page.addScriptToEvaluateOnNewDocument") return { identifier: "doc-cur" };
      if (method === "Page.startScreenRecording") return { stream: "s-2" };
      if (method === "IO.read") return { eof: true, data: Buffer.from("mp4").toString("base64"), base64Encoded: true };
      return {};
    }
  };
  const fakeTab = { tabId: 57, transport: {}, page: { mainFrame: () => ({ client }) } };
  const extFn = async (method, params) => { extCalls.push({ method, params }); return { success: true }; };
  try {
    const startRes = await screencast(fakeTab, "k-12", { action: "start", fps: 10, showCursor: true, filePath: path.join(tmpDir, "cur.mp4") }, extFn);
    assert.equal(startRes.success, true);
    assert.equal(startRes.showCursor, true);
    assert.equal(extCalls[0].params.hideBorder, true);
    assert.equal(extCalls[0].params.hideCursor, false);
    assert.equal(extCalls[0].params.hideCursorCoords, true);
    assert.equal(extCalls[0].params.forceShowCursor, true);
    await screencast(fakeTab, "k-12", { action: "stop" }, extFn);
    assert.equal(extCalls.at(-1).params.active, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

// 13. devtools/video.mjs screencast with showCursor: true on isolated tab installs & removes cursor script
await test("13. screencast showCursor: true installs and removes isolated cursor script", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ap-vid-iso-"));
  const cdpCalls = [];
  const client = {
    send: async (method, params) => {
      cdpCalls.push({ method, params });
      if (method === "Page.addScriptToEvaluateOnNewDocument") return { identifier: "iso-doc-1" };
      if (method === "Page.startScreenRecording") return { stream: "s-3" };
      if (method === "IO.read") return { eof: true, data: Buffer.from("mp4").toString("base64"), base64Encoded: true };
      return {};
    }
  };
  const fakeTab = { tabId: -1001, page: { mainFrame: () => ({ client }) } };
  try {
    const startRes = await screencast(fakeTab, "k-13", { action: "start", fps: 10, showCursor: true, filePath: path.join(tmpDir, "iso.mp4") });
    assert.equal(startRes.showCursor, true);
    assert.ok(cdpCalls.some((c) => c.method === "Page.addScriptToEvaluateOnNewDocument" && c.params.source.includes("__ap_isolated_cursor__")));
    assert.ok(cdpCalls.some((c) => c.method === "Runtime.evaluate" && c.params.expression.includes("__ap_isolated_cursor__")));

    await screencast(fakeTab, "k-13", { action: "stop" });
    assert.ok(cdpCalls.some((c) => c.method === "Page.removeScriptToEvaluateOnNewDocument" && c.params.identifier === "iso-doc-1"));
    assert.ok(cdpCalls.some((c) => c.method === "Runtime.evaluate" && c.params.expression.includes("__apRemoveIsolatedCursor")));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

console.log(`\n🎉 ALL ${passed}/13 SCREENSHOT & VIDEO OVERLAY TESTS PASSED!`);
