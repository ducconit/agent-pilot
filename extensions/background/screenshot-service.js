/**
 * Agent Pilot - Screenshot Service
 * Captures high-resolution tab screenshots via CDP (background tabs) or captureVisibleTab
 */

import { attachedTabs, CDP_SCREENSHOT_TIMEOUT_MS, cleanupDebuggerState, logDebug } from "./constants.js";
import { attachDebugger, sendCdpCommand } from "./cdp-manager.js";
import { sendTabMessageWithRetry } from "./tab-manager.js";
import {
  dataUrlToBlob,
  blobToDataUrl,
  annotateDataUrlInWorker,
  parseAnnotationSpecItem,
  parseCoordinateTarget
} from "./screenshot-annotator.js";

export { annotateDataUrlInWorker, parseAnnotationSpecItem };

/**
 * Normalize screenshot format ("png" | "jpeg" | "webp") and quality (1..100).
 * When rawFormat is omitted, infers the format from rawPath extension if recognized.
 */
export function normalizeScreenshotFormat(rawFormat, rawQuality, rawPath = "") {
  let lower = String(rawFormat || "").toLowerCase().trim();
  if (!lower && rawPath) {
    const lowerPath = String(rawPath).toLowerCase().trim();
    if (lowerPath.endsWith(".webp")) lower = "webp";
    else if (lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg")) lower = "jpeg";
    else if (lowerPath.endsWith(".png")) lower = "png";
  }
  const format = lower === "jpg" || lower === "jpeg" ? "jpeg" : lower === "webp" ? "webp" : "png";
  const mimeType = format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
  let quality = undefined;
  if (format === "jpeg" || format === "webp") {
    const parsed = Number(rawQuality);
    quality = Number.isFinite(parsed) && parsed > 0 ? Math.max(1, Math.min(100, Math.round(parsed))) : 85;
  }
  return {
    format,
    mimeType,
    quality,
    canvasQuality: quality !== undefined ? quality / 100 : undefined
  };
}

/**
 * OffscreenCanvas-based image cropping utility for Service Workers
 */
export async function cropDataUrlInWorker(dataUrl, clip, formatOpts = {}) {
  if (!clip || !clip.width || !clip.height || typeof OffscreenCanvas === "undefined") {
    return dataUrl;
  }
  let bitmap = null;
  let overlayBitmap = null;
  try {
    const blob = dataUrlToBlob(dataUrl);
    bitmap = await createImageBitmap(blob);
    const imgW = bitmap.width;
    const imgH = bitmap.height;

    const vpW = clip.pageWidth || clip.viewportWidth || (clip.devicePixelRatio ? imgW / clip.devicePixelRatio : imgW);
    const vpH = clip.pageHeight || clip.viewportHeight || (clip.devicePixelRatio ? imgH / clip.devicePixelRatio : imgH);
    const scaleX = imgW / vpW;
    const scaleY = imgH / vpH;

    let sx = Math.round(clip.x * scaleX);
    let sy = Math.round(clip.y * scaleY);
    let sw = Math.round(clip.width * scaleX);
    let sh = Math.round(clip.height * scaleY);

    sx = Math.max(0, Math.min(sx, imgW - 1));
    sy = Math.max(0, Math.min(sy, imgH - 1));
    sw = Math.max(1, Math.min(sw, imgW - sx));
    sh = Math.max(1, Math.min(sh, imgH - sy));

    const canvas = new OffscreenCanvas(sw, sh);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
      bitmap = null;
    }

    // Composite in-page drawing / annotation overlay if provided
    const overlayUrl = (clip && clip.overlayDataUrl) || formatOpts.overlayDataUrl;
    if (overlayUrl && typeof overlayUrl === "string" && overlayUrl.startsWith("data:image/")) {
      try {
        const overlayBlob = dataUrlToBlob(overlayUrl);
        overlayBitmap = await createImageBitmap(overlayBlob);
        ctx.drawImage(overlayBitmap, 0, 0, sw, sh);
      } catch (overlayErr) {
        logDebug("cropDataUrlInWorker overlay draw failed", overlayErr);
      } finally {
        if (overlayBitmap && typeof overlayBitmap.close === "function") {
          overlayBitmap.close();
          overlayBitmap = null;
        }
      }
    }

    const croppedBlob = await canvas.convertToBlob({
      type: formatOpts.mimeType || "image/png",
      ...(formatOpts.canvasQuality !== undefined ? { quality: formatOpts.canvasQuality } : {})
    });
    canvas.width = 0;
    canvas.height = 0;
    return await blobToDataUrl(croppedBlob);
  } catch (err) {
    logDebug("OffscreenCanvas crop", err);
    return dataUrl;
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
    if (overlayBitmap && typeof overlayBitmap.close === "function") {
      overlayBitmap.close();
    }
  }
}

async function convertDataUrlFormatInWorker(dataUrl, formatOpts = {}) {
  if (!dataUrl || typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
    return dataUrl;
  }
  let bitmap = null;
  try {
    const blob = dataUrlToBlob(dataUrl);
    bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height);
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
      bitmap = null;
    }
    const convertedBlob = await canvas.convertToBlob({
      type: formatOpts.mimeType || "image/png",
      ...(formatOpts.canvasQuality !== undefined ? { quality: formatOpts.canvasQuality } : {})
    });
    canvas.width = 0;
    canvas.height = 0;
    return await blobToDataUrl(convertedBlob);
  } catch (err) {
    logDebug("OffscreenCanvas format convert", err);
    return dataUrl;
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}


function toArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function sendTabMessageFast(tabId, message, timeoutMs = 250) {
  if (typeof chrome === "undefined" || typeof chrome.tabs?.sendMessage !== "function") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      chrome.tabs.sendMessage(tabId, message, (res) => {
        if (chrome.runtime?.lastError) {
          finish(null);
          return;
        }
        finish(res || null);
      });
    } catch (_) {
      finish(null);
    }
  });
}

async function suppressCaptureOverlays(tabId) {
  const res = await sendTabMessageFast(tabId, {
    action: "set_capture_overlay",
    scope: "screenshot",
    active: true,
    hideBorder: true,
    hideCursor: true
  });
  if (res?.success) {
    await new Promise((r) => setTimeout(r, 20));
    return true;
  }
  return false;
}

async function restoreCaptureOverlays(tabId) {
  await sendTabMessageFast(tabId, {
    action: "set_capture_overlay",
    scope: "screenshot",
    active: false
  });
}

async function resolveAnnotationOptions(tabId, params, targetTab, clip, mode) {
  if (!params || typeof params !== "object") return null;
  const title = params.title || params.caption || params.text || "";
  const description = params.description || params.subtitle || "";
  const step = params.step;
  const captionPosition = params.captionPosition || params.position || "bottom";
  const highlightSelector = params.highlightSelector || params.highlight || "";
  const spotlight = Boolean(params.spotlight);
  let highlightRect = params.highlightBox && typeof params.highlightBox === "object"
    ? { ...params.highlightBox }
    : null;

  const isFullPage = mode === "full" || mode === "fullpage";
  const selectorCache = new Map();
  const resolveTargetRect = async (targetSpec, explicitRect = null) => {
    if (explicitRect && typeof explicitRect === "object" && Number(explicitRect.width) > 0 && Number(explicitRect.height) > 0) {
      return { ...explicitRect };
    }
    if (!targetSpec) return null;
    if (typeof targetSpec === "object" && Number(targetSpec.width) > 0 && Number(targetSpec.height) > 0) {
      return { ...targetSpec };
    }
    if (typeof targetSpec === "object" && Number.isFinite(Number(targetSpec.x)) && Number.isFinite(Number(targetSpec.y))) {
      return {
        x: Number(targetSpec.x),
        y: Number(targetSpec.y),
        width: Number(targetSpec.width) || 4,
        height: Number(targetSpec.height) || 4
      };
    }
    const str = String(targetSpec).trim();
    if (!str) return null;
    const coordRect = parseCoordinateTarget(str);
    if (coordRect) {
      return {
        ...coordRect,
        viewportWidth: clip ? clip.width : targetTab?.width,
        viewportHeight: clip ? clip.height : targetTab?.height
      };
    }
    if (selectorCache.has(str)) {
      const cached = selectorCache.get(str);
      return cached ? { ...cached } : null;
    }
    try {
      const elRes = await sendTabMessageWithRetry(tabId, {
        action: "get_element_info",
        selector: str,
        scrollIntoView: false
      });
      if (elRes && elRes.success && elRes.rect && elRes.rect.width > 0 && elRes.rect.height > 0) {
        const rectObj = {
          x: elRes.rect.x + (isFullPage ? Number(elRes.viewport?.scrollX || 0) : 0),
          y: elRes.rect.y + (isFullPage ? Number(elRes.viewport?.scrollY || 0) : 0),
          width: elRes.rect.width,
          height: elRes.rect.height,
          viewportWidth: elRes.viewport?.width || targetTab?.width,
          viewportHeight: elRes.viewport?.height || targetTab?.height,
          devicePixelRatio: elRes.viewport?.devicePixelRatio
        };
        if ((mode === "element" || mode === "region") && clip) {
          rectObj.x = Math.max(0, rectObj.x - clip.x);
          rectObj.y = Math.max(0, rectObj.y - clip.y);
          rectObj.viewportWidth = clip.width;
          rectObj.viewportHeight = clip.height;
        }
        selectorCache.set(str, rectObj);
        return { ...rectObj };
      }
    } catch (err) {
      logDebug("annotation selector lookup", err);
    }
    selectorCache.set(str, null);
    return null;
  };

  // Pre-warm unique selector lookups concurrently to avoid serial IPC waterfall.
  const uniqueSelectors = new Set();
  const collectSpecSelector = (type, list) => {
    for (const raw of toArray(list)) {
      const parsed = parseAnnotationSpecItem(type, raw);
      if (!parsed) continue;
      for (const candidate of [parsed.selector, parsed.target, parsed.to, parsed.from]) {
        if (typeof candidate === "string" && candidate.trim() && !parseCoordinateTarget(candidate.trim())) {
          uniqueSelectors.add(candidate.trim());
        }
      }
    }
  };
  if (highlightSelector && !highlightRect) uniqueSelectors.add(String(highlightSelector).trim());
  collectSpecSelector("box", params.boxes || params.box);
  collectSpecSelector("circle", params.circles || params.circle);
  collectSpecSelector("arrow", params.arrows || params.arrow);
  collectSpecSelector("callout", params.callouts || params.callout);
  collectSpecSelector("badge", params.badges || params.badge);
  collectSpecSelector("icon", params.icons || params.icon);
  collectSpecSelector("redact", params.redact || params.redactions);
  if (uniqueSelectors.size > 1) {
    await Promise.all([...uniqueSelectors].map((sel) => resolveTargetRect(sel)));
  }

  if (highlightSelector && !highlightRect) {
    highlightRect = await resolveTargetRect(highlightSelector);
  }

  const boxes = [];
  for (const raw of toArray(params.boxes || params.box)) {
    const parsed = parseAnnotationSpecItem("box", raw);
    if (!parsed) continue;
    const rect = await resolveTargetRect(parsed.selector || parsed.target, parsed.rect || parsed.box);
    if (rect) boxes.push({ ...parsed, rect });
  }

  const circles = [];
  for (const raw of toArray(params.circles || params.circle)) {
    const parsed = parseAnnotationSpecItem("circle", raw);
    if (!parsed) continue;
    const rect = await resolveTargetRect(parsed.selector || parsed.target, parsed.rect);
    if (rect) circles.push({ ...parsed, rect });
  }

  const arrows = [];
  for (const raw of toArray(params.arrows || params.arrow)) {
    const parsed = parseAnnotationSpecItem("arrow", raw);
    if (!parsed) continue;
    const toRect = await resolveTargetRect(parsed.to || parsed.selector || parsed.target, parsed.toRect || parsed.rect);
    const fromRect = parsed.from || parsed.fromRect ? await resolveTargetRect(parsed.from, parsed.fromRect) : null;
    if (toRect) arrows.push({ ...parsed, toRect, fromRect });
  }

  const callouts = [];
  for (const raw of toArray(params.callouts || params.callout)) {
    const parsed = parseAnnotationSpecItem("callout", raw);
    if (!parsed) continue;
    const rect = await resolveTargetRect(parsed.selector || parsed.to || parsed.target, parsed.rect);
    if (rect) callouts.push({ ...parsed, rect });
  }

  const rawBadges = toArray(params.badges || params.badge);
  const badges = [];
  for (let i = 0; i < rawBadges.length; i++) {
    const parsed = parseAnnotationSpecItem("badge", rawBadges[i], i);
    if (!parsed) continue;
    const rect = await resolveTargetRect(parsed.selector || parsed.target, parsed.rect);
    if (rect) badges.push({ ...parsed, rect });
  }

  const icons = [];
  for (const raw of toArray(params.icons || params.icon)) {
    const parsed = parseAnnotationSpecItem("icon", raw);
    if (!parsed) continue;
    const rect = await resolveTargetRect(parsed.selector || parsed.target, parsed.rect);
    if (rect) icons.push({ ...parsed, rect });
  }

  const redactRects = [];
  for (const raw of toArray(params.redact || params.redactions)) {
    const parsed = parseAnnotationSpecItem("redact", raw);
    if (!parsed) continue;
    const rect = await resolveTargetRect(parsed.selector || parsed.target, parsed.rect);
    if (rect) redactRects.push({ ...parsed, rect });
  }

  const annotateInteractive = Boolean(
    params.annotateInteractive ||
    params.interactive ||
    params.setOfMarks ||
    params.som ||
    params.labels
  );
  const somColor = params.somColor || params.somTheme || "amber";
  const interactiveMarks = [];

  if (annotateInteractive) {
    try {
      let snapData = params.snapshotData && Array.isArray(params.snapshotData.elements)
        ? params.snapshotData
        : null;
      if (!snapData) {
        const snapRes = await sendTabMessageWithRetry(tabId, {
          action: "get_snapshot",
          maxElements: Math.min(Number(params.maxInteractiveElements || params.maxElements) || 80, 200),
          format: "json",
          ...(params.agentId ? { agentId: params.agentId } : {}),
          ...(params.baselineScope ? { baselineScope: params.baselineScope } : {})
        });
        snapData = snapRes?.result !== undefined ? snapRes.result : snapRes;
      }
      if (snapData && Array.isArray(snapData.elements)) {
        const vpW = snapData.viewport?.width || targetTab?.width || 1280;
        const vpH = snapData.viewport?.height || targetTab?.height || 800;
        const dpr = snapData.viewport?.devicePixelRatio || 1;
        const scrollX = isFullPage ? Number(snapData.scrollX || 0) : 0;
        const scrollY = isFullPage ? Number(snapData.scrollY || 0) : 0;

        for (const it of snapData.elements) {
          const bx = it.bounds ? it.bounds.x : (it.rect ? it.rect.x - Math.round(it.rect.width / 2) : 0);
          const by = it.bounds ? it.bounds.y : (it.rect ? it.rect.y - Math.round(it.rect.height / 2) : 0);
          const bw = it.bounds ? it.bounds.width : (it.rect ? it.rect.width : 0);
          const bh = it.bounds ? it.bounds.height : (it.rect ? it.rect.height : 0);

          if (bw <= 0 || bh <= 0) continue;

          // In visible mode, skip elements completely outside the current viewport
          if (!isFullPage) {
            if (by + bh <= 0 || by >= vpH || bx + bw <= 0 || bx >= vpW) {
              continue;
            }
          }

          const rectObj = {
            x: bx + scrollX,
            y: by + scrollY,
            width: bw,
            height: bh,
            viewportWidth: vpW,
            viewportHeight: vpH,
            devicePixelRatio: dpr
          };

          if ((mode === "element" || mode === "region") && clip) {
            rectObj.x = Math.max(0, rectObj.x - clip.x);
            rectObj.y = Math.max(0, rectObj.y - clip.y);
            rectObj.viewportWidth = clip.width;
            rectObj.viewportHeight = clip.height;
          }

          interactiveMarks.push({
            index: it.index,
            ref: it.ref || `@${it.index}`,
            label: it.label || "",
            rect: rectObj
          });
        }
      }
    } catch (snapErr) {
      logDebug("Set-of-Marks snapshot lookup error", snapErr);
    }
  }

  const cursorTarget = params.cursorTarget || params.cursorSelector || "";
  const showCursor = Boolean(params.showCursor || cursorTarget);
  let cursor = null;
  if (showCursor) {
    let cursorRect = null;
    if (cursorTarget) {
      cursorRect = await resolveTargetRect(cursorTarget);
    } else if (highlightRect) {
      cursorRect = { ...highlightRect };
    } else {
      const posRes = await sendTabMessageFast(tabId, { action: "get_cursor_pos" });
      if (posRes && posRes.success && Number.isFinite(Number(posRes.x)) && Number.isFinite(Number(posRes.y))) {
        const rectObj = {
          x: Number(posRes.x) + (isFullPage ? Number(posRes.viewport?.scrollX || 0) : 0),
          y: Number(posRes.y) + (isFullPage ? Number(posRes.viewport?.scrollY || 0) : 0),
          width: 4,
          height: 4,
          viewportWidth: posRes.viewport?.width || targetTab?.width,
          viewportHeight: posRes.viewport?.height || targetTab?.height,
          devicePixelRatio: posRes.viewport?.devicePixelRatio
        };
        if ((mode === "element" || mode === "region") && clip) {
          rectObj.x = rectObj.x - clip.x;
          rectObj.y = rectObj.y - clip.y;
          rectObj.viewportWidth = clip.width;
          rectObj.viewportHeight = clip.height;
          if (rectObj.x >= 0 && rectObj.x <= clip.width && rectObj.y >= 0 && rectObj.y <= clip.height) {
            cursorRect = rectObj;
          }
        } else {
          cursorRect = rectObj;
        }
      }
    }
    if (cursorRect) {
      cursor = { rect: cursorRect, color: params.cursorColor || "" };
    }
  }

  const hasAny =
    Boolean(title) ||
    Boolean(description) ||
    (step !== undefined && step !== null && String(step).trim() !== "") ||
    Boolean(highlightRect) ||
    boxes.length > 0 ||
    circles.length > 0 ||
    arrows.length > 0 ||
    callouts.length > 0 ||
    badges.length > 0 ||
    icons.length > 0 ||
    redactRects.length > 0 ||
    interactiveMarks.length > 0 ||
    Boolean(cursor);

  if (!hasAny) {
    return null;
  }
  return {
    title,
    description,
    step,
    captionPosition,
    highlightRect,
    boxes,
    circles,
    arrows,
    callouts,
    badges,
    icons,
    redactRects,
    spotlight,
    interactiveMarks,
    somColor,
    cursor
  };
}

/**
 * Capture screenshot of a tab (supports background tabs without stealing focus)
 */
export async function captureTabScreenshot(tabId, params = {}) {
  const mode = params.mode || "visible";
  let targetTab = null;
  try {
    targetTab = await chrome.tabs.get(tabId);
  } catch (e) {
    throw new Error(`Target tab ${tabId} not found: ${e.message}`);
  }

  const isTabActive = Boolean(targetTab && targetTab.active);
  const isFullPage = mode === "full" || mode === "fullpage";

  let clip = null;
  if (params.clip && typeof params.clip === "object") {
    clip = {
      ...params.clip,
      x: Number(params.clip.x),
      y: Number(params.clip.y),
      width: Number(params.clip.width),
      height: Number(params.clip.height)
    };
  }

  if (mode === "region") {
    if (!clip && params.x !== undefined && params.y !== undefined && params.width !== undefined && params.height !== undefined) {
      clip = {
        x: Math.round(Number(params.x)),
        y: Math.round(Number(params.y)),
        width: Math.round(Number(params.width)),
        height: Math.round(Number(params.height))
      };
    }
    if (!clip || typeof clip.x !== "number" || typeof clip.y !== "number" || isNaN(clip.x) || isNaN(clip.y) || isNaN(clip.width) || isNaN(clip.height) || clip.width <= 0 || clip.height <= 0) {
      throw new Error(`Screenshot mode 'region' requires valid coordinates: clip { x, y, width, height } or flat x, y, width, height`);
    }
  } else if (mode === "element" && !clip) {
    if (!params.selector) {
      throw new Error(`Screenshot mode 'element' requires a 'selector' parameter`);
    }
    const elRes = await sendTabMessageWithRetry(tabId, {
      action: "get_element_info",
      selector: params.selector,
      scrollIntoView: true
    });
    if (!elRes || !elRes.success || !elRes.rect) {
      throw new Error(`Element not found for selector: ${params.selector}`);
    }
    const rect = elRes.rect;
    if (rect.width <= 0 || rect.height <= 0) {
      throw new Error(`Element has zero dimensions (${rect.width}x${rect.height}) for selector: ${params.selector}`);
    }
    clip = {
      x: Math.max(0, rect.x),
      y: Math.max(0, rect.y),
      width: rect.width,
      height: rect.height
    };
    if (elRes.viewport) {
      clip.viewportWidth = elRes.viewport.width;
      clip.viewportHeight = elRes.viewport.height;
      clip.devicePixelRatio = elRes.viewport.devicePixelRatio;
    }
    // Allow small pause for render tree to settle after scrolling
    await new Promise(r => setTimeout(r, 60));
  }

  if (clip && !clip.viewportWidth && targetTab?.width && targetTab?.height) {
    clip.viewportWidth = targetTab.width;
    clip.viewportHeight = targetTab.height;
  }

  const annotationOpts = await resolveAnnotationOptions(tabId, params, targetTab, clip, mode);
  const outPathHint = params.path || params.savePath || params.outputPath || "";
  const formatOpts = normalizeScreenshotFormat(params.format, params.quality, outPathHint);

  const overlaySuppressed = await suppressCaptureOverlays(tabId);
  try {
    let cdpFailureReason = "";
    // If targetTab is running in background or CDP is attached or full page requested, capture via CDP
    if (!isTabActive || attachedTabs.has(tabId) || isFullPage) {
      let attachRes = null;
      const bcast = typeof params.broadcastFn === "function" ? params.broadcastFn : null;
      if (!attachedTabs.has(tabId)) {
        attachRes = await attachDebugger(tabId, bcast).catch((err) => ({
          success: false,
          error: err && err.message ? err.message : String(err)
        }));
        if (!attachedTabs.has(tabId)) {
          // Allow transient debugger detach/attach transition to settle
          await new Promise((r) => setTimeout(r, 200));
          attachRes = await attachDebugger(tabId, bcast).catch((err) => ({
            success: false,
            error: err && err.message ? err.message : String(err)
          }));
        }
      }

      if (attachedTabs.has(tabId)) {
        const cdpParams = {
          format: formatOpts.format,
          ...(formatOpts.quality !== undefined ? { quality: formatOpts.quality } : {}),
          ...(isFullPage ? { captureBeyondViewport: true } : {}),
          fromSurface: true
        };
        if ((mode === "element" || mode === "region") && clip) {
          cdpParams.clip = {
            x: Math.max(0, clip.x),
            y: Math.max(0, clip.y),
            width: Math.max(1, clip.width),
            height: Math.max(1, clip.height),
            scale: 1
          };
        }
        try {
          let res;
          let requiresCrop = false;
          try {
            res = await sendCdpCommand(tabId, "Page.captureScreenshot", cdpParams, CDP_SCREENSHOT_TIMEOUT_MS);
          } catch (firstErr) {
            logDebug("CDP screenshot initial attempt note", firstErr);
            if (/not attached|no debugger/i.test(firstErr?.message || "")) {
              cleanupDebuggerState(tabId);
              await attachDebugger(tabId, bcast).catch(() => {});
            }
            res = await sendCdpCommand(
              tabId,
              "Page.captureScreenshot",
              {
                format: formatOpts.format,
                ...(formatOpts.quality !== undefined ? { quality: formatOpts.quality } : {}),
                ...(isFullPage ? { captureBeyondViewport: true } : {}),
                fromSurface: true
              },
              CDP_SCREENSHOT_TIMEOUT_MS
            );
            requiresCrop = Boolean((mode === "element" || mode === "region") && clip);
          }

          let resultUrl = `data:${formatOpts.mimeType};base64,` + res.data;
          const overlayUrl = params.overlayDataUrl || (clip && clip.overlayDataUrl) || undefined;
          if (requiresCrop && clip) {
            const cropOpts = { ...formatOpts, ...(overlayUrl ? { overlayDataUrl: overlayUrl } : {}) };
            resultUrl = await cropDataUrlInWorker(resultUrl, clip, cropOpts);
            requiresCrop = false;
          } else if (overlayUrl) {
            const compClip = {
              x: 0,
              y: 0,
              width: clip ? clip.width : (targetTab?.width || 1280),
              height: clip ? clip.height : (targetTab?.height || 800),
              pageWidth: clip ? clip.width : (targetTab?.width || 1280),
              pageHeight: clip ? clip.height : (targetTab?.height || 800),
              overlayDataUrl: overlayUrl
            };
            resultUrl = await cropDataUrlInWorker(resultUrl, compClip, { ...formatOpts, overlayDataUrl: overlayUrl });
          }
          let annotated = false;
          if (annotationOpts) {
            const annRes = await annotateDataUrlInWorker(resultUrl, annotationOpts, formatOpts);
            resultUrl = annRes.dataUrl;
            annotated = annRes.annotated;
          }

          return {
            success: true,
            tabId,
            format: formatOpts.format,
            isBackgroundTab: !isTabActive,
            dataUrl: resultUrl,
            clip: clip,
            requiresCrop,
            ...(annotated ? { annotated: true } : {}),
            ...(annotationOpts?.interactiveMarks?.length ? { interactiveCount: annotationOpts.interactiveMarks.length } : {})
          };
        } catch (cdpErr) {
          logDebug(`CDP screenshot failed on tab ${tabId}`, cdpErr);
          cdpFailureReason = cdpErr?.message || String(cdpErr);
          if (!isTabActive && isFullPage) {
            throw new Error(`CDP screenshot failed on background tab ${tabId}: ${cdpFailureReason}`);
          }
        }
      } else if (!isTabActive) {
        cdpFailureReason = attachRes?.error ? String(attachRes.error) : "CDP debugger attachment failed";
      }
    }

    if (!isTabActive) {
      if (!isFullPage) {
        const fallbackCheck = await canFallbackActivateWithoutFocusTheft(targetTab, params);
        if (fallbackCheck.allowed) {
          let prevTabId = null;
          try {
            if (typeof chrome.tabs?.query === "function" && targetTab?.windowId !== undefined) {
              const activeTabs = await chrome.tabs.query({ windowId: targetTab.windowId, active: true });
              if (Array.isArray(activeTabs) && activeTabs[0]?.id && activeTabs[0].id !== tabId) {
                prevTabId = activeTabs[0].id;
              }
            }
            await chrome.tabs.update(tabId, { active: true });
            await new Promise((r) => setTimeout(r, 80));
            const shot = await captureVisibleTabAndProcess(tabId, targetTab, mode, clip, formatOpts, annotationOpts, params);
            return { ...shot, isBackgroundTab: true, fallbackCapture: "visibleTab" };
          } finally {
            if (prevTabId !== null) {
              try { await chrome.tabs.update(prevTabId, { active: true }); } catch (_) {}
            }
          }
        }
      }

      if (/chrome-extension:\/\//i.test(cdpFailureReason)) {
        throw new Error(
          `Cannot capture background tab ${tabId}: CDP blocked by another Chrome extension's iframe (${cdpFailureReason}). Retry with bringToFront: true for an instant capture-and-restore fallback, or use an isolated DevTools context (createContext / isolatedContext).`
        );
      }
      if (cdpFailureReason) {
        throw new Error(`Cannot capture background tab ${tabId}: CDP debugger attachment failed (${cdpFailureReason})`);
      }
      throw new Error(`Cannot capture background tab ${tabId} without active CDP`);
    }

    return await captureVisibleTabAndProcess(tabId, targetTab, mode, clip, formatOpts, annotationOpts, params);
  } finally {
    if (overlaySuppressed) {
      await restoreCaptureOverlays(tabId);
    }
  }
}

async function canFallbackActivateWithoutFocusTheft(targetTab, params = {}) {
  if (params.bringToFront) {
    return { allowed: true, reason: "bringToFront" };
  }
  try {
    if (typeof chrome !== "undefined" && typeof chrome.windows?.get === "function" && targetTab?.windowId !== undefined) {
      const win = await chrome.windows.get(targetTab.windowId);
      if (win && win.focused === false) {
        return { allowed: true, reason: "unfocusedWindow" };
      }
    }
  } catch (_) {}
  return { allowed: false, reason: "" };
}

function captureVisibleTabAndProcess(tabId, targetTab, mode, clip, formatOpts, annotationOpts, params = {}) {
  const winId = targetTab?.windowId || null;
  const visibleFormat = formatOpts.format === "jpeg" ? "jpeg" : "png";
  const visibleOpts = {
    format: visibleFormat,
    ...(visibleFormat === "jpeg" && formatOpts.quality !== undefined ? { quality: formatOpts.quality } : {})
  };
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(winId, visibleOpts, async (rawUrl) => {
      try {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        const needsCrop = Boolean((mode === "element" || mode === "region") && clip);
        const overlayUrl = params.overlayDataUrl || (clip && clip.overlayDataUrl) || undefined;
        const cropOpts = {
          ...formatOpts,
          ...(overlayUrl ? { overlayDataUrl: overlayUrl } : {})
        };
        let finalUrl = rawUrl;
        if (needsCrop) {
          finalUrl = await cropDataUrlInWorker(rawUrl, clip, cropOpts);
        } else if (overlayUrl) {
          const fullClip = {
            x: 0,
            y: 0,
            width: targetTab?.width || 1280,
            height: targetTab?.height || 800,
            pageWidth: targetTab?.width || 1280,
            pageHeight: targetTab?.height || 800,
            overlayDataUrl: overlayUrl
          };
          finalUrl = await cropDataUrlInWorker(rawUrl, fullClip, cropOpts);
        }
        let annotated = false;
        if (annotationOpts) {
          const annRes = await annotateDataUrlInWorker(finalUrl, annotationOpts, formatOpts);
          finalUrl = annRes.dataUrl;
          annotated = annRes.annotated;
        }
        if (!needsCrop && !annotated && visibleFormat !== formatOpts.format) {
          finalUrl = await convertDataUrlFormatInWorker(finalUrl, formatOpts);
        }
        resolve({
          success: true,
          tabId,
          format: formatOpts.format,
          isBackgroundTab: false,
          dataUrl: finalUrl,
          clip: clip,
          requiresCrop: false,
          ...(annotated ? { annotated: true } : {}),
          ...(annotationOpts?.interactiveMarks?.length ? { interactiveCount: annotationOpts.interactiveMarks.length } : {})
        });
      } catch (err) {
        reject(err);
      }
    });
  });
}
