/**
 * Agent Pilot - Batch action handlers: observation & utilities (wait / screenshot / snapshot / evaluate / devtools)
 *
 * Pure moves from the original batch-actions.js switch (behaviour unchanged).
 * Handlers receive the shared ctx { bridgeClient, currentTabId, params, stepResult, stepNum }
 * and mutate only ctx / shared browser bookkeeping.
 */

import {
  logDebug,
  TIMEOUTS,
  LIMITS,
  DEFAULTS
} from "./constants.js";
import {
  attachDebugger,
  sendCdpCommand,
  getPerformanceMetrics,
  startPerformanceTrace,
  stopPerformanceTrace,
  takeHeapSnapshot
} from "./cdp-manager.js";
import {
  getTargetTabId,
  sendTabMessageWithRetry
} from "./tab-manager.js";
import { captureTabScreenshot } from "./screenshot-service.js";
import { assertContentReceiverAvailable } from "./page-receiver.js";
import { getPositiveNumber } from "./batch-validation.js";
import { collectDevtoolsData, waitForNetworkIdle } from "./agent-handlers/devtools.js";
import { evaluateInTab } from "./agent-handlers/page-input.js";

export const observationHandlers = {
  wait_for_selector: waitForSelectorAction,
  wait_for: waitForAction,
  sleep: sleepAction,
  screenshot: screenshotAction,
  snapshot: snapshotAction,
  get_element: getElementAction,
  evaluate: evaluateAction,
  cdp: cdpAction,
  devtools: devtoolsAction,
  performance_metrics: performanceMetricsAction,
  performance_trace: performanceTraceAction,
  heap_snapshot: heapSnapshotAction
};

async function resolveStepTabId(ctx, act) {
  if (!act.tabId) return ctx.currentTabId;
  const agentId = act.agentId || ctx.params?.agentId || null;
  if (ctx.bridgeClient && typeof ctx.bridgeClient.getTargetTabId === "function") {
    return await ctx.bridgeClient.getTargetTabId(act.tabId, agentId);
  }
  return await getTargetTabId(act.tabId, ctx.bridgeClient?.lastAgentTabId, {
    tabOwners: ctx.bridgeClient?.tabOwners,
    agentId
  });
}

async function attachWaitFailureDiagnostic(ctx, targetTabId, act, reason) {
  try {
    const snapshot = await sendTabMessageWithRetry(targetTabId, {
      action: "get_snapshot",
      maxElements: Math.min(Number(act.diagnosticMaxElements) || 20, 50),
      format: "text"
    });
    ctx.stepResult.diagnostics = {
      reason,
      tabId: targetTabId,
      selector: act.selector,
      text: act.text,
      state: act.state || "visible",
      snapshot: snapshot?.result !== undefined ? snapshot.result : snapshot
    };
  } catch (diagnosticError) {
    ctx.stepResult.diagnostics = {
      reason,
      tabId: targetTabId,
      selector: act.selector,
      text: act.text,
      state: act.state || "visible",
      snapshotError: diagnosticError?.message || String(diagnosticError)
    };
  }
}

/** wait_for_selector — poll the content script until the selector matches. */
async function waitForSelectorAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for wait_for_selector");
  let res;
  try {
    res = await sendTabMessageWithRetry(targetTabId, {
      action: "wait_for_selector",
      selector: act.selector,
      timeoutMs: getPositiveNumber(act.timeoutMs, act.timeout) || TIMEOUTS.BATCH_WAIT_SELECTOR_MS
    });
  } catch (error) {
    await attachWaitFailureDiagnostic(ctx, targetTabId, act, error?.message || String(error));
    throw error;
  }
  if (!res || !res.success) {
    const reason = res?.error || `Selector '${act.selector}' not found within timeout`;
    await attachWaitFailureDiagnostic(ctx, targetTabId, act, reason);
    throw new Error(reason);
  }
  ctx.stepResult.success = true;
  ctx.stepResult.found = true;
  ctx.stepResult.details = res.details;
}

/** wait_for — wait for a selector/text/state via the content script. */
async function waitForAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for wait_for");
  if (act.networkIdle && !act.selector && !act.text) {
    const res = await waitForNetworkIdle(targetTabId, {
      idleMs: getPositiveNumber(act.idleMs) || 500,
      timeoutMs: getPositiveNumber(act.timeoutMs, act.timeout) || DEFAULTS.WAIT_FOR_TIMEOUT_MS,
      broadcastFn: ctx.bridgeClient?.broadcastFn
    });
    if (!res || !res.success) {
      const reason = res?.error || "Wait for network idle timed out";
      await attachWaitFailureDiagnostic(ctx, targetTabId, act, reason);
      throw new Error(reason);
    }
    ctx.stepResult.success = true;
    ctx.stepResult.waited = res;
    return;
  }
  const wantsSettle = Boolean(act.settle) || (typeof act.settle === "number" && act.settle > 0);
  const quietMs = act.quietMs ?? act.settleMs ?? ((typeof act.settle === "number" && act.settle > 0) ? act.settle : undefined);
  const settleTimeoutMs = act.settleTimeoutMs;
  if (wantsSettle && !act.selector && !act.text) {
    const settleMsg = {
      action: "wait_for_settle",
      timeoutMs: settleTimeoutMs !== undefined && settleTimeoutMs !== null ? settleTimeoutMs : (act.timeoutMs || act.timeout)
    };
    if (quietMs !== undefined && quietMs !== null) settleMsg.quietMs = quietMs;
    const res = await sendTabMessageWithRetry(targetTabId, settleMsg);
    ctx.stepResult.success = true;
    ctx.stepResult.waited = res;
    return;
  }
  let res;
  try {
    res = await sendTabMessageWithRetry(targetTabId, {
      action: "wait_for",
      selector: act.selector,
      text: act.text,
      state: act.state || "visible",
      timeoutMs: getPositiveNumber(act.timeoutMs, act.timeout) || DEFAULTS.WAIT_FOR_TIMEOUT_MS,
      ...(wantsSettle ? { settle: act.settle } : {}),
      ...(quietMs !== undefined && quietMs !== null ? { quietMs } : {}),
      ...(settleTimeoutMs !== undefined && settleTimeoutMs !== null ? { settleTimeoutMs } : {})
    });
  } catch (error) {
    await attachWaitFailureDiagnostic(ctx, targetTabId, act, error?.message || String(error));
    throw error;
  }
  if (!res || !res.success) {
    const reason = res?.error || "Wait timed out";
    await attachWaitFailureDiagnostic(ctx, targetTabId, act, reason);
    throw new Error(reason);
  }
  ctx.stepResult.success = true;
  ctx.stepResult.waited = res;
}

/**
 * sleep / wait — either a plain sleep, or (when a selector/text is supplied) a
 * content-script `wait_for`, matching the historical overload.
 */
async function sleepAction(ctx, act) {
  if (act.selector || act.text || act.networkIdle || act.settle) {
    return await waitForAction(ctx, act);
  }
  const ms = getPositiveNumber(act.ms, act.duration) || TIMEOUTS.BATCH_SLEEP_MS;
  await new Promise(r => setTimeout(r, ms));
  ctx.stepResult.success = true;
  ctx.stepResult.ms = ms;
}

/**
 * screenshot / page.screenshot — capture the tab, honouring the batch-level
 * `omitDataUrls` RAM guard (only a byte length is returned in that case).
 */
async function screenshotAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for screenshot");
  await assertContentReceiverAvailable(targetTabId, "batch.screenshot");
  const shotRes = await captureTabScreenshot(targetTabId, act);
  ctx.stepResult.success = true;
  if (shotRes.annotated) {
    ctx.stepResult.annotated = true;
  }
  const requestedPath = act.path || act.savePath || act.outputPath || "";
  if (requestedPath) {
    ctx.stepResult.requestedPath = requestedPath;
  }
  if (act.base64 !== undefined) {
    ctx.stepResult.includeBase64 = Boolean(act.base64);
  }
  if (ctx.params.omitDataUrls || act.omitDataUrl) {
    ctx.stepResult.dataUrlOmitted = true;
    ctx.stepResult.byteLength = shotRes.dataUrl ? shotRes.dataUrl.length : 0;
  } else {
    ctx.stepResult.dataUrl = shotRes.dataUrl;
  }
  ctx.stepResult.label = act.label || act.name || `step_${ctx.stepNum}`;
}

/** snapshot / page.snapshot — fetch a text/DOM snapshot from the content script. */
async function snapshotAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for snapshot");
  await assertContentReceiverAvailable(targetTabId, "batch.snapshot");
  const wantsSettle = Boolean(act.settle) || (typeof act.settle === "number" && act.settle > 0);
  if (wantsSettle) {
    const settleMsg = { action: "wait_for_settle" };
    const quietMs = act.quietMs ?? act.settleMs ?? ((typeof act.settle === "number" && act.settle > 0) ? act.settle : undefined);
    if (quietMs !== undefined && quietMs !== null) settleMsg.quietMs = quietMs;
    if (act.settleTimeoutMs !== undefined && act.settleTimeoutMs !== null) settleMsg.timeoutMs = act.settleTimeoutMs;
    ctx.stepResult.settleResult = await sendTabMessageWithRetry(targetTabId, settleMsg);
  }
  const wantsDiff = Boolean(act.diff || act.snapshotDiff || act.diffSnapshot);
  const snapMsg = {
    action: "get_snapshot",
    format: act.format || "text",
    diff: wantsDiff,
    resetBaseline: Boolean(act.resetBaseline)
  };
  if (act.maxElements !== undefined && act.maxElements !== null && act.maxElements !== "") {
    snapMsg.maxElements = act.maxElements;
  } else if (!wantsDiff) {
    snapMsg.maxElements = LIMITS.SNAPSHOT_MAX_ELEMENTS_DEFAULT;
  }
  if (act.diffThreshold !== undefined && act.diffThreshold !== null) {
    snapMsg.diffThreshold = act.diffThreshold;
  }
  const agentId = act.agentId || ctx.params?.agentId;
  if (agentId) snapMsg.agentId = agentId;
  if (act.baselineScope) snapMsg.baselineScope = act.baselineScope;
  const res = await sendTabMessageWithRetry(targetTabId, snapMsg);
  ctx.stepResult.success = true;
  ctx.stepResult.snapshot = res?.result !== undefined ? res.result : res;
}

/** get_element / page.getelement — retrieve element details by selector/point. */
async function getElementAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for get_element");
  const res = await sendTabMessageWithRetry(targetTabId, {
    action: "get_element_info",
    selector: act.selector,
    x: act.x,
    y: act.y,
    includeStyles: Boolean(act.includeStyles)
  });
  if (!res || !res.success) throw new Error(res?.error || `Element not found: ${act.selector}`);
  ctx.stepResult.success = true;
  ctx.stepResult.element = res.details || res;
}

/** evaluate / eval — run an expression in the page via shared evaluateInTab helper. */
async function evaluateAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for evaluate");
  const script = act.expression || act.script || act.code || "";
  const evalArgs = Array.isArray(act.args) ? act.args : null;
  const val = await evaluateInTab(targetTabId, script, ctx.bridgeClient?.broadcastFn, evalArgs);
  ctx.stepResult.success = true;
  ctx.stepResult.value = val;
  if (typeof act.filePath === "string" && act.filePath.trim()) {
    ctx.stepResult.requestedEvalFilePath = act.filePath.trim();
  }
}

/** cdp — escape hatch to send an arbitrary CDP method on the target tab. */
async function cdpAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for cdp");
  await attachDebugger(targetTabId).catch((err) => logDebug("batch attachDebugger cdp", err));
  const cdpRes = await sendCdpCommand(targetTabId, act.cdpMethod || act.method, act.cdpParams || act.params || {});
  ctx.stepResult.success = true;
  ctx.stepResult.result = cdpRes;
}

/**
 * devtools / get_devtools_data — read the buffered console/network/performance
 * data for a tab (optionally clearing the buffers) via shared collectDevtoolsData.
 */
async function devtoolsAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for devtools");
  const devType = act.devtoolsType || (["all", "console", "network", "performance"].includes(act.source) ? act.source : "all");
  const payload = await collectDevtoolsData(
    targetTabId,
    {
      type: devType,
      limit: act.limit,
      detail: act.detail,
      clear: act.clear,
      filterOrigin: act.filterOrigin,
      errorsOnly: act.errorsOnly,
      excludeStatic: act.excludeStatic,
      msgid: act.msgid,
      includePreserved: act.includePreserved,
      navigationId: act.navigationId
    },
    ctx.bridgeClient?.broadcastFn
  );
  Object.assign(ctx.stepResult, payload, { success: true });
}

/** performance_metrics / metrics — collect runtime CDP counters, Core Web Vitals, DOM health & diagnostics. */
async function performanceMetricsAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for performance_metrics");
  await attachDebugger(targetTabId, ctx.bridgeClient?.broadcastFn).catch(() => {});
  const payload = await getPerformanceMetrics(targetTabId, act);
  Object.assign(ctx.stepResult, payload, { success: true });
}

/** performance_trace / trace — start or stop a timeline trace and compute bottleneck insights. */
async function performanceTraceAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for performance_trace");
  await attachDebugger(targetTabId, ctx.bridgeClient?.broadcastFn);
  const traceAct = String(act.traceAction || act.subAction || act.mode || (act.action && act.action !== act.type ? act.action : "start")).toLowerCase().trim();
  const payload =
    traceAct === "stop" || traceAct === "end"
      ? await stopPerformanceTrace(targetTabId)
      : await startPerformanceTrace(targetTabId, act.categories);
  Object.assign(ctx.stepResult, payload, { success: true });
}

/** heap_snapshot / heap / memory — take a V8 heap snapshot, record a baseline, or run a memory leak diff. */
async function heapSnapshotAction(ctx, act) {
  const targetTabId = await resolveStepTabId(ctx, act);
  if (!targetTabId) throw new Error("No active tab for heap_snapshot");
  await attachDebugger(targetTabId, ctx.bridgeClient?.broadcastFn);
  const heapAct = act.heapAction || act.subAction || act.mode || (act.action && act.action !== act.type ? act.action : null) || (act.recordBaseline ? "baseline" : act.compareWithBaseline ? "diff" : "snapshot");
  const payload = await takeHeapSnapshot(targetTabId, {
    ...act,
    action: heapAct
  });
  Object.assign(ctx.stepResult, payload, { success: true });
}
