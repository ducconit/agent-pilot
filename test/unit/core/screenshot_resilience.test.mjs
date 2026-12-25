import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { outputPath } from "../../../devtools/artifacts.mjs";
import { resolveDevtoolsScreenshotFormat } from "../../../devtools/pages.mjs";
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

console.log(`\n🎉 ALL ${passed}/7 SCREENSHOT RESILIENCE TESTS PASSED!`);
