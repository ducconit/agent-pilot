/**
 * Agent Pilot - command/client delegation methods
 *
 * This module keeps tab-management, lock/session, batch and CDP-point helpers
 * out of the WebSocket transport. They remain methods on AgentBridgeClient so
 * existing agent handlers and background callers keep the same contract.
 */

import {
  getActiveTabId,
  getTargetTabId,
  getAgentGroupIds,
  isTabInAgentGroup,
  getAgentGroupTabs,
  assignTabToAgentGroup,
  markTabAsAgentControlled,
  ensureContentScript,
  sendTabMessageWithRetry,
  setTabLock,
  setTabSession,
  runWithTabLock
} from "./tab-manager.js";
import { captureTabScreenshot } from "./screenshot-service.js";
import { executeBatchActions } from "./batch-executor.js";
import { normalizeVia, resolvePoint } from "./batch-validation.js";

const OWNERSHIP_STORAGE_KEY = "agentPilotTabOwnershipV1";

function getSessionStorage() {
  return globalThis.chrome?.storage?.session || null;
}

export const commandMethods = {
  ensureOwnershipHydrated() {
    if (this.ownershipHydrated) return Promise.resolve();
    if (this.ownershipHydrationPromise) return this.ownershipHydrationPromise;
    const area = getSessionStorage();
    if (!area || typeof area.get !== "function") {
      this.ownershipHydrated = true;
      return Promise.resolve();
    }
    this.ownershipHydrationPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (items) => {
        if (settled) return;
        settled = true;
        try {
          const data = items?.[OWNERSHIP_STORAGE_KEY];
          if (data && typeof data === "object") {
            if (!(this.tabOwners instanceof Map)) this.tabOwners = new Map();
            if (!(this.agentLastTabIds instanceof Map)) this.agentLastTabIds = new Map();
            if (Array.isArray(data.tabOwners)) {
              for (const entry of data.tabOwners) {
                if (!Array.isArray(entry) || entry.length !== 2) continue;
                const tid = Number(entry[0]);
                const aid = typeof entry[1] === "string" ? entry[1] : "";
                if (this._deletedTabsDuringHydration?.has(tid)) continue;
                if (Number.isInteger(tid) && tid > 0 && aid && !this.tabOwners.has(tid)) {
                  this.tabOwners.set(tid, aid);
                }
              }
            }
            if (Array.isArray(data.agentLastTabIds)) {
              for (const entry of data.agentLastTabIds) {
                if (!Array.isArray(entry) || entry.length !== 2) continue;
                const aid = typeof entry[0] === "string" ? entry[0] : "";
                const tid = Number(entry[1]);
                if (this._deletedTabsDuringHydration?.has(tid)) continue;
                if (aid && Number.isInteger(tid) && tid > 0 && !this.agentLastTabIds.has(aid)) {
                  this.agentLastTabIds.set(aid, tid);
                }
              }
            }
            const lastTid = Number(data.lastAgentTabId);
            if (!this.lastAgentTabId && Number.isInteger(lastTid) && lastTid > 0 && !this._deletedTabsDuringHydration?.has(lastTid)) {
              this.lastAgentTabId = lastTid;
            }
          }
        } catch (err) {
          console.debug("[AgentPilot] ownership hydration error", err);
        }
        this._deletedTabsDuringHydration = null;
        this.ownershipHydrated = true;
        resolve();
      };
      try {
        const res = area.get(OWNERSHIP_STORAGE_KEY, (items) => finish(items));
        if (res && typeof res.then === "function") {
          res.then((items) => finish(items), () => finish(null));
        }
      } catch (_) {
        finish(null);
      }
    }).finally(() => {
      this.ownershipHydrationPromise = null;
      if (this._ownershipPersistDirty) {
        this.persistOwnershipState();
      }
    });
    return this.ownershipHydrationPromise;
  },

  persistOwnershipState() {
    this._ownershipPersistDirty = true;
    if (!this.ownershipHydrated && this.ownershipHydrationPromise) return;
    if (this._ownershipPersistRunning) return;
    const area = getSessionStorage();
    if (!area || typeof area.set !== "function") {
      this._ownershipPersistDirty = false;
      return;
    }
    this._ownershipPersistRunning = true;
    this._ownershipPersistQueue = (this._ownershipPersistQueue || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        while (this._ownershipPersistDirty) {
          this._ownershipPersistDirty = false;
          const payload = {
            [OWNERSHIP_STORAGE_KEY]: {
              tabOwners: this.tabOwners instanceof Map ? Array.from(this.tabOwners.entries()) : [],
              agentLastTabIds: this.agentLastTabIds instanceof Map ? Array.from(this.agentLastTabIds.entries()) : [],
              lastAgentTabId: this.lastAgentTabId || null
            }
          };
          try {
            await new Promise((resolve) => {
              const res = area.set(payload, () => resolve());
              if (res && typeof res.then === "function") {
                res.then(() => resolve(), () => resolve());
              }
            });
          } catch (err) {
            console.debug("[AgentPilot] ownership persist error", err);
          }
        }
      })
      .finally(() => {
        this._ownershipPersistRunning = false;
        if (this._ownershipPersistDirty) this.persistOwnershipState();
      });
  },

  async getActiveTabId() {
    return await getActiveTabId();
  },

  getAgentLastTabId(agentId = null) {
    if (agentId && typeof agentId === "string" && this.agentLastTabIds instanceof Map) {
      return this.agentLastTabIds.get(agentId) || null;
    }
    return this.lastAgentTabId || null;
  },

  recordAgentTab(tabId, agentId = null, { isOwner = false, forceOwner = false } = {}) {
    if (!tabId) return;
    if (!(this.agentLastTabIds instanceof Map)) this.agentLastTabIds = new Map();
    if (!(this.tabOwners instanceof Map)) this.tabOwners = new Map();

    if (agentId && typeof agentId === "string") {
      const existingOwner = this.tabOwners.get(tabId);
      if (existingOwner && existingOwner !== agentId && !forceOwner) {
        // Tab is already owned by another active agent; do not overwrite ownership or hijack its affinity
        return;
      }
      if (forceOwner && existingOwner && existingOwner !== agentId) {
        if (this.agentLastTabIds.get(existingOwner) === tabId) {
          this.agentLastTabIds.delete(existingOwner);
        }
      }
      this.agentLastTabIds.set(agentId, tabId);
      if (isOwner || forceOwner || !existingOwner) {
        this.tabOwners.set(tabId, agentId);
      }
      const currentGlobalOwner = this.lastAgentTabId ? this.tabOwners.get(this.lastAgentTabId) : null;
      if (!this.lastAgentTabId || !currentGlobalOwner || currentGlobalOwner === agentId) {
        this.lastAgentTabId = tabId;
      }
    } else {
      this.lastAgentTabId = tabId;
    }
    this.persistOwnershipState();
  },

  clearAgentTab(tabId) {
    if (!tabId) return;
    if (this.ownershipHydrationPromise) {
      if (!this._deletedTabsDuringHydration) this._deletedTabsDuringHydration = new Set();
      this._deletedTabsDuringHydration.add(tabId);
    }
    if (this.lastAgentTabId === tabId) {
      this.lastAgentTabId = null;
    }
    if (this.tabOwners instanceof Map) {
      this.tabOwners.delete(tabId);
    }
    if (this.agentLastTabIds instanceof Map) {
      for (const [aid, tid] of this.agentLastTabIds.entries()) {
        if (tid === tabId) {
          this.agentLastTabIds.delete(aid);
        }
      }
    }
    this.persistOwnershipState();
  },

  async getTargetTabId(requestedTabId, agentId = null, options = {}) {
    const effectiveLastTabId = this.getAgentLastTabId(agentId);
    const tabId = await getTargetTabId(requestedTabId, effectiveLastTabId, {
      ...options,
      tabOwners: this.tabOwners,
      agentId
    });
    if (tabId) {
      const explicitName = options?.agentName || options?.groupName || null;
      const explicitColor = options?.agentColor || options?.groupColor || null;
      const needsGrouping = Boolean(explicitName || explicitColor) || !this.tabOwners?.has(tabId);
      if (needsGrouping) {
        this.markTabAsAgentControlled(tabId, agentId, {
          agentName: explicitName,
          agentColor: explicitColor
        }).catch((err) => console.debug("[AgentPilot] markTabAsAgentControlled error", err));
      }
    }
    return tabId;
  },

  async isTabInAgentGroup(tab) {
    return await isTabInAgentGroup(tab);
  },

  async getAgentGroupIds() {
    return await getAgentGroupIds();
  },

  async getAgentGroupTabs() {
    return await getAgentGroupTabs();
  },

  async markTabAsAgentControlled(tabId, agentId = null, options = {}) {
    if (!tabId) return;
    this.recordAgentTab(tabId, agentId, options);
    return await markTabAsAgentControlled(tabId, { ...options, agentId });
  },

  async ensureContentScript(tabId) {
    return await ensureContentScript(tabId);
  },

  async sendTabMessageWithRetry(tabId, message, maxRetries, delayMs) {
    return await sendTabMessageWithRetry(tabId, message, maxRetries, delayMs);
  },

  async assignTabToAgentGroup(tab, options = {}) {
    return await assignTabToAgentGroup(tab, options);
  },

  async setTabLock(tabId, busy, action = "") {
    return await setTabLock(tabId, busy, action);
  },

  async setTabSession(tabId, active, sessionName = "") {
    return await setTabSession(tabId, active, sessionName);
  },

  async runWithTabLock(tabId, actionName, runner) {
    return await runWithTabLock(tabId, actionName, runner);
  },

  async captureTabScreenshot(tabId, params = {}) {
    return await captureTabScreenshot(tabId, params);
  },

  normalizeVia(params) {
    return normalizeVia(params);
  },

  async resolveCdpPoint(tabId, params = {}, label = "point") {
    return await resolvePoint(tabId, params.x, params.y, params.selector, label);
  },

  async executeBatchActions(params) {
    return await executeBatchActions(params, this);
  }
};

export function installCommandMethods(ClientClass) {
  Object.assign(ClientClass.prototype, commandMethods);
}
