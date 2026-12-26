import fs from "node:fs/promises";
import { applyEmulation } from "../extensions/background/cdp-emulation.js";
import { collectCssStyles } from "../extensions/background/cdp-css.js";
import { outputPath, writeArtifact } from "./artifacts.mjs";
import { analyzeHeapSnapshot } from "./heap-analysis.mjs";
import { normalizeUrl } from "../extensions/background/constants.js";
import { executeWebMcpTool, listWebMcpTools } from "./webmcp.mjs";

const isolatedHeapBaselines = new Map();

export function resolveDevtoolsScreenshotFormat(params = {}, outFile = "") {
  let raw = String(params.format || "").toLowerCase().trim();
  if (!raw && outFile) {
    const lowerPath = String(outFile).toLowerCase().trim();
    if (lowerPath.endsWith(".webp")) raw = "webp";
    else if (lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg")) raw = "jpeg";
    else if (lowerPath.endsWith(".png")) raw = "png";
  }
  const type = raw === "jpg" || raw === "jpeg" ? "jpeg" : raw === "webp" ? "webp" : "png";
  const mimeType = type === "jpeg" ? "image/jpeg" : type === "webp" ? "image/webp" : "image/png";
  const allowedExts = type === "jpeg" ? [".jpg", ".jpeg"] : type === "webp" ? [".webp"] : [".png"];
  let quality;
  if (type === "jpeg" || type === "webp") {
    const parsed = Number(params.quality);
    quality = Number.isFinite(parsed) && parsed > 0 ? Math.max(1, Math.min(100, Math.round(parsed))) : 85;
  }
  return { type, mimeType, quality, allowedExts };
}

export async function element(tab, selector) {
  if (!selector) throw new Error("selector is required");
  const handle = /^@\d+$/.test(selector)
    ? (tab.refs.has(selector) ? await tab.page.mainFrame().mainRealm().adoptBackendNode(tab.refs.get(selector)) : null)
    : await tab.page.$(selector);
  if (!handle) throw new Error(`Element not found or snapshot reference expired: ${selector}`);
  return handle;
}
const MAX_DEVTOOLS_BASELINE_SCOPES = 16;
const AX_SEMANTIC_FIELDS = ["role", "name", "value", "description"];

function setDevtoolsBaseline(tab, scopeKey, baseline) {
  if (!(tab.snapshotBaselines instanceof Map)) tab.snapshotBaselines = new Map();
  if (tab.snapshotBaselines.has(scopeKey)) {
    tab.snapshotBaselines.delete(scopeKey);
  }
  tab.snapshotBaselines.set(scopeKey, baseline);
  while (tab.snapshotBaselines.size > MAX_DEVTOOLS_BASELINE_SCOPES) {
    const oldest = tab.snapshotBaselines.keys().next().value;
    if (oldest === undefined) break;
    tab.snapshotBaselines.delete(oldest);
  }
}

function getCurrentTabUrl(tab) {
  if (typeof tab?.page?.url === "function") {
    try { return tab.page.url() || ""; } catch (_) {}
  }
  return "";
}

export async function accessibilitySnapshot(tab, params = {}) {
  const { nodes } = await tab.client.send("Accessibility.getFullAXTree");
  const wantsDiff = Boolean(params.diff || params.snapshotDiff || params.diffSnapshot);
  const scopeKey = String(params.baselineScope || params.agentId || "__default__").trim() || "__default__";
  const currentUrl = getCurrentTabUrl(tab);
  if (!(tab.backendNodeToRef instanceof Map)) tab.backendNodeToRef = new Map();
  if (!(tab.snapshotBaselines instanceof Map)) tab.snapshotBaselines = new Map();
  if (typeof tab.nextRefId !== "number" || tab.nextRefId < 1) tab.nextRefId = 1;
  if (typeof tab.snapshotSeq !== "number") tab.snapshotSeq = 0;

  const prev = tab.snapshotBaselines.get(scopeKey) || null;
  const visibleNodes = nodes.filter(n => params.verbose || !n.ignored);
  const rawMax = params.maxElements;
  const hasExplicitMax = rawMax !== undefined && rawMax !== null && rawMax !== "" && Number(rawMax) > 0;
  const fallbackDefaultMax = Number(params.defaultMaxElements) || 1000;
  const effectiveMax = hasExplicitMax
    ? rawMax
    : (wantsDiff && prev && prev.maxElements ? prev.maxElements : fallbackDefaultMax);
  const limit = Math.min(10000, Math.max(1, Number(effectiveMax) || fallbackDefaultMax));
  const maxElementsChanged = Boolean(
    wantsDiff &&
    prev &&
    hasExplicitMax &&
    prev.maxElements &&
    prev.maxElements !== limit &&
    (prev.truncated || limit < visibleNodes.length)
  );
  const useDenseReset = Boolean(params.resetBaseline) || (!wantsDiff && tab.snapshotBaselines.size <= 1) || (prev && prev.url !== currentUrl);

  if (useDenseReset) {
    tab.refs.clear();
    tab.backendNodeToRef.clear();
    tab.nextRefId = 1;
  }

  const nextRefs = new Map();
  const result = [];
  const itemsByRef = new Map();
  for (const node of visibleNodes) {
    let ref;
    if (node.backendDOMNodeId !== undefined && node.backendDOMNodeId !== null) {
      if (!useDenseReset && tab.backendNodeToRef.has(node.backendDOMNodeId)) {
        ref = tab.backendNodeToRef.get(node.backendDOMNodeId);
      } else {
        ref = `@${tab.nextRefId++}`;
        tab.backendNodeToRef.set(node.backendDOMNodeId, ref);
      }
      nextRefs.set(ref, node.backendDOMNodeId);
    }
    const item = {
      ref,
      nodeId: node.nodeId,
      parentId: node.parentId,
      childIds: node.childIds,
      role: node.role?.value,
      name: node.name?.value,
      value: node.value?.value,
      description: node.description?.value,
      properties: node.properties,
      backendNodeId: node.backendDOMNodeId
    };
    result.push(item);
    if (ref) itemsByRef.set(ref, item);
    if (result.length >= limit) break;
  }

  // Keep refs map synchronized with live nodes from the latest scan while keeping sticky ref IDs intact.
  for (const [ref, backendId] of nextRefs.entries()) {
    tab.refs.set(ref, backendId);
  }
  const truncated = result.length < visibleNodes.length;
  const snapshotId = ++tab.snapshotSeq;
  setDevtoolsBaseline(tab, scopeKey, {
    snapshotId,
    url: currentUrl,
    maxElements: limit,
    truncated,
    totalNodes: itemsByRef.size,
    itemsByRef
  });

  if (!wantsDiff) {
    return { tabId: tab.tabId, nodes: result, truncated };
  }

  if (!prev || params.resetBaseline || prev.url !== currentUrl || maxElementsChanged) {
    const fallbackReason = !prev
      ? "no_baseline"
      : (params.resetBaseline ? "reset" : (prev.url !== currentUrl ? "url_changed" : "max_elements_changed"));
    return {
      tabId: tab.tabId,
      mode: "full",
      snapshotId,
      fallbackReason,
      nodes: result,
      truncated
    };
  }

  const added = [];
  const removed = [];
  const changed = [];
  let unchangedCount = 0;

  for (const [ref, it] of itemsByRef.entries()) {
    const prevIt = prev.itemsByRef.get(ref);
    if (!prevIt) {
      added.push(it);
      continue;
    }
    const changes = {};
    let hasFieldChange = false;
    for (const field of AX_SEMANTIC_FIELDS) {
      if (prevIt[field] !== it[field]) {
        changes[field] = { before: prevIt[field], after: it[field] };
        hasFieldChange = true;
      }
    }
    if (hasFieldChange) {
      changed.push({ ...it, changes });
    } else {
      unchangedCount++;
    }
  }

  for (const [ref, prevIt] of prev.itemsByRef.entries()) {
    if (!itemsByRef.has(ref)) {
      removed.push(prevIt);
    }
  }

  const parsedThreshold = Number(params.diffThreshold);
  const threshold = Number.isFinite(parsedThreshold) && parsedThreshold > 0
    ? Math.min(Math.max(parsedThreshold, 0.1), 1.0)
    : 0.6;
  const denom = Math.max(prev.totalNodes, itemsByRef.size, 1);
  const changeRatio = (added.length + removed.length + changed.length) / denom;

  const deltaCount = added.length + removed.length + changed.length;
  const shouldFallbackFull = prev.totalNodes > 0 && denom > 5 && threshold < 1.0 && (
    changeRatio > threshold ||
    (removed.length > itemsByRef.size && deltaCount > itemsByRef.size)
  );
  if (shouldFallbackFull) {
    return {
      tabId: tab.tabId,
      mode: "full",
      snapshotId,
      fallbackReason: "threshold_exceeded",
      changeRatio: Number(changeRatio.toFixed(2)),
      nodes: result,
      truncated
    };
  }

  return {
    tabId: tab.tabId,
    mode: "delta",
    snapshotId,
    baseSnapshotId: prev.snapshotId,
    hasChanges: added.length > 0 || removed.length > 0 || changed.length > 0,
    totalNodes: itemsByRef.size,
    unchangedCount,
    added,
    removed,
    changed,
    truncated
  };
}

export async function waitForSettleInPage(tab, params = {}) {
  const quietCandidate = (typeof params.settle === "number" && params.settle > 0) ? params.settle : undefined;
  const rawQuiet = Number(params.quietMs ?? params.settleMs ?? quietCandidate ?? 150);
  const quietMs = Number.isFinite(rawQuiet) && rawQuiet > 0 ? Math.min(Math.max(Math.round(rawQuiet), 20), 5000) : 150;
  const rawTimeout = Number(params.settleTimeoutMs ?? params.timeoutMs ?? params.timeout ?? 2500);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.min(Math.max(Math.round(rawTimeout), 100), 60000) : 2500;
  const payload = JSON.stringify({ quietMs, timeoutMs });
  return evaluateInTab(tab, `((opts) => new Promise((resolve) => {
    const startTime = Date.now();
    const root = document.documentElement || document.body;
    if (typeof MutationObserver !== "function" || !root) {
      setTimeout(() => resolve({ success: true, state: "settled", settled: true, timedOut: false, waitedMs: Date.now() - startTime, quietMs: opts.quietMs, mutationsObserved: 0 }), Math.min(opts.quietMs, opts.timeoutMs));
      return;
    }
    let finished = false;
    let quietTimer = null;
    let maxTimer = null;
    let observer = null;
    let mutationsObserved = 0;
    const finish = (settled) => {
      if (finished) return;
      finished = true;
      if (quietTimer !== null) clearTimeout(quietTimer);
      if (maxTimer !== null) clearTimeout(maxTimer);
      if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }
      resolve({ success: true, state: "settled", settled: Boolean(settled), timedOut: !settled, waitedMs: Date.now() - startTime, quietMs: opts.quietMs, mutationsObserved });
    };
    const scheduleQuiet = () => {
      if (finished) return;
      if (quietTimer !== null) clearTimeout(quietTimer);
      const remaining = opts.timeoutMs - (Date.now() - startTime);
      if (remaining <= 0) { finish(false); return; }
      if (remaining < opts.quietMs) { quietTimer = null; return; }
      quietTimer = setTimeout(() => finish(true), opts.quietMs);
    };
    observer = new MutationObserver((records) => {
      if (finished) return;
      if (records && records.length > 0) {
        mutationsObserved += records.length;
        scheduleQuiet();
      }
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
    maxTimer = setTimeout(() => finish(false), opts.timeoutMs);
    scheduleQuiet();
  }))(${payload})`);
}

export async function inlineWait(tab, params = {}) {
  if (params.waitForSelector) { const handle = await tab.page.waitForSelector(params.waitForSelector, { timeout: params.timeoutMs || 10000 }); await handle?.dispose(); }
  if (params.waitForText) await tab.page.waitForFunction(text => document.body?.innerText.includes(text), { timeout: params.timeoutMs || 10000 }, params.waitForText);
  let settleResult;
  const wantsSettle = Boolean(params.settle) || (typeof params.settle === "number" && params.settle > 0);
  if (wantsSettle) {
    settleResult = await waitForSettleInPage(tab, params);
  }
  const ms = Number(params.waitMs ?? params.sleepMs ?? params.ms) || 0;
  if (ms > 0) await new Promise(resolve => setTimeout(resolve, Math.min(ms, 120000)));
  return settleResult ? { settleResult } : null;
}

async function evaluateInTab(tab, expression) {
  if (!tab.transport) return tab.page.evaluate(expression);
  const result = await tab.client.send("Runtime.evaluate", {
    expression: String(expression),
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Page evaluation failed");
  }
  return result.result?.value;
}

async function discoverPageDeveloperTools(tab) {
  return evaluateInTab(tab, `(() => {
    const groups = [];
    const event = new Event("devtoolstooldiscovery");
    Object.defineProperty(event, "respondWith", { value: group => groups.push(group) });
    window.dispatchEvent(event);
    return groups.map(group => ({
      name: group?.name,
      description: group?.description,
      tools: (group?.tools || []).map(tool => ({
        name: tool?.name,
        description: tool?.description,
        inputSchema: tool?.inputSchema
      }))
    }));
  })()`);
}

async function executePageDeveloperTool(tab, params) {
  if (!params.toolName) throw new Error("toolName is required");
  let input = params.input ?? params.params ?? {};
  if (typeof input === "string") {
    try { input = JSON.parse(input || "{}"); }
    catch (error) { throw new Error(`input must be valid JSON: ${error.message}`); }
  }
  const payload = JSON.stringify({ toolName: params.toolName, input });
  return evaluateInTab(tab, `(async ({ toolName, input }) => {
    const groups = [];
    const event = new Event("devtoolstooldiscovery");
    Object.defineProperty(event, "respondWith", { value: group => groups.push(group) });
    window.dispatchEvent(event);
    const tool = groups.flatMap(group => group?.tools || []).find(candidate => candidate?.name === toolName);
    if (!tool || typeof tool.execute !== "function") throw new Error('Page developer tool not found: ' + toolName);
    return await tool.execute(input);
  })(${payload})`);
}

export async function pageCommand(tab, method, p) {
  const { page, client } = tab;
  switch (method) {
    case "page.evaluate": return evaluateInTab(tab, p.expression || p.script || p.code);
    case "webmcp.list": return listWebMcpTools(page);
    case "webmcp.execute": return executeWebMcpTool(page, p);
    case "developerTools.list": return { tools: await discoverPageDeveloperTools(tab) };
    case "developerTools.execute": return { toolName: p.toolName, result: await executePageDeveloperTool(tab, p) };
    case "tabs.update":
      tab.refs.clear();
      if (tab.backendNodeToRef instanceof Map) tab.backendNodeToRef.clear();
      if (tab.snapshotBaselines instanceof Map) tab.snapshotBaselines.clear();
      tab.nextRefId = 1;
      if (p.username !== undefined) await page.authenticate({ username: String(p.username), password: String(p.password || "") });
      if (p.url) await page.goto(normalizeUrl(p.url), { waitUntil: "load", timeout: p.timeoutMs || 30000 });
      if (p.active) await page.bringToFront();
      return { tabId: tab.tabId, id: tab.tabId, url: page.url() };
    case "tabs.remove": await page.close(); return { success: true, closedTabId: tab.tabId };
    case "page.snapshot":
      await inlineWait(tab, p);
      return accessibilitySnapshot(tab, { ...p, defaultMaxElements: 80 });
    case "page.click": {
      if (p.selector) {
        const handle = await element(tab, p.selector);
        try {
          const box = await handle.boundingBox().catch(() => null);
          if (box) tab.lastCursor = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          await handle.click({ clickCount: p.dblClick ? 2 : 1 });
        } finally { await handle.dispose(); }
      } else {
        const x = Number(p.x), y = Number(p.y);
        if (Number.isFinite(x) && Number.isFinite(y)) tab.lastCursor = { x, y };
        await page.mouse.click(x, y);
      }
      break;
    }
    case "page.hover": {
      const handle = await element(tab, p.selector);
      try {
        const box = await handle.boundingBox().catch(() => null);
        if (box) tab.lastCursor = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await handle.hover();
      } finally { await handle.dispose(); }
      break;
    }
    case "page.type": {
      if (p.selector) { const handle = await element(tab, p.selector); try { await handle.focus(); } finally { await handle.dispose(); } }
      if (p.clear) { await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control"); await page.keyboard.press("Backspace"); }
      await page.keyboard.type(String(p.text || ""));
      if (p.pressEnter) await page.keyboard.press("Enter");
      break;
    }
    case "page.fillForm":
      for (const field of p.fields || []) {
        const handle = await element(tab, field.selector);
        try {
          const kind = await handle.evaluate(el => ({ tag: el.tagName, type: el.type }));
          if (kind.tag === "SELECT") await handle.select(String(field.value));
          else if (["checkbox", "radio"].includes(kind.type)) {
            if (await handle.evaluate(el => el.checked) !== Boolean(field.value)) await handle.click();
          } else {
            await handle.evaluate(el => { const setter = Object.getOwnPropertyDescriptor(el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")?.set; if (setter) setter.call(el, ""); else el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); });
            await handle.type(String(field.value));
          }
        } finally { await handle.dispose(); }
      }
      if (p.submitSelector) { const handle = await element(tab, p.submitSelector); try { await handle.click(); } finally { await handle.dispose(); } }
      else if (p.pressEnter) await page.keyboard.press("Enter");
      break;
    case "page.pressKey": {
      if (p.selector) { const handle = await element(tab, p.selector); try { await handle.focus(); } finally { await handle.dispose(); } }
      const mapKey = (raw) => {
        const k = String(raw || "").trim();
        const lower = k.toLowerCase();
        if (lower === "ctrl") return "Control";
        if (lower === "cmd" || lower === "command" || lower === "win") return "Meta";
        if (lower === "option") return "Alt";
        if (lower === "esc") return "Escape";
        if (lower === "del") return "Delete";
        if (lower === "space") return " ";
        return k;
      };
      const seq = Array.isArray(p.keys) && p.keys.length > 0 ? p.keys : [p.key];
      const repeat = Math.max(1, Math.min(100, Number(p.repeat) || 1));
      const delayMs = Math.max(0, Math.min(5000, Number(p.delayMs ?? p.delay) || 0));
      for (let r = 0; r < repeat; r++) {
        for (let i = 0; i < seq.length; i++) {
          let combo = String(seq[i] || "");
          let parts;
          if (combo === "+") parts = ["+"];
          else if (combo.endsWith("++")) parts = [...combo.slice(0, -2).split("+").filter(Boolean), "+"];
          else parts = combo.split("+").filter(Boolean);
          const keys = parts.map(mapKey);
          try {
            for (const key of keys.slice(0, -1)) await page.keyboard.down(key);
            if (keys.length > 0) await page.keyboard.press(keys.at(-1));
          } finally {
            for (const key of keys.slice(0, -1).reverse()) await page.keyboard.up(key);
          }
          if (delayMs > 0) await new Promise((res) => setTimeout(res, delayMs));
        }
      }
      break;
    }
    case "page.scroll": await page.mouse.wheel({ deltaX: Number(p.deltaX) || 0, deltaY: Number(p.deltaY) || 0 }); break;
    case "page.drag": {
      let from = { x: p.fromX, y: p.fromY }, to = { x: p.toX, y: p.toY };
      for (const [key, selector] of [["from", p.from || p.fromSelector], ["to", p.to || p.toSelector]]) if (selector) {
        const handle = await element(tab, selector);
        try { const box = await handle.boundingBox(); if (!box) throw new Error(`Element is not visible: ${selector}`); const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }; if (key === "from") from = point; else to = point; }
        finally { await handle.dispose(); }
      }
      if (!Number.isFinite(Number(from.x)) || !Number.isFinite(Number(from.y)) || !Number.isFinite(Number(to.x)) || !Number.isFinite(Number(to.y))) {
        throw new Error("page.drag requires valid source and target coordinates or selectors");
      }
      const button = p.button || "left";
      const holdMs = Math.max(0, Math.min(10000, Number(p.holdMs ?? p.hold) || 0));
      await page.mouse.move(Number(from.x), Number(from.y));
      await page.mouse.down({ button });
      try {
        await page.mouse.move(Number(to.x), Number(to.y), { steps: Math.min(120, Math.max(2, Number(p.steps) || 12)) });
        if (holdMs > 0) await new Promise((res) => setTimeout(res, holdMs));
        tab.lastCursor = { x: Number(to.x), y: Number(to.y) };
      } finally {
        await page.mouse.up({ button });
      }
      break;
    }
    case "page.waitFor": {
      const wantsSettle = Boolean(p.settle) || (typeof p.settle === "number" && p.settle > 0);
      if (p.selector) {
        const handle = await page.waitForSelector(p.selector, { visible: p.state !== "attached" && p.state !== "hidden", hidden: p.state === "hidden", timeout: p.timeoutMs || 10000 });
        await handle?.dispose().catch(() => {});
      }
      else if (p.text) await page.waitForFunction((text, hidden) => !!document.body?.innerText.includes(text) !== hidden, { timeout: p.timeoutMs || 10000 }, p.text, p.state === "hidden");
      if (wantsSettle) {
        const settleRes = await waitForSettleInPage(tab, p);
        return { ...settleRes, tabId: tab.tabId };
      }
      break;
    }
    case "page.handleDialog":
      if (!tab.dialog) throw new Error("No pending dialog");
      if (p.accept === false || p.action === "dismiss") await tab.dialog.dismiss(); else await tab.dialog.accept(p.promptText);
      tab.dialog = null; break;
    case "page.uploadFile": {
      const { validateSafeReadPath } = await import("./artifacts.mjs");
      const safeFiles = await Promise.all((p.files || []).map((f) => validateSafeReadPath(f, { maxBytes: 50 * 1024 * 1024 })));
      const handle = await element(tab, p.selector);
      try { const isInput = await handle.evaluate(el => el.tagName === "INPUT" && el.type === "file");
        if (isInput) await handle.uploadFile(...safeFiles);
        else { const chooser = page.waitForFileChooser(); await handle.click(); await (await chooser).accept(safeFiles); }
      } finally { await handle.dispose(); }
      break;
    }
    case "page.screenshot": {
      await inlineWait(tab, p);
      const outFile = p.path || p.savePath || p.outputPath || "";
      const fmt = resolveDevtoolsScreenshotFormat(p, outFile);
      const shotOpts = {
        type: fmt.type,
        ...(fmt.quality !== undefined ? { quality: fmt.quality } : {})
      };
      const cursorTarget = p.cursorTarget || p.cursorSelector || "";
      const showCursor = Boolean(p.showCursor || cursorTarget);
      let cursorPoint = null;
      if (showCursor) {
        const resolveDocPoint = async (spec) => {
          if (!spec) return null;
          if (typeof spec === "object" && Number.isFinite(Number(spec.x)) && Number.isFinite(Number(spec.y))) {
            return { x: Number(spec.x) + (Number(spec.width) || 0) / 2, y: Number(spec.y) + (Number(spec.height) || 0) / 2 };
          }
          const str = String(spec).trim();
          const coordMatch = str.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
          if (coordMatch) {
            return { x: Number(coordMatch[1]), y: Number(coordMatch[2]) };
          }
          try {
            const handle = await element(tab, str);
            try {
              const box = await handle.boundingBox();
              if (box) return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            } finally { await handle.dispose(); }
          } catch {}
          return null;
        };
        if (cursorTarget) cursorPoint = await resolveDocPoint(cursorTarget);
        if (!cursorPoint && (p.highlightSelector || p.highlight)) cursorPoint = await resolveDocPoint(p.highlightSelector || p.highlight);
        if (!cursorPoint && tab.lastCursor) cursorPoint = { ...tab.lastCursor };
      }

      let injectedCursor = false;
      let data;
      try {
        if (cursorPoint && Number.isFinite(cursorPoint.x) && Number.isFinite(cursorPoint.y)) {
          await page.evaluate(({ x, y }) => {
            document.getElementById("__ap_temp_cursor__")?.remove();
            const el = document.createElement("div");
            el.id = "__ap_temp_cursor__";
            el.style.cssText = `position:fixed;left:${x}px;top:${y}px;pointer-events:none;z-index:2147483647;transform:translate(0,0);`;
            el.innerHTML = '<div style="position:absolute;left:-12px;top:-12px;width:24px;height:24px;border-radius:50%;border:2px solid #0ea5e9;background:rgba(14,165,233,0.14);"></div>' +
              '<svg width="24" height="28" viewBox="0 0 24 28" fill="none" xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:0;top:0;filter:drop-shadow(0 2px 4px rgba(15,23,42,0.45));"><path d="M1 1 L1 22 L6.5 16.8 L10.8 25 L14 23.4 L9.8 15.2 L17.2 15.2 Z" fill="#ffffff" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/></svg>';
            (document.body || document.documentElement)?.appendChild(el);
          }, cursorPoint);
          injectedCursor = true;
        }
        if (p.selector) {
          const handle = await element(tab, p.selector);
          try { data = await handle.screenshot(shotOpts); } finally { await handle.dispose(); }
        } else {
          data = await page.screenshot({ ...shotOpts, fullPage: p.mode === "full", ...(p.clip ? { clip: p.clip } : {}) });
        }
      } finally {
        if (injectedCursor) {
          await page.evaluate(() => document.getElementById("__ap_temp_cursor__")?.remove()).catch(() => {});
        }
      }
      if (p.base64 && !outFile) return { dataUrl: `data:${fmt.mimeType};base64,${Buffer.from(data).toString("base64")}` };
      return writeArtifact(await outputPath(outFile, fmt.allowedExts, "screenshot"), data, {
        overwrite: Boolean(outFile) && p.overwrite !== false
      });
    }
    case "page.getElement": {
      const handle = await element(tab, p.selector);
      try { return await handle.evaluate((el, includeStyles) => { const rect = el.getBoundingClientRect(); return { tagName: el.tagName.toLowerCase(), text: el.textContent, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, ...(includeStyles ? { computedStyles: Object.fromEntries([...getComputedStyle(el)].map(k => [k, getComputedStyle(el).getPropertyValue(k)])) } : {}) }; }, p.includeStyles); }
      finally { await handle.dispose(); }
    }
    case "emulation.set": {
      const merged = { ...tab.emulation, ...p };
      const result = await applyEmulation((m, args) => client.send(m, args), merged);
      tab.emulation = merged; return result;
    }
    case "emulation.resize": return pageCommand(tab, "emulation.set", { viewport: { width: p.width, height: p.height, deviceScaleFactor: p.deviceScaleFactor || 1, mobile: !!p.mobile, touch: !!p.touch } });
    case "css.getStyles": {
      if (/^@\d+$/.test(p.selector || "")) p = { ...p, selector: undefined, backendNodeId: tab.refs.get(p.selector) };
      if (!tab.styleHeaders) {
        tab.styleHeaders = new Map();
        client.on("CSS.styleSheetAdded", e => tab.styleHeaders.set(e.header.styleSheetId, e.header));
        client.on("CSS.styleSheetRemoved", e => tab.styleHeaders.delete(e.styleSheetId));
      }
      return collectCssStyles((m, values) => client.send(m, values), p, tab.styleHeaders);
    }
    case "network.listRequests": {
      const requests = [...tab.requests.values()].filter(r => (!p.filterUrl || r.url.includes(p.filterUrl)) && (!p.method || r.method.toLowerCase() === p.method.toLowerCase()) && (!p.resourceType || r.type?.toLowerCase() === p.resourceType.toLowerCase()));
      return { requests: requests.slice(-Math.min(1000, p.limit || 100)), totalCaptured: tab.requests.size, matchingCount: requests.length };
    }
    case "network.getResponseBody": {
      let request = tab.requests?.get(p.requestId);
      if (!request && tab.transport?.request) {
        const captured = await tab.transport.request("network.listRequests", { tabId: tab.tabId, limit: 1000 }).catch(() => null);
        request = captured?.requests?.find(item => item.id === p.requestId);
      }
      request ||= { id: p.requestId };
      const detail = { ...request };
      if (p.includeRequestBody !== false && !detail.postData) {
        detail.postData = (await client.send("Network.getRequestPostData", { requestId: p.requestId }).catch(() => ({}))).postData;
      }
      if (p.includeResponseBody !== false) {
        const response = await client.send("Network.getResponseBody", { requestId: p.requestId });
        detail.responseBody = response.body;
        detail.base64Encoded = Boolean(response.base64Encoded);
      }
      if (p.requestFilePath && detail.postData !== undefined) {
        detail.requestFilePath = (await writeArtifact(await outputPath(p.requestFilePath, ".network-request", "network-request"), Buffer.from(String(detail.postData)))).path;
      }
      if (p.responseFilePath && detail.responseBody !== undefined) {
        const responseText = detail.base64Encoded ? Buffer.from(detail.responseBody, "base64") : Buffer.from(String(detail.responseBody));
        detail.responseFilePath = (await writeArtifact(await outputPath(p.responseFilePath, ".network-response", "network-response"), responseText)).path;
      }
      return detail;
    }
    case "devtools.getData": return { tabId: tab.tabId, console: tab.console.slice(-(p.limit || 100)), network: [...tab.requests.values()].slice(-(p.limit || 100)) };
    case "performance.metrics": {
      await client.send("Performance.enable");
      const metrics = Object.fromEntries((await client.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
      const memory = {
        jsHeapUsedMB: Number(((metrics.JSHeapUsedSize || 0) / (1024 * 1024)).toFixed(2)),
        jsHeapTotalMB: Number(((metrics.JSHeapTotalSize || 0) / (1024 * 1024)).toFixed(2)),
        domNodes: metrics.Nodes || 0,
        jsEventListeners: metrics.JSEventListeners || 0,
        documents: metrics.Documents || 0,
        frames: metrics.Frames || 0
      };
      return { metrics, memory };
    }
    case "memory.collectGarbage": await client.send("HeapProfiler.collectGarbage"); break;
    case "memory.heapCapability": {
      try {
        // Probe the actual target. A managed context can still be backed by a
        // Chromium build/target that omits HeapProfiler methods.
        await client.send("HeapProfiler.enable");
        return {
          supported: true,
          target: "isolated-devtools",
          snapshot: true,
          baseline: true,
          diff: true,
          collectGarbage: true,
          requiresFilePath: true,
          message: "HeapProfiler is available on this isolated DevTools target; snapshots are saved as real .heapsnapshot files."
        };
      } catch (error) {
        return {
          supported: false,
          target: "isolated-devtools",
          snapshot: false,
          baseline: false,
          diff: false,
          collectGarbage: false,
          code: "HEAPPROFILER_UNAVAILABLE",
          message: `This isolated DevTools target does not expose HeapProfiler: ${error.message}`
        };
      }
    }
    case "memory.heapSnapshot": {
      if (Number(tab.tabId) >= 0) {
        throw new Error("HEAPPROFILER_UNAVAILABLE: real .heapsnapshot files require an isolated DevTools context and a negative tabId");
      }
      if (!p.filePath) throw new Error("Provide filePath to save an isolated tab's .heapsnapshot");
      const action = String(p.action || "snapshot").toLowerCase().replace(/-/g, "_");
      const filePath = await outputPath(p.filePath, ".heapsnapshot", "heap");
      const file = await fs.open(filePath, "wx", 0o600); let writes = Promise.resolve();
      const listener = e => { writes = writes.then(() => file.write(e.chunk)); };
      client.on("HeapProfiler.addHeapSnapshotChunk", listener);
      let garbageCollected = false;
      let garbageCollectionWarning;
      let snapshotComplete = false;
      try {
        try { await client.send("HeapProfiler.enable"); }
        catch (error) {
          const message = String(error?.message || error);
          if (/-32601|unknown method|method not found|not found|not supported|unsupported/i.test(message) && !/timed out|timeout|deadline exceeded/i.test(message)) {
            throw new Error("HEAPPROFILER_UNAVAILABLE: HeapProfiler.enable is not supported by this DevTools target");
          }
          throw error;
        }
        if (p.collectGarbage !== false) {
          try { await client.send("HeapProfiler.collectGarbage"); garbageCollected = true; }
          catch (error) {
            if (!/timed out|timeout|deadline exceeded/i.test(String(error?.message || error)) && /-32601|unknown method|method not found|not found|not supported|unsupported/i.test(String(error?.message || error))) {
              garbageCollectionWarning = "HeapProfiler.collectGarbage is unavailable; captured the snapshot without forced garbage collection.";
            } else throw error;
          }
        }
        try { await client.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false }); }
        catch (error) {
          const message = String(error?.message || error);
          if (/-32601|unknown method|method not found|not found|not supported|unsupported/i.test(message) && !/timed out|timeout|deadline exceeded/i.test(message)) {
            throw new Error("HEAPPROFILER_UNAVAILABLE: HeapProfiler.takeHeapSnapshot is not supported by this DevTools target");
          }
          throw error;
        }
        await writes;
        snapshotComplete = true;
      }
      finally {
        client.off("HeapProfiler.addHeapSnapshotChunk", listener);
        await writes.catch(() => {});
        await file.close();
        if (!snapshotComplete) await fs.unlink(filePath).catch(() => {});
      }
      const baselineKey = `${tab.contextId}:${tab.tabId}`;
      const previousBaseline = isolatedHeapBaselines.get(baselineKey) || null;
      const wantsDiff = ["diff", "check_leak", "leak"].includes(action) || Boolean(p.compareWithBaseline);
      const firstDiffNeedsBaseline = !previousBaseline && wantsDiff;
      const wantsBaseline = action === "baseline" || Boolean(p.recordBaseline) || (!previousBaseline && !wantsDiff) || firstDiffNeedsBaseline;
      let leakAnalysis;
      if (previousBaseline && wantsDiff) {
        leakAnalysis = await analyzeHeapSnapshot({
          action: "compare",
          baseFilePath: previousBaseline,
          currentFilePath: filePath,
          maxItems: p.maxConstructors
        });
      } else if (firstDiffNeedsBaseline) {
        leakAnalysis = {
          hasBaseline: false,
          leakSuspected: false,
          severity: "none",
          message: "No isolated heap baseline existed; saved this snapshot as the baseline for the next diff."
        };
      }
      if (wantsBaseline) isolatedHeapBaselines.set(baselineKey, filePath);
      return {
        success: true,
        target: "isolated-devtools",
        action,
        path: filePath,
        bytes: (await fs.stat(filePath)).size,
        garbageCollected,
        baselineRecorded: wantsBaseline,
        ...(wantsBaseline ? { baselinePath: filePath } : previousBaseline ? { baselinePath: previousBaseline } : {}),
        ...(leakAnalysis ? { leakAnalysis } : {}),
        ...(garbageCollectionWarning ? { garbageCollectionWarning } : {})
      };
    }
    case "session.start": case "page.setBusy": return { success: true, tabId: tab.tabId };
    case "session.end": if (p.closeTab) await page.close(); return { success: true, tabId: tab.tabId };
    default: throw new Error(`Command not supported in an isolated context: ${method}`);
  }
  const waitMeta = await inlineWait(tab, p);
  const wantsSnapshotDiff = Boolean(p.snapshotDiff || p.diffSnapshot);
  const wantsSnapshot = Boolean(p.includeSnapshot || wantsSnapshotDiff);
  let snapshot;
  if (wantsSnapshot) {
    const explicitSnapMax = p.snapshotMaxElements ?? p.maxElements;
    snapshot = await accessibilitySnapshot(tab, {
      ...p,
      ...(explicitSnapMax !== undefined && explicitSnapMax !== null && explicitSnapMax !== "" ? { maxElements: explicitSnapMax } : { maxElements: undefined }),
      defaultMaxElements: 80,
      diff: Boolean(wantsSnapshotDiff || p.diff)
    });
  }
  return {
    success: true,
    tabId: tab.tabId,
    ...(waitMeta?.settleResult ? { settleResult: waitMeta.settleResult } : {}),
    ...(snapshot !== undefined ? { snapshot } : {})
  };
}
