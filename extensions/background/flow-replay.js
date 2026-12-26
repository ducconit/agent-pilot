/**
 * Agent Pilot - Flow Replay Execution Engine
 * Leaf module (must NOT import flow-recorder.js) so cache-busted worker tests
 * keep isolated recorder state.
 */

import { normalizeUrl } from "./constants.js";
import {
  sendTabMessageWithRetry,
  waitForTabComplete,
  navigateTabAndWait
} from "./tab-manager.js";
import { validateFlowSteps, assertReplaySupported } from "./flow-codec.js";

export function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function raceWithTimeout(promise, timeoutMs, timeoutValue) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(timeoutValue), timeoutMs);
    })
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/**
 * Send a step message to the content script, polling up to `maxWaitMs` if the element
 * is still being rendered asynchronously by a SPA (e.g. Google AI Mode).
 */
async function sendStepMessageWithAutoWait(tabId, payload, maxWaitMs = 4500) {
  const start = Date.now();
  let lastRes = null;
  while (Date.now() - start < maxWaitMs) {
    lastRes = await sendTabMessageWithRetry(tabId, payload);
    if (lastRes && lastRes.success) {
      return lastRes;
    }
    const errText = String(lastRes?.error || "");
    if (!errText.includes("not found") && !errText.includes("No element")) {
      break;
    }
    await delay(300);
  }
  return lastRes;
}

/**
 * Replay all recorded steps sequentially on the target tab with visual virtual cursor.
 * If `tabId` is missing, closed, or on a non-web page, automatically creates a new tab
 * in the '🤖 Agent Pilot' group at the flow's starting URL and replays there.
 */
export async function executeFlowReplay(tabId, fallbackSteps, deps) {
  const {
    ensureFlowRecorderHydrated,
    resolveStepsForExportOrReplay,
    ensurePlayableTab,
    getOrCreateFlowSession,
    getCanonicalNavKey,
    notifyFlowUpdate
  } = deps;

  await ensureFlowRecorderHydrated();
  const resolvedFlow = resolveStepsForExportOrReplay(tabId, fallbackSteps);
  const steps = resolvedFlow.steps;
  if (steps.length === 0) {
    return { success: false, error: "Chưa có bước thao tác nào để chạy Replay" };
  }
  validateFlowSteps(steps);
  for (const step of steps) assertReplaySupported(step);

  const startUrl = steps.find((s) => s.url)?.url || resolvedFlow.lastUrl || "https://www.google.com";
  let activeTabId = tabId;
  let createdNewTab = false;

  try {
    const ensured = await ensurePlayableTab(tabId, startUrl);
    activeTabId = ensured.tabId;
    createdNewTab = ensured.createdNewTab;
  } catch (err) {
    return {
      success: false,
      error: err?.message || "Không thể mở tab mới để chạy Replay",
      executedSteps: 0,
      totalSteps: steps.length
    };
  }

  const session = getOrCreateFlowSession(activeTabId);
  if (session.replaying) {
    return { success: false, error: "Kịch bản đang được chạy Replay trên tab này" };
  }
  if (session.steps.length === 0) {
    session.steps = steps.slice();
    session.lastUrl = startUrl;
  }

  session.replaying = true;
  notifyFlowUpdate(activeTabId, { replayStepIndex: 0 });

  let executed = 0;
  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];

      // Ensure tab wasn't closed mid-replay; if it was, re-create it automatically
      const liveTabEnsure = await ensurePlayableTab(activeTabId, step.url || startUrl);
      if (liveTabEnsure.tabId !== activeTabId) {
        session.replaying = false;
        activeTabId = liveTabEnsure.tabId;
        createdNewTab = true;
        const newSession = getOrCreateFlowSession(activeTabId);
        newSession.steps = steps.slice();
        newSession.lastUrl = step.url || startUrl;
        newSession.replaying = true;
      }

      notifyFlowUpdate(activeTabId, { replayStepIndex: i, currentReplayStepId: step.id });

      if (step.action === "navigate" && step.url) {
        const targetUrl = normalizeUrl(step.url);
        let currentTab = null;
        try {
          currentTab = await chrome.tabs.get(activeTabId);
        } catch (_) {}

        let currentUrl = normalizeUrl(currentTab?.url || "");
        let sameCanonical = currentUrl && getCanonicalNavKey(currentUrl) === getCanonicalNavKey(targetUrl);

        // If preceded by a click (e.g. clicking an <a href="..."> SPA link), give the SPA router up to 1.2s to transition naturally without forcing a full browser reload
        if (!sameCanonical && i > 0 && steps[i - 1]?.action === "click" && chrome.tabs?.get) {
          const waitStart = Date.now();
          while (Date.now() - waitStart < 1200) {
            await delay(150);
            try {
              currentTab = await chrome.tabs.get(activeTabId);
              currentUrl = normalizeUrl(currentTab?.url || "");
              if (currentUrl && getCanonicalNavKey(currentUrl) === getCanonicalNavKey(targetUrl)) {
                sameCanonical = true;
                break;
              }
            } catch (_) {
              break;
            }
          }
        }

        const alreadyLoadedOnNewTab = createdNewTab && i === 0 && sameCanonical;

        // Skip redundant SPA query-token or link-triggered navigations if the page already reached targetUrl
        if (!alreadyLoadedOnNewTab && (!sameCanonical || (i === 0 && !createdNewTab && currentUrl !== targetUrl))) {
          await navigateTabAndWait(activeTabId, targetUrl, 12000, { requireNewLoad: true });
          await delay(350);
        } else {
          await delay(250);
        }
        executed++;
        continue;
      }

      await waitForTabComplete(activeTabId, 8000);

      const fallbackHints = {
        label: step.label || "",
        tagName: step.tagName || "",
        action: step.action || ""
      };

      if (step.action === "click") {
        const res = await sendStepMessageWithAutoWait(
          activeTabId,
          {
            action: "click_cursor",
            selector: step.selector,
            button: step.button || step.recorder?.button,
            offset: step.offset || step.recorder?.offset,
            fallbackHints
          },
          3500
        );
        if (!res || !res.success) {
          throw new Error(res?.error || `Không tìm thấy phần tử để click: ${step.selector}`);
        }
        executed++;
        await delay(400);
      } else if (step.action === "doubleClick") {
        const res = await sendStepMessageWithAutoWait(
          activeTabId,
          { action: "click_cursor", selector: step.selector, clickCount: 2, button: step.button || step.recorder?.button, offset: step.offset || step.recorder?.offset, fallbackHints },
          3500
        );
        if (!res || !res.success) throw new Error(res?.error || `Không tìm thấy phần tử để double click: ${step.selector}`);
        executed++;
        await delay(400);
      } else if (step.action === "hover") {
        const res = await sendStepMessageWithAutoWait(
          activeTabId,
          { action: "virtual_hover", selector: step.selector, fallbackHints },
          3500
        );
        if (!res || !res.success) throw new Error(res?.error || `Không tìm thấy phần tử để hover: ${step.selector}`);
        executed++;
        await delay(250);
      } else if (step.action === "scroll") {
        await chrome.scripting.executeScript({
          target: { tabId: activeTabId },
          func: (x, y) => window.scrollTo(x, y),
          args: [Number(step.x) || 0, Number(step.y) || 0]
        });
        executed++;
        await delay(250);
      } else if (step.action === "waitForElement") {
        const res = await sendStepMessageWithAutoWait(
          activeTabId,
          { action: "wait_for", selector: step.selector, timeoutMs: Number(step.timeout) || 5000 },
          Number(step.timeout) || 5000
        );
        if (!res || res.success === false) throw new Error(res?.error || `Timed out waiting for: ${step.selector}`);
        executed++;
      } else if (step.action === "waitForExpression") {
        const deadline = Date.now() + (Number(step.timeout) || 5000);
        let matched = false;
        while (Date.now() < deadline) {
          const remainingMs = Math.max(1, deadline - Date.now());
          const execution = chrome.scripting.executeScript({
            target: { tabId: activeTabId },
            world: "MAIN",
            func: async (expression, timeoutMs) => {
              let timer = null;
              try {
                return Boolean(await Promise.race([
                  Promise.resolve(window.eval(expression)).then(Boolean),
                  new Promise((resolve) => {
                    timer = setTimeout(() => resolve(false), timeoutMs);
                  })
                ]));
              } finally {
                if (timer !== null) clearTimeout(timer);
              }
            },
            args: [step.expression || "true", remainingMs]
          }).catch(() => []);
          const timeoutMarker = {};
          const result = await raceWithTimeout(execution, remainingMs, timeoutMarker);
          if (result === timeoutMarker) break;
          if (result[0]?.result === true) {
            matched = true;
            break;
          }
          await delay(100);
        }
        if (!matched) throw new Error(`Timed out waiting for expression: ${step.expression}`);
        executed++;
      } else if (step.action === "setViewport") {
        throw new Error("Recorder setViewport replay is unsupported in extension tabs; export to Playwright or use a CDP-controlled context");
      } else if (step.action === "type" || step.action === "select") {
        const textVal = step.value || step.text || "";
        if (textVal === "[REDACTED]" || textVal === "<SENSITIVE_VALUE>") {
          throw new Error(`Cannot replay redacted input for ${step.selector || "target"}`);
        }

        const res = await sendStepMessageWithAutoWait(
          activeTabId,
          {
            action: "type_text",
            selector: step.selector,
            text: textVal,
            clear: true,
            pressEnter: false,
            fallbackHints
          },
          4500
        );
        if (!res || !res.success) {
          throw new Error(res?.error || `Không thể nhập dữ liệu vào: ${step.selector}`);
        }
        executed++;
        await delay(300);
      } else if (step.action === "press_key") {
        const key = step.key || "Enter";
        if (key === "Enter") {
          const res = await sendStepMessageWithAutoWait(
            activeTabId,
            { action: "type_text", selector: step.selector, text: "", pressEnter: true, fallbackHints },
            3500
          );
          if (!res || !res.success) throw new Error(res?.error || `Không thể nhấn phím ${key} tại: ${step.selector}`);
        } else {
          for (const eventType of ["keyDown", "keyUp"]) {
            const res = await sendStepMessageWithAutoWait(
              activeTabId,
              { action: "dispatch_key", eventType, key, selector: step.selector, fallbackHints },
              3500
            );
            if (!res || !res.success) throw new Error(res?.error || `Không thể nhấn phím ${key} tại: ${step.selector}`);
          }
        }
        executed++;
        await delay(1000);
      } else if (step.action === "keyDown" || step.action === "keyUp") {
        const res = await sendStepMessageWithAutoWait(
          activeTabId,
          {
            action: "dispatch_key",
            eventType: step.action,
            key: step.key || "Enter",
            selector: step.selector,
            fallbackHints
          },
          3500
        );
        if (!res || !res.success) throw new Error(res?.error || `Could not dispatch ${step.action} for ${step.key || "Enter"}`);
        executed++;
      } else {
        throw new Error(`Recorder replay does not support step: ${step.action || "unknown"}`);
      }
    }

    return {
      success: true,
      tabId: activeTabId,
      createdNewTab,
      executedSteps: executed,
      totalSteps: steps.length
    };
  } catch (err) {
    return {
      success: false,
      tabId: activeTabId,
      createdNewTab,
      error: err?.message || String(err),
      executedSteps: executed,
      totalSteps: steps.length
    };
  } finally {
    const finalSession = getOrCreateFlowSession(activeTabId);
    finalSession.replaying = false;
    notifyFlowUpdate(activeTabId, { replayStepIndex: -1, currentReplayStepId: null });
  }
}
