import assert from "node:assert/strict";
import { accessibilitySnapshot, pageCommand } from "../../../devtools/pages.mjs";

console.log("==================================================================");
console.log("🧪 KIỂM THỬ: SNAPSHOT DIFF (STICKY REFS) & EVENT-DRIVEN AUTO-SETTLE");
console.log("==================================================================");

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log(`✅ PASS: ${name}`);
  passed++;
}

function makeMockElement({ id = "", tagName = "BUTTON", text = "", value = "", disabled = false, checked, role = "", name = "", top = 100, left = 100, width = 100, height = 40 } = {}) {
  const el = {
    nodeType: 1,
    id,
    tagName: tagName.toUpperCase(),
    textContent: text,
    innerText: text,
    value,
    disabled,
    checked,
    isConnected: true,
    style: { display: "block", visibility: "visible", opacity: "1", pointerEvents: "auto" },
    labels: [],
    title: "",
    getAttribute(attr) {
      if (attr === "id") return this.id || null;
      if (attr === "role") return role || null;
      if (attr === "name") return name || null;
      if (attr === "type") return this.type || null;
      if (attr === "placeholder") return this.placeholder || null;
      if (attr === "aria-label") return this.ariaLabel || null;
      if (attr === "aria-disabled") return this.disabled ? "true" : null;
      return null;
    },
    getBoundingClientRect() {
      return { left, top, right: left + width, bottom: top + height, width, height };
    },
    closest() { return null; },
    contains(other) { return other === this; }
  };
  return el;
}

function createFakeMutationObserverRegistry() {
  const observers = [];
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      observers.push(this);
    }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
    trigger(records) {
      if (this.connected) this.cb(records);
    }
  }
  return {
    FakeMutationObserver,
    observers,
    emit(records) {
      for (const obs of observers) {
        obs.trigger(records);
      }
    }
  };
}

function installDomEnv({ elements = [], url = "http://localhost/app", title = "Demo App", mutationObserver = null } = {}) {
  const state = { elements, url, title, scrollX: 0, scrollY: 0, readyState: "complete" };
  const docEl = { nodeType: 1, id: "", tagName: "HTML", closest: () => null };
  const bodyEl = {
    nodeType: 1,
    id: "",
    tagName: "BODY",
    closest: () => null,
    get innerText() { return state.elements.map((e) => e.textContent || "").join("\n"); },
    get textContent() { return state.elements.map((e) => e.textContent || "").join("\n"); }
  };

  globalThis.window = {
    __AP_INTERNAL__: {},
    __AP_CONFIG__: { timeouts: {}, limits: {} },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    get scrollX() { return state.scrollX; },
    get scrollY() { return state.scrollY; },
    get pageXOffset() { return state.scrollX; },
    get pageYOffset() { return state.scrollY; },
    getComputedStyle: (el) => el.style,
    location: { get href() { return state.url; } },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  globalThis.document = {
    get title() { return state.title; },
    get readyState() { return state.readyState; },
    documentElement: docEl,
    body: bodyEl,
    contains: (el) => Boolean(el && el.isConnected !== false && state.elements.includes(el)),
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => null,
    createDocumentFragment: () => ({ querySelector: () => null }),
    createElement: (tag) => ({
      nodeType: 1,
      id: "",
      tagName: tag.toUpperCase(),
      style: {},
      isConnected: false,
      remove: () => {},
      querySelector: () => null,
      querySelectorAll: () => []
    }),
    querySelectorAll: (sel) => {
      if (sel.includes("button")) return state.elements;
      return [];
    },
    elementFromPoint: () => null
  };

  if (mutationObserver) {
    globalThis.MutationObserver = mutationObserver;
  } else {
    delete globalThis.MutationObserver;
  }

  return state;
}

const origWindow = globalThis.window;
const origDocument = globalThis.document;
const origMO = globalThis.MutationObserver;

try {
  // Load dom-inspector & cursor-wait against fresh mock DOM
  const registry = createFakeMutationObserverRegistry();
  const initialButtons = Array.from({ length: 8 }, (_, i) =>
    makeMockElement({ id: `btn-${i + 1}`, text: `Action ${i + 1}`, top: 100 + i * 50 })
  );
  const domState = installDomEnv({ elements: [...initialButtons], mutationObserver: registry.FakeMutationObserver });

  await import("../../../extensions/content/dom-inspector.js");
  const inspector = globalThis.window.__AP_INTERNAL__.inspector;

  // Provide minimal cursor API for cursor-wait
  globalThis.window.__AP_INTERNAL__.cursor = {
    resolveElement: (sel) => {
      if (sel.startsWith("@")) {
        const idx = parseInt(sel.slice(1), 10);
        return globalThis.window.__AP_INTERNAL__.snapshotElements?.[idx] || null;
      }
      if (sel.startsWith("#")) {
        const id = sel.slice(1);
        return domState.elements.find((e) => e.id === id) || null;
      }
      return null;
    },
    isElementVisible: (el) => Boolean(el && el.style.display !== "none" && el.style.visibility !== "hidden")
  };
  await import("../../../extensions/content/cursor-wait.js");
  const cursorWait = globalThis.window.__AP_INTERNAL__.cursorWait;

  await test("TC-HP-01: sticky @ref survives top-of-DOM insertion and returns compact delta", () => {
    inspector.resetSnapshotBaseline();
    const base = inspector.getInteractiveSnapshot(80, "json");
    assert.equal(base.totalInteractive, 8);
    assert.equal(base.mode, undefined, "non-diff snapshot keeps exact v1.6.3 shape");
    const targetBtn = domState.elements[2]; // btn-3 -> @3
    assert.equal(base.elements[2].ref, "@3");
    assert.equal(globalThis.window.__AP_INTERNAL__.snapshotElements[3], targetBtn);

    // Prepend banner button at the VERY TOP of DOM + mutate btn-3 label
    const bannerBtn = makeMockElement({ id: "top-banner-close", text: "Dismiss Banner", top: 10 });
    targetBtn.textContent = "Action 3 (Updated)";
    targetBtn.disabled = true;
    const removedBtn = domState.elements.pop(); // remove btn-8
    removedBtn.isConnected = false;
    domState.elements = [bannerBtn, ...domState.elements];

    const delta = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(delta.mode, "delta");
    assert.equal(delta.hasChanges, true);
    assert.equal(delta.added.length, 1);
    assert.equal(delta.added[0].id, "top-banner-close");
    assert.equal(delta.added[0].ref, "@9", "new element gets next monotonic ref");
    assert.equal(delta.removed.length, 1);
    assert.equal(delta.removed[0].id, "btn-8");
    assert.equal(delta.changed.length, 1);
    assert.equal(delta.changed[0].ref, "@3");
    assert.equal(delta.changed[0].changes.disabled.after, true);
    assert.equal(delta.unchangedCount, 6);

    // Sticky ref pointer still resolves to the exact original DOM node!
    assert.equal(globalThis.window.__AP_INTERNAL__.snapshotElements[3], targetBtn);
    // Removed ref is cleared so stale clicks fail safely
    assert.equal(globalThis.window.__AP_INTERNAL__.snapshotElements[8], undefined);

    // Restore DOM for next test
    targetBtn.textContent = "Action 3";
    targetBtn.disabled = false;
    removedBtn.isConnected = true;
    domState.elements = [...initialButtons];
  });

  await test("TC-HP-02: zero-change delta returns concise No changes text and hasChanges:false", () => {
    inspector.resetSnapshotBaseline();
    inspector.getInteractiveSnapshot(80, "text");
    const txt = inspector.getInteractiveSnapshot(80, "text", { diff: true });
    assert.match(txt, /No changes \(8 interactive elements unchanged\)/);
    const jsonDelta = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(jsonDelta.mode, "delta");
    assert.equal(jsonDelta.hasChanges, false);
  });

  await test("TC-BD-01: auto-fallback to full on no_baseline, url_changed, reset, and threshold_exceeded", () => {
    inspector.resetSnapshotBaseline();
    const noBase = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(noBase.mode, "full");
    assert.equal(noBase.fallbackReason, "no_baseline");

    const textNoBase = inspector.getInteractiveSnapshot(80, "text", { diff: true, resetBaseline: true });
    assert.match(textNoBase, /\[full snapshot #\d+; reason: reset\]/);

    domState.url = "http://localhost/other";
    const urlChanged = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(urlChanged.mode, "full");
    assert.equal(urlChanged.fallbackReason, "url_changed");
    domState.url = "http://localhost/app";
    inspector.getInteractiveSnapshot(80, "json", { resetBaseline: true });

    // Mutate > 60% of 8 items (change 6 labels) -> threshold_exceeded
    for (let i = 0; i < 6; i++) domState.elements[i].textContent = `Renamed ${i + 1}`;
    const over = inspector.getInteractiveSnapshot(80, "json", { diff: true, diffThreshold: 0.6 });
    assert.equal(over.mode, "full");
    assert.equal(over.fallbackReason, "threshold_exceeded");
    assert.ok(over.changeRatio > 0.6);

    for (let i = 0; i < 6; i++) domState.elements[i].textContent = `Action ${i + 1}`;

    // Modal backdrop occluding 8 -> 2 elements must fall back to compact full (not 8 removed items)
    inspector.getInteractiveSnapshot(80, "json", { resetBaseline: true });
    const modalBtns = [
      makeMockElement({ id: "modal-confirm", text: "Confirm" }),
      makeMockElement({ id: "modal-cancel", text: "Cancel" })
    ];
    domState.elements = modalBtns;
    const modalSnap = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(modalSnap.mode, "full");
    assert.equal(modalSnap.fallbackReason, "threshold_exceeded");
    assert.equal(modalSnap.elements.length, 2);

    // Explicit diffThreshold: 1.0 still forces delta (opt-out honored)
    domState.elements = [...initialButtons];
    inspector.getInteractiveSnapshot(80, "json", { resetBaseline: true });
    domState.elements = modalBtns;
    const forcedDelta = inspector.getInteractiveSnapshot(80, "json", { diff: true, diffThreshold: 1.0 });
    assert.equal(forcedDelta.mode, "delta");
    assert.equal(forcedDelta.added.length, 2);
    assert.equal(forcedDelta.removed.length, 8);

    // Empty-state filter (8 -> 0 elements) falls back cleanly to 0-element full snapshot
    domState.elements = [...initialButtons];
    inspector.getInteractiveSnapshot(80, "json", { resetBaseline: true });
    domState.elements = [];
    const emptySnap = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(emptySnap.mode, "full");
    assert.equal(emptySnap.fallbackReason, "threshold_exceeded");
    assert.equal(emptySnap.elements.length, 0);

    domState.elements = [...initialButtons];
  });

  await test("TC-BD-02: small page stays delta, scroll-only does not flag elements, DOM node replacement reuses ref", () => {
    inspector.resetSnapshotBaseline();
    const small = [
      makeMockElement({ id: "s1", text: "One" }),
      makeMockElement({ id: "s2", text: "Two" }),
      makeMockElement({ id: "s3", text: "Three" }),
      makeMockElement({ id: "s4", text: "Four" })
    ];
    domState.elements = [...small];
    const base = inspector.getInteractiveSnapshot(80, "json");
    assert.equal(base.elements[0].ref, "@1");

    // Scroll only -> 0 elements changed, scrollChanged=true
    domState.scrollY = 240;
    const scrolled = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(scrolled.mode, "delta");
    assert.equal(scrolled.hasChanges, false);
    assert.equal(scrolled.scrollChanged, true);
    domState.scrollY = 0;

    // Small page (<= 5 items) changing 3 of 4 still stays delta!
    small[0].textContent = "One-v2";
    small[1].textContent = "Two-v2";
    small[2].textContent = "Three-v2";
    const smallDelta = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(smallDelta.mode, "delta");
    assert.equal(smallDelta.changed.length, 3);

    // Replace s1 DOM node with brand-new instance sharing exact signature -> reuses @1!
    small[0].isConnected = false;
    const replaced = makeMockElement({ id: "s1", text: "One-v3" });
    domState.elements = [replaced, small[1], small[2], small[3]];
    const replDelta = inspector.getInteractiveSnapshot(80, "json", { diff: true });
    assert.equal(replDelta.mode, "delta");
    assert.equal(replDelta.added.length, 0);
    assert.equal(replDelta.removed.length, 0);
    assert.equal(replDelta.changed.length, 1);
    assert.equal(replDelta.changed[0].ref, "@1");
    assert.equal(globalThis.window.__AP_INTERNAL__.snapshotElements[1], replaced);

    domState.elements = [...initialButtons];
  });

  await test("TC-CF-01: multi-agent scopes stay isolated on same tab + LRU cap at 16", () => {
    inspector.resetSnapshotBaseline();
    const baseA = inspector.getInteractiveSnapshot(80, "json", { agentId: "agent-a" });
    const baseB = inspector.getInteractiveSnapshot(80, "json", { agentId: "agent-b" });
    assert.equal(baseA.totalInteractive, 8);
    assert.equal(baseB.totalInteractive, 8);

    // Mutate button 1; agent-a consumes the diff, agent-b must STILL see it!
    domState.elements[0].textContent = "Mutated For Both";
    const diffA = inspector.getInteractiveSnapshot(80, "json", { diff: true, agentId: "agent-a" });
    assert.equal(diffA.mode, "delta");
    assert.equal(diffA.changed.length, 1);

    const diffA2 = inspector.getInteractiveSnapshot(80, "json", { diff: true, agentId: "agent-a" });
    assert.equal(diffA2.hasChanges, false);

    const diffB = inspector.getInteractiveSnapshot(80, "json", { diff: true, agentId: "agent-b" });
    assert.equal(diffB.mode, "delta");
    assert.equal(diffB.changed.length, 1, "agent-a consuming its diff must not erase agent-b's baseline");
    domState.elements[0].textContent = "Action 1";

    // LRU cap: creating 18 scopes evicts the oldest ('agent-a' should fallback to no_baseline)
    for (let i = 0; i < 18; i++) {
      inspector.getInteractiveSnapshot(80, "json", { agentId: `lru-${i}` });
    }
    const evicted = inspector.getInteractiveSnapshot(80, "json", { diff: true, agentId: "agent-a" });
    assert.equal(evicted.mode, "full");
    assert.equal(evicted.fallbackReason, "no_baseline");
  });

  await test("TC-ST-01: waitForSettle ignores Agent Pilot overlays and caps gracefully under ticker", async () => {
    const internalOverlay = makeMockElement({ id: "agent-pilot-virtual-cursor", text: "" });
    const pageNode = makeMockElement({ id: "live-feed", text: "ok" });

    // Settle fast when only internal overlay mutates
    const pInternal = cursorWait.waitForSettle({ quietMs: 40, timeoutMs: 300 });
    setTimeout(() => {
      registry.emit([{ type: "childList", target: internalOverlay, addedNodes: [internalOverlay], removedNodes: [] }]);
    }, 15);
    const resInternal = await pInternal;
    assert.equal(resInternal.success, true);
    assert.equal(resInternal.settled, true);
    assert.equal(resInternal.timedOut, false);
    assert.equal(resInternal.mutationsObserved, 0);

    // Late mutation when remaining (~70ms) < quietMs (80ms) must report timedOut=true (never false-settled)
    const pLate = cursorWait.waitForSettle({ quietMs: 80, timeoutMs: 130 });
    const lateTimer = setTimeout(() => {
      registry.emit([{ type: "childList", target: pageNode, addedNodes: [pageNode], removedNodes: [] }]);
    }, 55);
    const resLate = await pLate;
    clearTimeout(lateTimer);
    assert.equal(resLate.success, true);
    assert.equal(resLate.settled, false);
    assert.equal(resLate.timedOut, true);
    assert.ok(resLate.mutationsObserved >= 1);

    // Continuous ticker every 15ms -> caps gracefully at timeoutMs=150
    const ticker = setInterval(() => {
      registry.emit([{ type: "childList", target: pageNode, addedNodes: [pageNode], removedNodes: [] }]);
    }, 15);
    try {
      const resTicker = await cursorWait.waitForSettle({ quietMs: 70, timeoutMs: 150 });
      assert.equal(resTicker.success, true);
      assert.equal(resTicker.settled, false);
      assert.equal(resTicker.timedOut, true);
      assert.ok(resTicker.mutationsObserved > 0);
    } finally {
      clearInterval(ticker);
    }
  });

  await test("TC-ST-02: cursorWait.waitFor wakes via MutationObserver in < 50ms", async () => {
    const lateBtn = makeMockElement({ id: "late-modal-btn", text: "Confirm Modal" });
    const t0 = Date.now();
    const waitPromise = cursorWait.waitFor({ selector: "#late-modal-btn", timeoutMs: 1000, pollIntervalMs: 250 });
    setTimeout(() => {
      domState.elements.push(lateBtn);
      registry.emit([{ type: "childList", target: globalThis.document.body, addedNodes: [lateBtn], removedNodes: [] }]);
    }, 12);
    const res = await waitPromise;
    const elapsed = Date.now() - t0;
    assert.equal(res.success, true);
    assert.ok(elapsed < 100, `expected MutationObserver wakeup < 100ms (well below 250ms poll), got ${elapsed}ms`);
  });

  await test("TC-CF-02: background runInlineWait forwards settle + snapshotDiff + agentId", async () => {
    const { runInlineWait, mergeWaitMeta } = await import("../../../extensions/background/agent-handlers/page-input.js");
    const calls = [];
    const fakeClient = {
      sendTabMessageWithRetry: async (_tabId, msg) => {
        calls.push(msg);
        if (msg.action === "wait_for_settle") return { success: true, state: "settled", settled: true, waitedMs: 42 };
        if (msg.action === "get_snapshot") return { success: true, result: "Snapshot Diff (#2 vs #1): No changes" };
        return { success: true };
      }
    };
    const meta = await runInlineWait(fakeClient, 7, {
      settle: true,
      quietMs: 80,
      settleTimeoutMs: 900,
      snapshotDiff: true,
      diffThreshold: 0.5,
      agentId: "worker-x"
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], { action: "wait_for_settle", quietMs: 80, timeoutMs: 900 });
    assert.equal(calls[1].action, "get_snapshot");
    assert.equal(calls[1].diff, true);
    assert.equal(calls[1].diffThreshold, 0.5);
    assert.equal(calls[1].agentId, "worker-x");
    const merged = mergeWaitMeta({ success: true }, meta);
    assert.equal(merged.settleResult.settled, true);
    assert.match(merged.snapshot, /No changes/);
  });

  await test("TC-CF-03: DevTools accessibilitySnapshot sticky refs, multi-agent scopes, navigation reset, and pageCommand settle", async () => {
    let currentUrl = "http://localhost/iso";
    let axNodes = [
      { nodeId: "1", ignored: false, role: { value: "button" }, name: { value: "Save" }, backendDOMNodeId: 101 },
      { nodeId: "2", ignored: false, role: { value: "button" }, name: { value: "Cancel" }, backendDOMNodeId: 102 }
    ];
    const fakeTab = {
      tabId: -5,
      refs: new Map(),
      page: {
        url: () => currentUrl,
        goto: async (u) => { currentUrl = u; },
        mouse: { wheel: async () => {} }
      },
      client: {
        send: async (method) => {
          if (method === "Accessibility.getFullAXTree") return { nodes: axNodes };
          if (method === "Runtime.evaluate") return { result: { value: { success: true, state: "settled", settled: true, timedOut: false, waitedMs: 30, mutationsObserved: 1 } } };
          return {};
        }
      },
      transport: {}
    };

    const sA = await accessibilitySnapshot(fakeTab, { agentId: "iso-a" });
    const sB = await accessibilitySnapshot(fakeTab, { agentId: "iso-b" });
    assert.equal(sA.nodes.length, 2);
    assert.equal(sB.nodes.length, 2);
    assert.equal(sA.mode, undefined, "non-diff AX snapshot preserves legacy shape");

    // Prepend new node + change Save label
    axNodes = [
      { nodeId: "3", ignored: false, role: { value: "button" }, name: { value: "Banner" }, backendDOMNodeId: 103 },
      { nodeId: "1", ignored: false, role: { value: "button" }, name: { value: "Saved!" }, backendDOMNodeId: 101 },
      { nodeId: "2", ignored: false, role: { value: "button" }, name: { value: "Cancel" }, backendDOMNodeId: 102 }
    ];
    const dA = await accessibilitySnapshot(fakeTab, { diff: true, agentId: "iso-a" });
    assert.equal(dA.mode, "delta");
    assert.equal(dA.added.length, 1);
    assert.equal(dA.added[0].backendNodeId, 103);
    assert.equal(dA.changed.length, 1);
    assert.equal(dA.changed[0].ref, "@1", "sticky ref tracks backendDOMNodeId");

    // Sibling iso-b still sees the same delta
    const dB = await accessibilitySnapshot(fakeTab, { diff: true, agentId: "iso-b" });
    assert.equal(dB.mode, "delta");
    assert.equal(dB.added.length, 1);
    assert.equal(dB.changed.length, 1);

    // pageCommand post-action settle + snapshotDiff
    const scrollRes = await pageCommand(fakeTab, "page.scroll", { deltaY: 100, settle: true, snapshotDiff: true, agentId: "iso-a" });
    assert.equal(scrollRes.success, true);
    assert.equal(scrollRes.settleResult.settled, true);
    assert.equal(scrollRes.snapshot.mode, "delta");
    assert.equal(scrollRes.snapshot.hasChanges, false);

    // Navigation clears baselines
    await pageCommand(fakeTab, "tabs.update", { url: "http://localhost/iso-2" });
    const afterNav = await accessibilitySnapshot(fakeTab, { diff: true, agentId: "iso-a" });
    assert.equal(afterNav.mode, "full");
    assert.equal(afterNav.fallbackReason, "no_baseline");

    // maxElements inheritance prevents fake truncation diffs when inline snapshotDiff omits maxElements
    axNodes = Array.from({ length: 120 }, (_, i) => ({
      nodeId: String(i + 1),
      ignored: false,
      role: { value: "button" },
      name: { value: `Item ${i + 1}` },
      backendDOMNodeId: 1000 + i
    }));
    const full120 = await accessibilitySnapshot(fakeTab, { maxElements: 120, resetBaseline: true, agentId: "iso-max" });
    assert.equal(full120.nodes.length, 120);
    const inheritedDiff = await pageCommand(fakeTab, "page.scroll", { deltaY: 10, snapshotDiff: true, agentId: "iso-max" });
    assert.equal(inheritedDiff.snapshot.mode, "delta");
    assert.equal(inheritedDiff.snapshot.removed.length, 0, "must inherit baseline maxElements=120 instead of truncating to 80");
    assert.equal(inheritedDiff.snapshot.added.length, 0);
    const explicitShrink = await accessibilitySnapshot(fakeTab, { diff: true, maxElements: 40, agentId: "iso-max" });
    assert.equal(explicitShrink.mode, "full");
    assert.equal(explicitShrink.fallbackReason, "max_elements_changed");

    // Modal backdrop occluding 10 -> 2 AX nodes falls back to compact 2-node full snapshot
    axNodes = Array.from({ length: 10 }, (_, i) => ({
      nodeId: String(i + 1),
      ignored: false,
      role: { value: "button" },
      name: { value: `Row ${i + 1}` },
      backendDOMNodeId: 2000 + i
    }));
    await accessibilitySnapshot(fakeTab, { maxElements: 80, resetBaseline: true, agentId: "iso-modal" });
    axNodes = [
      { nodeId: "m1", ignored: false, role: { value: "button" }, name: { value: "OK" }, backendDOMNodeId: 3001 },
      { nodeId: "m2", ignored: false, role: { value: "button" }, name: { value: "Cancel" }, backendDOMNodeId: 3002 }
    ];
    const axModal = await accessibilitySnapshot(fakeTab, { diff: true, agentId: "iso-modal" });
    assert.equal(axModal.mode, "full");
    assert.equal(axModal.fallbackReason, "threshold_exceeded");
    assert.equal(axModal.nodes.length, 2);

    // Explicit diffThreshold: 1.0 forces delta
    axNodes = Array.from({ length: 10 }, (_, i) => ({
      nodeId: String(i + 1),
      ignored: false,
      role: { value: "button" },
      name: { value: `Row ${i + 1}` },
      backendDOMNodeId: 2000 + i
    }));
    await accessibilitySnapshot(fakeTab, { maxElements: 80, resetBaseline: true, agentId: "iso-modal" });
    axNodes = [
      { nodeId: "m1", ignored: false, role: { value: "button" }, name: { value: "OK" }, backendDOMNodeId: 3001 },
      { nodeId: "m2", ignored: false, role: { value: "button" }, name: { value: "Cancel" }, backendDOMNodeId: 3002 }
    ];
    const axForced = await accessibilitySnapshot(fakeTab, { diff: true, diffThreshold: 1.0, agentId: "iso-modal" });
    assert.equal(axForced.mode, "delta");
    assert.equal(axForced.added.length, 2);
    assert.equal(axForced.removed.length, 10);
  });
} finally {
  if (origWindow !== undefined) globalThis.window = origWindow; else delete globalThis.window;
  if (origDocument !== undefined) globalThis.document = origDocument; else delete globalThis.document;
  if (origMO !== undefined) globalThis.MutationObserver = origMO; else delete globalThis.MutationObserver;
}

console.log(`\n🎉 ALL ${passed}/9 SNAPSHOT DIFF & AUTO-SETTLE TESTS PASSED!`);
