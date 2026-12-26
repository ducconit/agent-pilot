/**
 * Agent Pilot - Agent bridge handler: devtools.getData
 * Aggregates buffered console/network events plus live performance metrics.
 * Moved verbatim from bridge-client.js; behaviour must stay identical.
 */

import { attachedTabs, getBuffer, LIMITS, NO_TARGET_TAB_ERROR } from "../constants.js";
import { attachDebugger, getPerformanceMetrics } from "../cdp-manager.js";

const STATIC_RESOURCE_TYPES = new Set(["image", "media", "font", "stylesheet", "manifest"]);
const STATIC_URL_RE = /\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|eot|css|mp4|webm|mp3|wav)(?:[?#]|$)/i;

const DEVTOOLS_DETAIL_LEVELS = new Set(["summary", "standard", "full"]);

function normalizeDetailLevel(value) {
  const detail = String(value || "full").trim().toLowerCase();
  return DEVTOOLS_DETAIL_LEVELS.has(detail) ? detail : "full";
}

function compactConsoleEntry(entry) {
  return {
    id: entry.id,
    msgid: entry.msgid,
    navigationId: entry.navigationId,
    type: entry.type,
    text: entry.text,
    url: entry.stackTrace?.callFrames?.find((frame) => frame.url)?.url || entry.url,
    timestamp: entry.timestamp
  };
}

export function isStaticNetworkEntry(entry) {
  if (!entry) return false;
  const rType = String(entry.type || "").toLowerCase();
  if (STATIC_RESOURCE_TYPES.has(rType)) return true;
  const url = entry.url || "";
  return url.startsWith("data:") || STATIC_URL_RE.test(url);
}

export function isFailedNetworkEntry(entry) {
  if (!entry) return false;
  return (
    entry.status === "failed" ||
    Boolean(entry.errorText) ||
    (typeof entry.status === "number" && entry.status >= 400)
  );
}

export function compactNetworkEntry(entry) {
  const out = {
    id: entry.id,
    method: entry.method,
    status: entry.status,
    type: entry.type,
    url: entry.url,
    finished: entry.finished
  };
  if (entry.durationMs !== undefined) out.durationMs = entry.durationMs;
  if (entry.transferKB !== undefined) out.transferKB = entry.transferKB;
  if (entry.errorText !== undefined) out.errorText = entry.errorText;
  return out;
}

const NETWORK_IDLE_POLL_MS = 50;
const NETWORK_IDLE_MAX_AGE_MS = 30000;
const NETWORK_IDLE_IGNORED_TYPES = new Set(["websocket", "eventsource"]);

/**
 * Poll the tab's CDP network buffer until zero in-flight requests remain
 * continuously for `idleMs`. Ignores long-lived WebSocket/EventSource streams
 * and stale entries older than 30s.
 */
export async function waitForNetworkIdle(tabId, { idleMs = 500, timeoutMs = 10000, broadcastFn = null } = {}) {
  if (!attachedTabs.has(tabId)) {
    await attachDebugger(tabId, broadcastFn).catch((err) => {
      console.warn("[AgentPilot] Auto attach debugger failed for network-idle:", err);
    });
  }
  const clampedIdle = Math.max(100, Math.min(Number(idleMs) || 500, 10000));
  const clampedTimeout = Math.max(100, Number(timeoutMs) || 10000);
  const start = Date.now();
  let idleSince = null;
  let lastPending = 0;

  while (Date.now() - start <= clampedTimeout) {
    if (!attachedTabs.has(tabId)) {
      return { success: false, state: "detached", pendingRequests: lastPending, error: "Debugger detached while waiting for network idle" };
    }
    const buffer = getBuffer(tabId);
    const currentNavId = buffer.navigationId || 1;
    const now = Date.now();
    let pending = 0;
    for (const req of buffer.network.values()) {
      if ((req.navigationId || 1) !== currentNavId) continue;
      const rType = String(req.type || "").toLowerCase();
      if (NETWORK_IDLE_IGNORED_TYPES.has(rType)) continue;
      const wallTime = Number(req.wallTime) || 0;
      if (wallTime > 0 && now - wallTime >= NETWORK_IDLE_MAX_AGE_MS) continue;
      if (req.status === "pending" || (!req.finished && req.status !== "failed" && !req.errorText)) {
        pending += 1;
      }
    }
    lastPending = pending;
    if (pending === 0) {
      if (idleSince === null) {
        idleSince = now;
      } else if (now - idleSince >= clampedIdle) {
        return {
          success: true,
          state: "network-idle",
          idleMs: clampedIdle,
          waitedMs: now - start
        };
      }
    } else {
      idleSince = null;
    }
    await new Promise((r) => setTimeout(r, NETWORK_IDLE_POLL_MS));
  }

  return {
    success: false,
    error: `Timed out waiting for network idle after ${clampedTimeout}ms (${lastPending} pending)`
  };
}

/**
 * Shared DevTools telemetry collector used by both `devtools.getData` and batch `devtools` steps.
 */
export async function collectDevtoolsData(tabId, params = {}, broadcastFn = null) {
  if (!attachedTabs.has(tabId)) {
    await attachDebugger(tabId, broadcastFn).catch((err) => {
      console.warn("[AgentPilot] Auto attach debugger failed:", err);
    });
  }

  const buffer = getBuffer(tabId);
  const currentNavId = buffer.navigationId || 1;

  if (params.msgid !== undefined && params.msgid !== null && params.msgid !== "") {
    const targetMsgId = Number(params.msgid);
    const found = buffer.console.find(
      (item) =>
        (!Number.isNaN(targetMsgId) && Number(item.msgid) === targetMsgId) ||
        String(item.id) === String(params.msgid)
    ) || null;
    return {
      tabId,
      attached: attachedTabs.has(tabId),
      navigationId: currentNavId,
      timestamp: Date.now(),
      found: Boolean(found),
      message: found,
      console: found ? [found] : []
    };
  }

  const targetNavId =
    params.navigationId !== undefined && params.navigationId !== null && params.navigationId !== ""
      ? Number(params.navigationId)
      : params.includePreserved === false || params.currentNavigationOnly === true
        ? currentNavId
        : null;
  const hasNavFilter = targetNavId !== null && !Number.isNaN(targetNavId);

  let requestedType = params.type;
  if (!requestedType) {
    if (params.console === true && params.network === false && !params.performance) {
      requestedType = "console";
    } else if (params.network === true && params.console === false && !params.performance) {
      requestedType = "network";
    } else if (params.console === true && params.network === true && params.performance === false) {
      requestedType = "errors";
    } else if (params.performance === true && params.console === false && params.network === false) {
      requestedType = "performance";
    } else {
      requestedType = "all";
    }
  }
  const wantConsole = requestedType === "all" || requestedType === "console" || requestedType === "errors";
  const wantNetwork = requestedType === "all" || requestedType === "network" || requestedType === "errors";
  const wantPerformance = requestedType === "all" || requestedType === "performance";
  const limit = Math.min(Math.max(Number(params.limit) || LIMITS.DEVTOOLS_FETCH_DEFAULT, 1), LIMITS.DEVTOOLS_FETCH_MAX);
  const filterOrigin = params.filterOrigin !== false;
  const errorsOnly = Boolean(params.errorsOnly);
  const excludeStatic = Boolean(params.excludeStatic);
  const includeHeaders = Boolean(params.includeHeaders);
  const detail = normalizeDetailLevel(params.detail);

  let consoleData = undefined;
  let networkData = undefined;
  let performanceData = undefined;

  if (wantConsole) {
    let logs = buffer.console;
    if (hasNavFilter) {
      logs = logs.filter((item) => (item.navigationId || 1) === targetNavId);
    }
    if (filterOrigin) {
      // Hide our own logs: entries whose stack only references extension frames
      logs = logs.filter(item => {
        if (item.text && item.text.includes("[Agent Pilot]")) return false;
        if (item.stackTrace && Array.isArray(item.stackTrace.callFrames) && item.stackTrace.callFrames.length > 0) {
          const hasWebFrame = item.stackTrace.callFrames.some(f => f.url && (f.url.startsWith("http://") || f.url.startsWith("https://")));
          const isAllExt = item.stackTrace.callFrames.every(f => !f.url || f.url.startsWith("chrome-extension://") || f.url === "");
          if (!hasWebFrame && isAllExt) return false;
        } else if (item.url && item.url.includes("chrome-extension://")) {
          return false;
        }
        return true;
      });
    }
    if (errorsOnly) {
      logs = logs.filter(item => {
        const level = String(item.type || "").toLowerCase();
        return level === "error" || level === "assert";
      });
    }
    consoleData = logs.slice(-limit);
    if (detail === "summary") {
      consoleData = consoleData.map(compactConsoleEntry);
    }
    if (params.clear) {
      buffer.console = [];
    }
  }

  if (wantNetwork) {
    let reqs = Array.from(buffer.network.values());
    if (hasNavFilter) {
      reqs = reqs.filter((item) => (item.navigationId || 1) === targetNavId);
    }
    if (filterOrigin) {
      reqs = reqs.filter(item => {
        const url = item.url || "";
        return !url.startsWith("chrome-extension://");
      });
    }
    if (excludeStatic) {
      reqs = reqs.filter(item => !isStaticNetworkEntry(item));
    }
    if (errorsOnly) {
      reqs = reqs.filter(item => isFailedNetworkEntry(item));
    }
    reqs = reqs.slice(-limit);
    if (!includeHeaders) {
      reqs = reqs.map(({ headers: _headers, requestHeaders: _requestHeaders, startTimeMs: _startTimeMs, ...rest }) => rest);
    }
    networkData = reqs;
    if (detail === "summary") {
      networkData = networkData.map(compactNetworkEntry);
    }
    if (params.clear) {
      buffer.network.clear();
    }
  }

  if (wantPerformance) {
    try {
      const perfDetails = await getPerformanceMetrics(tabId, params);
      const metricsMap = perfDetails.metrics || {};
      performanceData = detail === "summary" ? {
        jsHeapUsedMB: perfDetails.memory?.jsHeapUsedMB,
        jsHeapTotalMB: perfDetails.memory?.jsHeapTotalMB,
        domNodes: perfDetails.memory?.domNodes,
        jsEventListeners: perfDetails.memory?.jsEventListeners,
        documents: perfDetails.memory?.documents,
        frames: perfDetails.memory?.frames,
        timestamp: perfDetails.timestamp || Date.now()
      } : {
        metrics: metricsMap,
        jsHeapUsedMB: perfDetails.memory?.jsHeapUsedMB,
        jsHeapTotalMB: perfDetails.memory?.jsHeapTotalMB,
        domNodes: perfDetails.memory?.domNodes,
        jsEventListeners: perfDetails.memory?.jsEventListeners,
        documents: perfDetails.memory?.documents,
        frames: perfDetails.memory?.frames,
        layoutCount: perfDetails.memory?.layoutCount,
        recalcStyleCount: perfDetails.memory?.recalcStyleCount,
        webVitals: perfDetails.webVitals,
        resources: perfDetails.resources,
        domHealth: perfDetails.domHealth,
        diagnostics: perfDetails.diagnostics,
        timestamp: perfDetails.timestamp || Date.now()
      };
    } catch (perfErr) {
      performanceData = { error: perfErr.message };
    }
  }

  const consoleErrorCount = consoleData
    ? consoleData.filter((c) => c.type === "error" || c.type === "assert").length
    : undefined;
  const failedNetworkRequests = networkData
    ? networkData.filter((r) => r.status === "failed" || Boolean(r.errorText) || (typeof r.status === "number" && r.status >= 400)).length
    : undefined;

  const summary = {
    navigationId: currentNavId
  };
  if (consoleData !== undefined) {
    summary.consoleEntries = consoleData.length;
    summary.consoleErrors = consoleErrorCount;
  }
  if (networkData !== undefined) {
    summary.networkRequests = networkData.length;
    summary.failedNetworkRequests = failedNetworkRequests;
  }
  if (consoleData !== undefined || networkData !== undefined) {
    summary.ok = (consoleErrorCount || 0) === 0 && (failedNetworkRequests || 0) === 0;
  }
  if (performanceData !== undefined) {
    summary.jsHeapUsedMB = performanceData?.jsHeapUsedMB;
    summary.domNodes = performanceData?.domNodes;
    summary.jsEventListeners = performanceData?.jsEventListeners;
    summary.lcpMs = performanceData?.webVitals?.lcpMs;
    summary.cls = performanceData?.webVitals?.cls;
    summary.diagnosticsCount = Array.isArray(performanceData?.diagnostics) ? performanceData.diagnostics.length : undefined;
  }

  const responsePayload = {
    tabId,
    attached: attachedTabs.has(tabId),
    navigationId: currentNavId,
    timestamp: Date.now(),
    summary
  };

  if (consoleData !== undefined) responsePayload.console = consoleData;
  if (networkData !== undefined) responsePayload.network = networkData;
  if (performanceData !== undefined) responsePayload.performance = performanceData;

  responsePayload.detail = detail;

  return responsePayload;
}

export const devtoolsHandlers = {
  "devtools.getData": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) {
      respond(null, new Error(NO_TARGET_TAB_ERROR));
      return;
    }
    const payload = await collectDevtoolsData(tabId, params, client.broadcastFn);
    respond(payload);
  }
};
