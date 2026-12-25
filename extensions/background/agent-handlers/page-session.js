/**
 * Agent Pilot - Agent bridge handlers: agent session/lock, dialogs
 * Moved verbatim from bridge-client.js; behaviour must stay identical.
 */

import { attachedTabs, agentControlledTabs, getTabLockState, NO_TARGET_TAB_ERROR, logDebug } from "../constants.js";
import { handleJavaScriptDialog, getActiveDialog, attachDebugger } from "../cdp-manager.js";
import { safelyRemoveTab } from "../tab-manager.js";

export const pageSessionHandlers = {
  "page.handleDialog": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    client.runWithTabLock(tabId, "page.handleDialog", async () => {
      if (!attachedTabs.has(tabId)) {
        await attachDebugger(tabId, client.broadcastFn);
      }
      return await handleJavaScriptDialog(tabId, params.accept !== false, params.promptText || "");
    })
      .then(res => respond(res))
      .catch(err => respond(null, err));
  },

  "dialog.getActive": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    respond({ dialog: getActiveDialog(tabId) });
  },

  "page.setBusy": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    // session !== undefined switches to "agent session" semantics (persistent lock)
    if (params.session !== undefined) {
      const res = await client.setTabSession(tabId, params.session !== false, params.action || params.name || "");
      respond(res || { success: true, tabId, sessionActive: params.session !== false });
      return;
    }
    const res = await client.setTabLock(tabId, params.busy !== false, params.action || "");
    respond(res || { success: true });
  },

  "session.start": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    const sessionName = params.name || params.action || "Session đang hoạt động";
    const res = await client.setTabSession(tabId, true, sessionName);
    respond(res || { success: true, tabId, sessionActive: true, sessionName });
  },

  "session.end": async (client, params, respond) => {
    const hasExplicitTab = params.tabId !== undefined && params.tabId !== null && params.tabId !== "";
    const tabId = await client.getTargetTabId(params.tabId, params.agentId, {
      allowFallback: params.closeTab === true ? (hasExplicitTab || !params.agentId) : true
    });
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    const res = await client.setTabSession(tabId, false).catch((err) => {
      logDebug("session.end setTabSession error", err);
      return null;
    });
    if (params.closeTab === true) {
      try {
        await safelyRemoveTab(tabId);
        agentControlledTabs.delete(tabId);
        if (typeof client.clearAgentTab === "function") {
          client.clearAgentTab(tabId);
        } else if (client.lastAgentTabId === tabId) {
          client.lastAgentTabId = null;
        }
      } catch (closeErr) {
        return respond(null, closeErr);
      }
      return respond({ success: true, tabId, sessionActive: false, tabClosed: true });
    }
    respond(res || { success: true, tabId, sessionActive: false });
  },

  "session.status": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    const pingRes = await client.sendTabMessageWithRetry(tabId, { action: "ping" }).catch((err) => {
      logDebug("session.status ping error", err);
      return null;
    });
    respond({
      success: true,
      tabId,
      sessionActive: Boolean(pingRes?.isSessionActive),
      isAgentBusy: Boolean(pingRes?.isAgentBusy),
      isAgentTab: Boolean(pingRes?.isAgentTab)
    });
  },

  "page.setCaptureOverlay": async (client, params, respond) => {
    const tabId = await client.getTargetTabId(params.tabId, params.agentId);
    if (!tabId) return respond(null, new Error(NO_TARGET_TAB_ERROR));
    const scope = String(params.scope || "capture");
    const active = Boolean(params.active);
    const overlay = {
      hideBorder: params.hideBorder !== false,
      hideCursor: Boolean(params.hideCursor),
      hideCursorCoords: Boolean(params.hideCursorCoords),
      forceShowCursor: Boolean(params.forceShowCursor)
    };
    if (scope === "screencast") {
      getTabLockState(tabId).recordingOverlay = active ? overlay : null;
    }
    await client.sendTabMessageWithRetry(tabId, {
      action: "set_capture_overlay",
      scope,
      active,
      ...overlay
    }).catch(() => null);
    respond({ success: true, tabId, scope, active });
  }
};
