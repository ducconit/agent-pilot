/**
 * Agent Pilot - Agent bridge handlers: tab management
 * Each handler receives (client, params, respond) from AgentBridgeClient.handleAgentMessage.
 * Handler bodies were moved verbatim from bridge-client.js; keep behaviour identical.
 */

import {
  attachedTabs,
  agentControlledTabs,
  normalizeUrl,
  EXTENSION_VERSION,
  NO_TARGET_TAB_ERROR,
  DEFAULT_LOAD_TIMEOUT_MS,
  logDebug
} from "../constants.js";
import { attachDebugger } from "../cdp-manager.js";
import {
  createTabWithWindowFallback,
  getWindowActiveTabMap,
  findReusableAgentTab,
  pendingReuseTabIds,
  safelyRemoveTab,
  waitForTabComplete,
  normalizeNavigationAction,
  applyPreNavigationOptions,
  executeTabNavigationAction
} from "../tab-manager.js";
import { getPositiveNumber } from "../batch-validation.js";
import { runInlineWait, mergeWaitMeta } from "./page-input.js";

export const tabsHandlers = {
  ping: async (_client, _params, respond) => {
    respond({ pong: true, timestamp: Date.now(), version: EXTENSION_VERSION });
  },

  "tabs.query": async (client, params, respond) => {
    const queryParams = { ...params };
    delete queryParams.instanceId;
    delete queryParams.agentId;
    delete queryParams.agentLastTabId;
    return new Promise((resolve) => {
      chrome.tabs.query(queryParams, async (tabs) => {
        if (chrome.runtime.lastError) {
          respond(null, chrome.runtime.lastError);
          return resolve();
        }
        try {
          const agentGroupIds = await client.getAgentGroupIds();
          const filtered = (tabs || []).filter((t) => {
            if (!t || !t.id) return false;
            if (agentGroupIds.size > 0 && agentGroupIds.has(t.groupId)) return true;
            return agentControlledTabs.has(t.id);
          });
          respond(filtered);
        } catch (err) {
          respond(null, err);
        }
        resolve();
      });
    });
  },

  "tabs.listAll": async (client, _params, respond) => {
    try {
      const tabs = await client.getAgentGroupTabs();
      const groupMeta = new Map();
      if (chrome.tabGroups?.query) {
        try {
          const groups = await chrome.tabGroups.query({});
          for (const g of groups || []) {
            if (g && g.id !== undefined) {
              groupMeta.set(g.id, { title: g.title || null, color: g.color || null });
            }
          }
        } catch (err) {
          logDebug("tabs.listAll tabGroups.query error", err);
        }
      }
      const list = (tabs || []).map((t) => {
        const meta = t.groupId ? groupMeta.get(t.groupId) : null;
        return {
          tabId: t.id,
          title: t.title,
          url: t.url,
          active: t.active,
          windowId: t.windowId,
          isAgentTab: true,
          ownerAgentId: client.tabOwners instanceof Map ? (client.tabOwners.get(t.id) || null) : null,
          groupId: t.groupId,
          groupTitle: meta?.title || null,
          groupColor: meta?.color || null
        };
      });
      respond(list);
    } catch (err) {
      respond(null, err);
    }
  },

  "tabs.getActive": async (client, params, respond) => {
    try {
      const tabId = await client.getTargetTabId(null, params?.agentId);
      if (!tabId) {
        return respond(null);
      }
      const tab = await chrome.tabs.get(tabId);
      respond(tab || null);
    } catch (err) {
      respond(null, err);
    }
  },

  "tabs.create": async (client, params, respond) => {
    const url = normalizeUrl(params.url || "https://google.com", params);
    const makeActive = params.active === true;
    const explicitNewTab = params.newTab === true || params.reuse === false;
    const hasExplicitTab = params.tabId !== undefined && params.tabId !== null && params.tabId !== "";
    const hasExplicitName = Boolean(String(params.agentName || params.groupName || "").trim());
    const shouldReuse = !explicitNewTab && (hasExplicitTab || params.reuse === true || Boolean(params.agentId) || hasExplicitName);

    if (shouldReuse) {
      let reuseTab = null;
      const agentLastTabId = typeof client.getAgentLastTabId === "function"
        ? client.getAgentLastTabId(params.agentId)
        : client.lastAgentTabId;
      try {
        reuseTab = await findReusableAgentTab({
          tabOwners: client.tabOwners,
          agentId: params.agentId,
          agentName: params.agentName || params.groupName,
          agentColor: params.agentColor || params.groupColor,
          lastAgentTabId: agentLastTabId,
          requestedTabId: hasExplicitTab ? params.tabId : null,
          allowAnonymousReuse: params.reuse === true,
          reserveForReuse: true
        });
      } catch (err) {
        return respond(null, err);
      }

      if (reuseTab && reuseTab.id) {
        let shouldFallbackCreate = false;
        try {
          await attachDebugger(reuseTab.id, client.broadcastFn).catch((err) => logDebug("attachDebugger error", err));
          const preNavMeta = await applyPreNavigationOptions(reuseTab.id, params, client.broadcastFn);
          const updateProps = makeActive ? { url, active: true } : { url };
          let tab;
          try {
            tab = await new Promise((resolve, reject) => {
              chrome.tabs.update(reuseTab.id, updateProps, (updated) => {
                if (chrome.runtime?.lastError) return reject(new Error(chrome.runtime.lastError.message));
                resolve(updated || reuseTab);
              });
            });
          } catch (updateErr) {
            const msg = String(updateErr?.message || updateErr || "");
            if (/no tab with id|tab not found|invalid tab/i.test(msg)) {
              agentControlledTabs.delete(reuseTab.id);
              if (typeof client.clearAgentTab === "function") {
                client.clearAgentTab(reuseTab.id);
              } else if (client.lastAgentTabId === reuseTab.id) {
                client.lastAgentTabId = null;
              }
              shouldFallbackCreate = true;
            } else {
              throw updateErr;
            }
          }

          if (!shouldFallbackCreate) {
            agentControlledTabs.add(reuseTab.id);
            if (typeof client.recordAgentTab === "function") {
              client.recordAgentTab(reuseTab.id, params.agentId, { isOwner: true, forceOwner: true });
            } else {
              client.lastAgentTabId = reuseTab.id;
            }
            await client.assignTabToAgentGroup(tab, {
              agentId: params.agentId,
              agentName: params.agentName || params.groupName,
              agentColor: params.agentColor || params.groupColor
            }).catch((err) => logDebug("assignTabToAgentGroup error", err));

            let loadWaitResult = null;
            let loadTimeout = DEFAULT_LOAD_TIMEOUT_MS;
            if (params.waitUntil !== false) {
              loadTimeout = getPositiveNumber(params.loadTimeout, params.timeoutMs, params.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
              loadWaitResult = await waitForTabComplete(reuseTab.id, loadTimeout);
              if (!attachedTabs.has(reuseTab.id)) {
                await attachDebugger(reuseTab.id, client.broadcastFn).catch((err) => logDebug("post-load attachDebugger error", err));
              }
            }

            const waitMeta = await runInlineWait(client, reuseTab.id, params);

            if (typeof chrome.tabs?.get === "function") {
              try {
                const refreshed = await chrome.tabs.get(reuseTab.id);
                if (refreshed && refreshed.id) tab = refreshed;
              } catch (_) {}
            }
            tab = { ...tab, reused: true };
            if (preNavMeta?.initScriptIdentifier) {
              tab.initScriptIdentifier = preNavMeta.initScriptIdentifier;
            }
            if (loadWaitResult?.timedOut && tab.status !== "complete") {
              tab.loadTimedOut = true;
              tab.loadTimeoutMs = loadTimeout;
            }
            return respond(mergeWaitMeta(tab, waitMeta));
          }
        } catch (err) {
          return respond(null, err);
        } finally {
          pendingReuseTabIds.delete(reuseTab.id);
        }
      }
    }

    // Remember the previously active tab per window so a background-created tab never steals focus
    const activeByWindow = !makeActive ? await getWindowActiveTabMap() : new Map();
    const activeTabBefore = !makeActive ? await client.getActiveTabId() : null;

    const preAttachNav =
      typeof chrome !== "undefined" &&
      typeof chrome.debugger?.attach === "function" &&
      typeof chrome.tabs?.update === "function" &&
      /^https?:\/\//i.test(url);

    let tab;
    try {
      tab = await createTabWithWindowFallback(preAttachNav ? "about:blank" : url, makeActive);
    } catch (err) {
      return respond(null, err);
    }

    try {
      let waitMeta = null;
      if (tab && tab.id) {
        agentControlledTabs.add(tab.id);
        if (typeof client.recordAgentTab === "function") {
          client.recordAgentTab(tab.id, params.agentId, { isOwner: true });
        } else {
          client.lastAgentTabId = tab.id;
        }
        if (!makeActive) {
          const prevActive = (tab.windowId !== undefined && activeByWindow.get(tab.windowId)) || activeTabBefore;
          if (prevActive && prevActive !== tab.id) {
            const currentActive = await client.getActiveTabId(tab.windowId);
            if (currentActive === tab.id) {
              await chrome.tabs.update(prevActive, { active: true }).catch((err) => logDebug("restore active tab error", err));
            }
          }
        }

        await attachDebugger(tab.id, client.broadcastFn).catch((err) => logDebug("attachDebugger error", err));
        const preNavMeta = await applyPreNavigationOptions(tab.id, params, client.broadcastFn);

        if (preAttachNav) {
          await new Promise((resolve, reject) => {
            chrome.tabs.update(tab.id, { url }, (updated) => {
              if (chrome.runtime?.lastError) return reject(new Error(chrome.runtime.lastError.message));
              if (updated && updated.id) tab = updated;
              resolve(updated);
            });
          });
        }

        await client.assignTabToAgentGroup(tab, {
          agentId: params.agentId,
          agentName: params.agentName || params.groupName,
          agentColor: params.agentColor || params.groupColor
        }).catch((err) => logDebug("assignTabToAgentGroup error", err));

        let loadWaitResult = null;
        let loadTimeout = DEFAULT_LOAD_TIMEOUT_MS;
        if (params.waitUntil !== false) {
          loadTimeout = getPositiveNumber(params.loadTimeout, params.timeoutMs, params.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
          loadWaitResult = await waitForTabComplete(tab.id, loadTimeout);
          if (!attachedTabs.has(tab.id)) {
            await attachDebugger(tab.id, client.broadcastFn).catch((err) => logDebug("post-load attachDebugger error", err));
          }
        }

        waitMeta = await runInlineWait(client, tab.id, params);

        if (typeof chrome.tabs?.get === "function") {
          try {
            const refreshed = await chrome.tabs.get(tab.id);
            if (refreshed && refreshed.id) tab = refreshed;
          } catch (_) {}
        }
        if (preNavMeta?.initScriptIdentifier) {
          tab = { ...tab, initScriptIdentifier: preNavMeta.initScriptIdentifier };
        }
        if (loadWaitResult?.timedOut && tab && typeof tab === "object" && tab.status !== "complete") {
          tab = { ...tab, loadTimedOut: true, loadTimeoutMs: loadTimeout };
        }
      }
      respond(mergeWaitMeta(tab, waitMeta));
    } catch (err) {
      respond(null, err);
    }
  },

  "tabs.update": async (client, params, respond) => {
    let tabId;
    try {
      tabId = await client.getTargetTabId(params.tabId, params.agentId, {
        agentName: params.agentName || params.groupName,
        agentColor: params.agentColor || params.groupColor
      });
    } catch (err) {
      return respond(null, err);
    }
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));

    const navAction = normalizeNavigationAction(params);
    let preNavMeta = null;
    try {
      preNavMeta = await applyPreNavigationOptions(tabId, params, client.broadcastFn);
    } catch (err) {
      logDebug("applyPreNavigationOptions note", err);
    }

    if (navAction === "back" || navAction === "forward" || navAction === "reload") {
      try {
        if (params.active !== undefined && typeof chrome.tabs?.update === "function") {
          await new Promise((resolve) => {
            chrome.tabs.update(tabId, { active: Boolean(params.active) }, () => resolve());
          });
        }
        await executeTabNavigationAction(tabId, navAction, params, client.broadcastFn);
        agentControlledTabs.add(tabId);
        if (typeof client.recordAgentTab === "function") {
          client.recordAgentTab(tabId, params.agentId);
        } else {
          client.lastAgentTabId = tabId;
        }
        await client.assignTabToAgentGroup(tabId, {
          agentId: params.agentId,
          agentName: params.agentName || params.groupName,
          agentColor: params.agentColor || params.groupColor
        }).catch((err) => logDebug("assignTabToAgentGroup error", err));
        await attachDebugger(tabId, client.broadcastFn).catch((err) => logDebug("attachDebugger error", err));

        if (params.waitUntil !== false) {
          const loadTimeout = getPositiveNumber(params.loadTimeout, params.timeoutMs, params.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
          await waitForTabComplete(tabId, loadTimeout);
          if (!attachedTabs.has(tabId)) {
            await attachDebugger(tabId, client.broadcastFn).catch((err) => logDebug("post-load attachDebugger error", err));
          }
        }

        const waitMeta = await runInlineWait(client, tabId, params);
        let tab = { id: tabId, action: navAction, navigationAction: navAction };
        if (typeof chrome.tabs?.get === "function") {
          try {
            const refreshed = await chrome.tabs.get(tabId);
            if (refreshed && refreshed.id) tab = { ...refreshed, action: navAction, navigationAction: navAction };
          } catch (_) {}
        }
        if (preNavMeta?.initScriptIdentifier) {
          tab = { ...tab, initScriptIdentifier: preNavMeta.initScriptIdentifier };
        }
        respond(mergeWaitMeta(tab, waitMeta));
      } catch (err) {
        respond(null, err);
      }
      return;
    }

    const updateProps = {};
    if (params.url) updateProps.url = normalizeUrl(params.url, params);
    if (params.active !== undefined) updateProps.active = Boolean(params.active);

    chrome.tabs.update(tabId, updateProps, async (updatedTab) => {
      if (chrome.runtime.lastError) {
        respond(null, chrome.runtime.lastError);
      } else {
        try {
          let tab = updatedTab;
          let waitMeta = null;
          if (tab && tab.id) {
            agentControlledTabs.add(tab.id);
            if (typeof client.recordAgentTab === "function") {
              client.recordAgentTab(tab.id, params.agentId);
            } else {
              client.lastAgentTabId = tab.id;
            }
            await client.assignTabToAgentGroup(tab, {
          agentId: params.agentId,
          agentName: params.agentName || params.groupName,
          agentColor: params.agentColor || params.groupColor
        }).catch((err) => logDebug("assignTabToAgentGroup error", err));
            await attachDebugger(tab.id, client.broadcastFn).catch((err) => logDebug("attachDebugger error", err));

            let loadWaitResult = null;
            let loadTimeout = DEFAULT_LOAD_TIMEOUT_MS;
            if (params.url && params.waitUntil !== false) {
              loadTimeout = getPositiveNumber(params.loadTimeout, params.timeoutMs, params.timeout) || DEFAULT_LOAD_TIMEOUT_MS;
              loadWaitResult = await waitForTabComplete(tab.id, loadTimeout);
              if (!attachedTabs.has(tab.id)) {
                await attachDebugger(tab.id, client.broadcastFn).catch((err) => logDebug("post-load attachDebugger error", err));
              }
            }

            waitMeta = await runInlineWait(client, tab.id, params);

            if (typeof chrome.tabs?.get === "function") {
              try {
                const refreshed = await chrome.tabs.get(tab.id);
                if (refreshed && refreshed.id) tab = refreshed;
              } catch (_) {}
            }
            if (preNavMeta?.initScriptIdentifier) {
              tab = { ...tab, initScriptIdentifier: preNavMeta.initScriptIdentifier };
            }
            if (loadWaitResult?.timedOut && tab && typeof tab === "object" && tab.status !== "complete") {
              tab = { ...tab, loadTimedOut: true, loadTimeoutMs: loadTimeout };
            }
          }
          respond(mergeWaitMeta(tab, waitMeta));
        } catch (err) {
          respond(null, err);
        }
      }
    });
  },

  "tabs.remove": async (client, params, respond) => {
    const hasExplicitTab = params.tabId !== undefined && params.tabId !== null && params.tabId !== "";
    let tabId;
    try {
      tabId = await client.getTargetTabId(params.tabId, params.agentId, {
        // If an agentId is provided without an explicit tabId, only allow closing its own last tab
        allowFallback: hasExplicitTab || !params.agentId
      });
    } catch (err) {
      return respond(null, err);
    }
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    try {
      await safelyRemoveTab(tabId);
      agentControlledTabs.delete(tabId);
      if (typeof client.clearAgentTab === "function") {
        client.clearAgentTab(tabId);
      } else if (client.lastAgentTabId === tabId) {
        client.lastAgentTabId = null;
      }
      respond({ success: true, closedTabId: tabId });
    } catch (err) {
      respond(null, err);
    }
  }
};
