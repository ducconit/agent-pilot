/**
 * Agent Pilot - Shared DOM settle & snapshot message builders
 * Centralizes `wait_for_settle` and `get_snapshot` construction across batch
 * and single-command agent handlers.
 */

import { LIMITS, logDebug } from "./constants.js";
import { sendTabMessageWithRetry } from "./tab-manager.js";

/**
 * Build a `wait_for_settle` message when settle is requested, or null otherwise.
 */
export function buildSettleMessage(opts, { fallbackTimeout } = {}) {
  if (!opts || typeof opts !== "object") return null;
  const wantsSettle = Boolean(opts.settle) || (typeof opts.settle === "number" && opts.settle > 0);
  if (!wantsSettle) return null;

  const settleMsg = { action: "wait_for_settle" };
  const quietMs =
    opts.quietMs ??
    opts.settleMs ??
    (typeof opts.settle === "number" && opts.settle > 0 ? opts.settle : undefined);
  if (quietMs !== undefined && quietMs !== null) {
    settleMsg.quietMs = quietMs;
  }
  const timeoutMs = opts.settleTimeoutMs !== undefined && opts.settleTimeoutMs !== null
    ? opts.settleTimeoutMs
    : fallbackTimeout;
  if (timeoutMs !== undefined && timeoutMs !== null) {
    settleMsg.timeoutMs = timeoutMs;
  }
  return settleMsg;
}

/**
 * Build a normalized `get_snapshot` content-script message.
 */
export function buildSnapshotMessage(
  opts,
  { formatKey = "format", defaultFormat = "text", fallbackAgentId = null } = {}
) {
  const wantsDiff = Boolean(opts?.diff || opts?.snapshotDiff || opts?.diffSnapshot);
  const snapMsg = {
    action: "get_snapshot",
    format: opts?.[formatKey] || defaultFormat,
    diff: wantsDiff,
    resetBaseline: Boolean(opts?.resetBaseline)
  };
  const explicitMax =
    formatKey === "snapshotFormat"
      ? (opts?.snapshotMaxElements ?? opts?.maxElements)
      : opts?.maxElements;
  if (explicitMax !== undefined && explicitMax !== null && explicitMax !== "") {
    snapMsg.maxElements = explicitMax;
  } else if (!wantsDiff) {
    snapMsg.maxElements = LIMITS.SNAPSHOT_MAX_ELEMENTS_DEFAULT;
  }
  if (opts?.diffThreshold !== undefined && opts?.diffThreshold !== null) {
    snapMsg.diffThreshold = opts.diffThreshold;
  }
  const agentId = opts?.agentId || fallbackAgentId;
  if (agentId) {
    snapMsg.agentId = agentId;
  }
  if (opts?.baselineScope) {
    snapMsg.baselineScope = opts.baselineScope;
  }
  return snapMsg;
}

/**
 * Optionally settle the DOM and attach a post-action snapshot/diff onto `ctx.stepResult`.
 */
export async function attachStepSnapshotIfRequested(ctx, tabId, act, logLabel = "batch step") {
  if (!tabId) return;
  const settleMsg = buildSettleMessage(act);
  if (settleMsg) {
    try {
      ctx.stepResult.settleResult = await sendTabMessageWithRetry(tabId, settleMsg);
    } catch (err) {
      logDebug(`${logLabel} wait_for_settle`, err);
    }
  }
  const wantsSnapshot = Boolean(act?.includeSnapshot || act?.snapshotDiff || act?.diffSnapshot);
  if (!wantsSnapshot) return;
  try {
    const snapMsg = buildSnapshotMessage(act, {
      formatKey: "snapshotFormat",
      fallbackAgentId: ctx.params?.agentId || null
    });
    const snapRes = await sendTabMessageWithRetry(tabId, snapMsg);
    ctx.stepResult.snapshot = snapRes?.result !== undefined ? snapRes.result : snapRes;
  } catch (err) {
    logDebug(`${logLabel} includeSnapshot`, err);
  }
}
