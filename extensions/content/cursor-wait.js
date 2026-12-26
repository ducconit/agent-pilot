/**
 * Agent Pilot - Content Script Virtual Wait Helper
 *
 * Split out of cursor-simulator.js. Provides MutationObserver-accelerated waits
 * for selector/text conditions and event-driven DOM settle (quiet window).
 * Only uses the public `window.__AP_INTERNAL__.cursor` API
 * (resolveElement / isElementVisible) so no cursor internals leak across the boundary.
 */
(function () {
  window.__AP_INTERNAL__ = window.__AP_INTERNAL__ || {};

  window.__AP_INTERNAL__.__guards = window.__AP_INTERNAL__.__guards || {};
  if (window.__AP_INTERNAL__.__guards.cursorWait) return;
  window.__AP_INTERNAL__.__guards.cursorWait = true;

  // Shared config with local fallbacks (see content/config.js).
  const T = (window.__AP_CONFIG__ && window.__AP_CONFIG__.timeouts) || {};
  const WAIT_FOR_DEFAULT_MS = T.waitForDefaultMs || 10000;
  const WAIT_FOR_POLL_INTERVAL_MS = T.waitForPollIntervalMs || 100;
  const WAIT_FOR_MAX_MS = T.bridgeMaxDelayMs || 2147483647;
  const SETTLE_DEFAULT_QUIET_MS = 150;
  const SETTLE_MIN_QUIET_MS = 20;
  const SETTLE_MAX_QUIET_MS = 5000;
  const SETTLE_DEFAULT_TIMEOUT_MS = 2500;
  const SETTLE_MIN_TIMEOUT_MS = 100;
  const SETTLE_MAX_TIMEOUT_MS = 60000;

  const cursor = window.__AP_INTERNAL__.cursor || {};

  function resolveSleepMs(options) {
    for (const candidate of [options.waitMs, options.sleepMs, options.sleep, options.ms, options.duration]) {
      if (candidate !== undefined && candidate !== null && candidate !== "") {
        const n = Number(candidate);
        if (Number.isFinite(n) && n > 0) {
          return Math.min(n, WAIT_FOR_MAX_MS);
        }
      }
    }
    return 0;
  }

  function resolveBoundedMs(candidates, def, minVal, maxVal) {
    for (const candidate of candidates) {
      if (candidate !== undefined && candidate !== null && candidate !== "") {
        const n = Number(candidate);
        if (Number.isFinite(n) && n > 0) {
          return Math.min(Math.max(Math.round(n), minVal), maxVal);
        }
      }
    }
    return def;
  }

  function isInternalAgentPilotNode(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    if (el.id && typeof el.id === "string" && el.id.startsWith("agent-pilot")) return true;
    if (typeof el.classList?.contains === "function") {
      if (el.classList.contains("agent-pilot-virtual-cursor") || el.classList.contains("agent-pilot-toast")) {
        return true;
      }
    }
    if (typeof el.closest === "function") {
      try {
        if (el.closest("[id^='agent-pilot'], .agent-pilot-virtual-cursor, .agent-pilot-toast")) {
          return true;
        }
      } catch (_) {}
    }
    return false;
  }

  function isInternalMutationRecord(record) {
    if (!record) return true;
    if (isInternalAgentPilotNode(record.target)) return true;
    if (record.type === "childList") {
      const added = record.addedNodes ? Array.from(record.addedNodes) : [];
      const removed = record.removedNodes ? Array.from(record.removedNodes) : [];
      const all = added.concat(removed);
      if (all.length > 0 && all.every(isInternalAgentPilotNode)) {
        return true;
      }
    }
    return false;
  }

  function getObserveRoot() {
    if (typeof document === "undefined") return null;
    return document.documentElement || document.body || null;
  }

  /**
   * Wait until non-internal DOM mutations stay quiet for `quietMs`, capped at `timeoutMs`.
   * Always resolves gracefully (never throws on infinite tickers/animations).
   */
  function waitForSettle(options = {}) {
    const quietCandidate = (typeof options.settle === "number" && options.settle > 0) ? options.settle : undefined;
    const quietMs = resolveBoundedMs(
      [options.quietMs, options.settleMs, quietCandidate],
      SETTLE_DEFAULT_QUIET_MS,
      SETTLE_MIN_QUIET_MS,
      SETTLE_MAX_QUIET_MS
    );
    const timeoutMs = resolveBoundedMs(
      [options.settleTimeoutMs, options.timeoutMs, options.timeout],
      SETTLE_DEFAULT_TIMEOUT_MS,
      SETTLE_MIN_TIMEOUT_MS,
      SETTLE_MAX_TIMEOUT_MS
    );

    const startTime = Date.now();
    const root = getObserveRoot();

    // Fallback when MutationObserver or DOM root is unavailable.
    if (typeof MutationObserver !== "function" || !root) {
      const waitDur = Math.min(quietMs, timeoutMs);
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            success: true,
            state: "settled",
            settled: true,
            timedOut: false,
            waitedMs: Date.now() - startTime,
            quietMs,
            mutationsObserved: 0
          });
        }, waitDur);
      });
    }

    return new Promise((resolve) => {
      let finished = false;
      let quietTimer = null;
      let maxTimer = null;
      let observer = null;
      let mutationsObserved = 0;

      const finish = (settled) => {
        if (finished) return;
        finished = true;
        if (quietTimer !== null) {
          clearTimeout(quietTimer);
          quietTimer = null;
        }
        if (maxTimer !== null) {
          clearTimeout(maxTimer);
          maxTimer = null;
        }
        if (observer) {
          try { observer.disconnect(); } catch (_) {}
          observer = null;
        }
        resolve({
          success: true,
          state: "settled",
          settled: Boolean(settled),
          timedOut: !settled,
          waitedMs: Date.now() - startTime,
          quietMs,
          mutationsObserved
        });
      };

      const scheduleQuiet = () => {
        if (finished) return;
        if (quietTimer !== null) clearTimeout(quietTimer);
        const remaining = timeoutMs - (Date.now() - startTime);
        if (remaining <= 0) {
          finish(false);
          return;
        }
        if (remaining < quietMs) {
          quietTimer = null;
          return;
        }
        quietTimer = setTimeout(() => finish(true), quietMs);
      };

      observer = new MutationObserver((records) => {
        if (finished) return;
        let sawRealMutation = false;
        for (const rec of records || []) {
          if (!isInternalMutationRecord(rec)) {
            sawRealMutation = true;
            mutationsObserved++;
          }
        }
        if (sawRealMutation) {
          scheduleQuiet();
        }
      });

      try {
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true
        });
      } catch (_) {
        finish(true);
        return;
      }

      maxTimer = setTimeout(() => finish(false), timeoutMs);
      scheduleQuiet();
    });
  }

  function isConditionMet(selector, text, state) {
    let conditionMet = true;

    if (selector) {
      const el = cursor.resolveElement ? cursor.resolveElement(selector) : null;
      const attached = !!(el && (typeof document.contains === "function" ? document.contains(el) : el.isConnected !== false));
      if (state === "attached") {
        if (!attached) conditionMet = false;
      } else if (state === "hidden") {
        if (attached && cursor.isElementVisible && cursor.isElementVisible(el)) conditionMet = false;
      } else { // "visible"
        if (!attached || (cursor.isElementVisible && !cursor.isElementVisible(el))) conditionMet = false;
      }
    }

    if (conditionMet && text) {
      const titleText = typeof document.title === "string" ? document.title : "";
      let containsText = titleText.includes(text);
      if (!containsText && document.body) {
        const rawText = document.body.textContent || "";
        containsText = rawText.includes(text);
        if (!containsText) {
          // Only trigger layout-dependent innerText when textContent missed (e.g., CSS-generated/line-broken text).
          containsText = (document.body.innerText || "").includes(text);
        }
      }
      if (state === "hidden") {
        if (containsText) conditionMet = false;
      } else {
        if (!containsText) conditionMet = false;
      }
    }

    return conditionMet;
  }

  /**
   * Smart event-driven wait (MutationObserver + safety poll fallback) for selector,
   * text, DOM settle, pure sleep duration, or document readyState.
   */
  async function waitFor(options = {}) {
    let { selector, text, state = "visible", timeoutMs = WAIT_FOR_DEFAULT_MS, pollIntervalMs = WAIT_FOR_POLL_INTERVAL_MS } = options;
    const parsedTimeout = Number(timeoutMs);
    timeoutMs = (Number.isFinite(parsedTimeout) && parsedTimeout > 0) ? Math.min(parsedTimeout, WAIT_FOR_MAX_MS) : WAIT_FOR_DEFAULT_MS;
    const sleepDuration = resolveSleepMs(options);
    const wantsSettle = Boolean(options.settle) || (typeof options.settle === "number" && options.settle > 0);

    if (selector && !text && typeof selector === "string" && !selector.startsWith("@")) {
      try {
        document.createDocumentFragment().querySelector(selector);
      } catch (selErr) {
        console.debug("[AgentPilot] Selector syntax error, falling back to text search:", selErr);
        text = selector;
        selector = "";
      }
    }

    const startTime = Date.now();

    // Case 1: Settle requested without selector/text
    if (!selector && !text && wantsSettle) {
      const settleResult = await waitForSettle(options);
      if (sleepDuration > 0) {
        await new Promise((r) => setTimeout(r, sleepDuration));
      }
      return {
        ...settleResult,
        waitedMs: Date.now() - startTime
      };
    }

    // Case 2: Pure sleep requested without selector/text
    if (!selector && !text && sleepDuration > 0) {
      await new Promise((r) => setTimeout(r, sleepDuration));
      return {
        success: true,
        waitedMs: Date.now() - startTime,
        state: "slept"
      };
    }

    // Case 3: Condition-less wait (wait for document.readyState === "complete" + brief settle)
    if (!selector && !text) {
      while (Date.now() - startTime < timeoutMs) {
        if (typeof document !== "undefined" && document.readyState === "complete") {
          await new Promise((r) => setTimeout(r, 50));
          return {
            success: true,
            waitedMs: Date.now() - startTime,
            state: "ready",
            readyState: document.readyState
          };
        }
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      }
      return {
        success: true,
        waitedMs: Date.now() - startTime,
        state: "ready",
        readyState: typeof document !== "undefined" ? document.readyState : "unknown"
      };
    }

    // Case 4: Selector / text condition — 0ms fast-path then MutationObserver + safety poll
    const finishMatched = async () => {
      let settleResult = undefined;
      if (wantsSettle) {
        settleResult = await waitForSettle({
          quietMs: options.quietMs,
          settleMs: options.settleMs,
          settle: options.settle,
          settleTimeoutMs: options.settleTimeoutMs
        });
      }
      if (sleepDuration > 0) {
        await new Promise((r) => setTimeout(r, sleepDuration));
      }
      return {
        success: true,
        waitedMs: Date.now() - startTime,
        selector,
        text,
        state,
        ...(settleResult ? { settleResult } : {})
      };
    };

    if (isConditionMet(selector, text, state)) {
      return finishMatched();
    }

    const matched = await new Promise((resolve) => {
      let finished = false;
      let checkQueued = false;
      let intervalId = null;
      let timeoutId = null;
      let observer = null;

      const finish = (ok) => {
        if (finished) return;
        finished = true;
        if (intervalId !== null) {
          clearInterval(intervalId);
          intervalId = null;
        }
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        if (observer) {
          try { observer.disconnect(); } catch (_) {}
          observer = null;
        }
        resolve(ok);
      };

      const checkNow = () => {
        if (finished) return;
        if (isConditionMet(selector, text, state)) {
          finish(true);
        }
      };

      const queueCheck = () => {
        if (finished || checkQueued) return;
        checkQueued = true;
        const schedule = typeof queueMicrotask === "function"
          ? queueMicrotask
          : (fn) => Promise.resolve().then(fn);
        schedule(() => {
          checkQueued = false;
          checkNow();
        });
      };

      const root = getObserveRoot();
      if (typeof MutationObserver === "function" && root) {
        observer = new MutationObserver((records) => {
          if (finished) return;
          for (const rec of records || []) {
            if (!isInternalMutationRecord(rec)) {
              queueCheck();
              return;
            }
          }
        });
        try {
          observer.observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true
          });
        } catch (_) {
          observer = null;
        }
      }

      intervalId = setInterval(checkNow, pollIntervalMs);
      timeoutId = setTimeout(() => finish(false), timeoutMs);
    });

    if (matched) {
      return finishMatched();
    }

    return {
      success: false,
      error: `Timed out waiting after ${timeoutMs}ms for ${selector || text || "condition"}`
    };
  }

  window.__AP_INTERNAL__.cursorWait = {
    waitFor,
    waitForSettle
  };
})();
