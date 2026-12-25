/**
 * Agent Pilot - Batch action handlers: navigation (open / navigate / close)
 *
 * Pure moves from the original batch-actions.js switch (behaviour unchanged).
 * Handlers receive the shared ctx { bridgeClient, currentTabId, params, stepResult, stepNum }
 * and mutate only ctx / shared browser bookkeeping.
 */

import {
  attachedTabs,
  normalizeUrl,
  DEFAULT_LOAD_TIMEOUT_MS,
  LIMITS,
  agentControlledTabs,
  logDebug
} from "./constants.js";
import { attachDebugger } from "./cdp-manager.js";
import {
  getActiveTabId,
  getWindowActiveTabMap,
  getTargetTabId,
  assignTabToAgentGroup,
  createTabWithWindowFallback,
  safelyRemoveTab,
  waitForTabComplete,
  navigateTabAndWait,
  sendTabMessageWithRetry,
  normalizeNavigationAction,
  applyPreNavigationOptions,
  executeTabNavigationAction
} from "./tab-manager.js";
import { getPositiveNumber } from "./batch-validation.js";

export const navigationHandlers = { open: openAction, navigate: navigateAction, close: closeAction };

async function attachStepSnapshotIfRequested(ctx, tabId, act) {
  if (!tabId) return;
  const wantsSettle = Boolean(act?.settle) || (typeof act?.settle === "number" && act.settle > 0);
  const wantsDiff = Boolean(act?.snapshotDiff || act?.diffSnapshot || act?.diff);
  const wantsSnapshot = Boolean(act?.includeSnapshot || act?.snapshotDiff || act?.diffSnapshot);
  if (wantsSettle) {
    try {
      const settleMsg = { action: "wait_for_settle" };
      const quietMs = act.quietMs ?? act.settleMs ?? ((typeof act.settle === "number" && act.settle > 0) ? act.settle : undefined);
      if (quietMs !== undefined && quietMs !== null) settleMsg.quietMs = quietMs;
      if (act.settleTimeoutMs !== undefined && act.settleTimeoutMs !== null) settleMsg.timeoutMs = act.settleTimeoutMs;
      ctx.stepResult.settleResult = await sendTabMessageWithRetry(tabId, settleMsg);
    } catch (err) {
      logDebug("batch step wait_for_settle", err);
    }
  }
  if (!wantsSnapshot) return;
  try {
    const explicitMax = act.snapshotMaxElements ?? act.maxElements;
    const snapMsg = {
      action: "get_snapshot",
      format: act.snapshotFormat || "text",
      diff: wantsDiff,
      resetBaseline: Boolean(act.resetBaseline)
    };
    if (explicitMax !== undefined && explicitMax !== null && explicitMax !== "") {
      snapMsg.maxElements = explicitMax;
    } else if (!wantsDiff) {
      snapMsg.maxElements = LIMITS.SNAPSHOT_MAX_ELEMENTS_DEFAULT;
    }
    if (act.diffThreshold !== undefined && act.diffThreshold !== null) {
      snapMsg.diffThreshold = act.diffThreshold;
    }
    const agentId = act.agentId || ctx.params?.agentId;
    if (agentId) snapMsg.agentId = agentId;
    if (act.baselineScope) snapMsg.baselineScope = act.baselineScope;
    const snapRes = await sendTabMessageWithRetry(tabId, snapMsg);
    ctx.stepResult.snapshot = snapRes?.result !== undefined ? snapRes.result : snapRes;
  } catch (err) {
    logDebug("batch step includeSnapshot", err);
  }
}

async function resolveBatchTargetTab(bridgeClient, requestedTabId, agentId, options = {}) {
  if (bridgeClient && typeof bridgeClient.getTargetTabId === "function") {
    return await bridgeClient.getTargetTabId(requestedTabId, agentId, options);
  }
  return await getTargetTabId(requestedTabId, bridgeClient?.lastAgentTabId, {
    tabOwners: bridgeClient?.tabOwners,
    agentId,
    ...options
  });
}

/**
 * open / open_tab / tabs.create — create a tab (optionally background), attach
 * the debugger and wait for load completion.
 */
async function openAction(ctx, act) {
  const { bridgeClient } = ctx;
  const url = normalizeUrl(act.url || "https://google.com", act);
  const makeActive = act.active === true;
  const activeByWindow = !makeActive ? await getWindowActiveTabMap() : new Map();
  const activeTabBefore = !makeActive ? await getActiveTabId() : null;

  const tab = await createTabWithWindowFallback(url, makeActive);

  ctx.currentTabId = tab.id;
  const agentId = act.agentId || ctx.params?.agentId || null;
  const agentName = act.agentName || act.groupName || ctx.params?.agentName || ctx.params?.groupName || null;
  const agentColor = act.agentColor || act.groupColor || ctx.params?.agentColor || ctx.params?.groupColor || null;
  if (bridgeClient) {
    if (typeof bridgeClient.recordAgentTab === "function") {
      bridgeClient.recordAgentTab(tab.id, agentId, { isOwner: true });
    } else {
      bridgeClient.lastAgentTabId = tab.id;
    }
  }
  agentControlledTabs.add(tab.id);
  await assignTabToAgentGroup(tab, { agentId, agentName, agentColor }).catch((err) => logDebug("batch assignTabToAgentGroup", err));

  if (!makeActive) {
    const prevActive = (tab.windowId !== undefined && activeByWindow.get(tab.windowId)) || activeTabBefore;
    if (prevActive && prevActive !== tab.id) {
      const curActive = await getActiveTabId();
      if (curActive === tab.id) {
        await chrome.tabs.update(prevActive, { active: true }).catch((err) => logDebug("batch restore active tab", err));
      }
    }
  }

  await attachDebugger(tab.id).catch((err) => logDebug("batch attachDebugger", err));
  await applyPreNavigationOptions(tab.id, act, bridgeClient?.broadcastFn).catch((err) => logDebug("batch open applyPreNavigationOptions", err));

  // Wait for tab load completion if requested (default true)
  if (act.waitUntil !== false) {
    const loadTimeout = getPositiveNumber(act.loadTimeout, act.timeoutMs, act.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
    await waitForTabComplete(tab.id, loadTimeout);
    if (!attachedTabs.has(tab.id)) {
      await attachDebugger(tab.id).catch((err) => logDebug("batch post-load attachDebugger", err));
    }
  }

  await attachStepSnapshotIfRequested(ctx, tab.id, act);

  ctx.stepResult.success = true;
  ctx.stepResult.tabId = tab.id;
  ctx.stepResult.url = tab.url || tab.pendingUrl || url;
}

/**
 * navigate / tabs.update / back / forward / reload — navigate an explicit or current tab,
 * optionally waiting for load completion.
 */
async function navigateAction(ctx, act) {
  const { bridgeClient } = ctx;
  const agentId = act.agentId || ctx.params?.agentId || null;
  const targetTabId = act.tabId
    ? await resolveBatchTargetTab(bridgeClient, act.tabId, agentId)
    : ctx.currentTabId;
  if (!targetTabId) throw new Error("No active tab for navigate");

  const navAction = normalizeNavigationAction(act);
  await applyPreNavigationOptions(targetTabId, act, bridgeClient?.broadcastFn).catch((err) => logDebug("batch navigate applyPreNavigationOptions", err));

  if (navAction === "back" || navAction === "forward" || navAction === "reload") {
    await executeTabNavigationAction(targetTabId, navAction, act, bridgeClient?.broadcastFn);
    if (act.waitUntil !== false) {
      const loadTimeout = getPositiveNumber(act.loadTimeout, act.timeoutMs, act.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
      await waitForTabComplete(targetTabId, loadTimeout);
      if (!attachedTabs.has(targetTabId)) {
        await attachDebugger(targetTabId).catch((err) => logDebug("batch navigate action attachDebugger", err));
      }
    }
    await attachStepSnapshotIfRequested(ctx, targetTabId, act);
    ctx.stepResult.success = true;
    ctx.stepResult.tabId = targetTabId;
    ctx.stepResult.navigationAction = navAction;
    return;
  }

  const url = normalizeUrl(act.url, act);

  if (act.waitUntil !== false) {
    const loadTimeout = getPositiveNumber(act.loadTimeout, act.timeoutMs, act.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
    await navigateTabAndWait(targetTabId, url, loadTimeout);
    if (!attachedTabs.has(targetTabId)) {
      await attachDebugger(targetTabId).catch((err) => logDebug("batch navigate attachDebugger", err));
    }
  } else {
    await new Promise((resolve, reject) => {
      chrome.tabs.update(targetTabId, { url }, (t) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(t);
      });
    });
  }

  await attachStepSnapshotIfRequested(ctx, targetTabId, act);

  ctx.stepResult.success = true;
  ctx.stepResult.tabId = targetTabId;
  ctx.stepResult.url = url;
}

/**
 * close / close_tab / tabs.remove — close a tab and clear any agent bookkeeping
 * that pointed at it.
 */
async function closeAction(ctx, act) {
  const { bridgeClient } = ctx;
  const agentId = act.agentId || ctx.params?.agentId || null;
  const hasExplicitTab = act.tabId !== undefined && act.tabId !== null && act.tabId !== "";
  let targetTabId;
  if (hasExplicitTab || agentId) {
    targetTabId = await resolveBatchTargetTab(bridgeClient, act.tabId, agentId, {
      allowFallback: hasExplicitTab || !agentId
    });
  } else {
    targetTabId = ctx.currentTabId;
  }
  if (!targetTabId) throw new Error("No active tab to close");
  await safelyRemoveTab(targetTabId);
  agentControlledTabs.delete(targetTabId);
  if (ctx.currentTabId === targetTabId) {
    ctx.currentTabId = null;
  }
  if (bridgeClient) {
    if (typeof bridgeClient.clearAgentTab === "function") {
      bridgeClient.clearAgentTab(targetTabId);
    } else if (bridgeClient.lastAgentTabId === targetTabId) {
      bridgeClient.lastAgentTabId = null;
    }
  }
  ctx.stepResult.success = true;
  ctx.stepResult.closedTabId = targetTabId;
}
