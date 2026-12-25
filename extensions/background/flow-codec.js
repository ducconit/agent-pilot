/**
 * Agent Pilot - Flow Recorder Stateless Codec, Validation & Export Formatters
 * Pure functions with zero module-level mutable state.
 */

export const MAX_ACTIVE_STEPS = 100;
export const MAX_STEP_ID_LENGTH = 200;

export function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export function selectorFromRecorderStep(step) {
  if (typeof step.selector === "string") return step.selector;
  if (!Array.isArray(step.selectors)) return "";
  for (const group of step.selectors) {
    if (Array.isArray(group) && typeof group[0] === "string" && group[0]) return group[0];
    if (typeof group === "string" && group) return group;
  }
  return "";
}

export function recorderSelectors(selector) {
  return selector ? [[selector]] : [];
}

export function recorderStepFromInternal(step) {
  if (step.recorder && typeof step.recorder === "object") {
    const raw = cloneJson(step.recorder);
    if (raw.type === "navigate" && step.url) raw.url = step.url;
    if (raw.type === "change" && step.value !== undefined) {
      raw.value = step.value === "checked" ? true : step.value === "unchecked" ? false : step.value;
    }
    if ((raw.type === "keyDown" || raw.type === "keyUp") && step.key) raw.key = step.key;
    if (raw.type === "scroll") {
      if (step.x !== undefined) raw.x = step.x;
      if (step.y !== undefined) raw.y = step.y;
    }
    if (raw.type === "waitForExpression" && step.expression !== undefined) raw.expression = step.expression;
    if ((raw.type === "waitForElement" || raw.type === "waitForExpression") && step.timeout !== undefined) {
      if (Object.prototype.hasOwnProperty.call(raw, "timeout") || Number(step.timeout) !== 5000) raw.timeout = step.timeout;
      else delete raw.timeout;
    }
    if (raw.type === "setViewport") {
      if (step.width !== undefined) raw.width = step.width;
      if (step.height !== undefined) raw.height = step.height;
    }
    applyRecorderPatch(raw, step.recorderPatch);
    return raw;
  }
  const selector = step.selector || "";
  const common = {
    ...(selector ? { selectors: recorderSelectors(selector) } : {}),
    ...(step.target ? { target: step.target } : {}),
    ...(step.frame !== undefined ? { frame: cloneJson(step.frame) } : {}),
    ...(step.assertedEvents ? { assertedEvents: cloneJson(step.assertedEvents) } : {})
  };
  const clickMetadata = {
    ...(step.button ? { button: step.button } : {}),
    ...(step.offset ? { offset: cloneJson(step.offset) } : {})
  };
  if (step.action === "navigate") return { type: "navigate", url: step.url || "" };
  if (step.action === "click") return { type: "click", target: "main", ...common, ...clickMetadata };
  if (step.action === "doubleClick") return { type: "doubleClick", target: "main", ...common, ...clickMetadata };
  if (step.action === "hover") return { type: "hover", target: "main", ...common };
  if (step.action === "select") return { type: "change", target: "main", value: step.value || "", ...common };
  if (step.action === "type") {
    const value = step.value === "checked" ? true : step.value === "unchecked" ? false : (step.value || "");
    return { type: "change", target: "main", value, ...common };
  }
  if (step.action === "press_key" || step.action === "keyDown" || step.action === "keyUp") {
    return { type: step.action === "press_key" ? "keyDown" : step.action, target: "main", key: step.key || "Enter", ...common };
  }
  if (step.action === "scroll") {
    return { type: "scroll", target: "main", x: Number(step.x) || 0, y: Number(step.y) || 0 };
  }
  if (step.action === "waitForElement") {
    return { type: "waitForElement", selectors: recorderSelectors(selector), timeout: Number(step.timeout) || 5000, ...(step.visible !== undefined ? { visible: step.visible } : {}), ...(step.operator ? { operator: step.operator } : {}), ...(step.count !== undefined ? { count: step.count } : {}) };
  }
  if (step.action === "waitForExpression") {
    return { type: "waitForExpression", expression: step.expression || "true", timeout: Number(step.timeout) || 5000 };
  }
  if (step.action === "setViewport") {
    return { type: "setViewport", width: Number(step.width) || 0, height: Number(step.height) || 0 };
  }
  throw new Error(`Unsupported Chrome Recorder step action: ${step.action || "unknown"}`);
}

export function applyRecorderPatch(raw, patch = {}) {
  if (!patch || typeof patch !== "object") return;
  if (Object.prototype.hasOwnProperty.call(patch, "selector")) {
    const selector = patch.selector ? String(patch.selector) : "";
    if (!selector) {
      raw.selectors = [];
    } else if (Array.isArray(raw.selectors) && raw.selectors.length > 0) {
      const selectors = cloneJson(raw.selectors);
      const first = selectors[0];
      if (Array.isArray(first)) {
        selectors[0] = first.length > 0 ? [selector, ...first.slice(1)] : [selector];
      } else {
        selectors[0] = [selector];
      }
      raw.selectors = selectors;
    } else {
      raw.selectors = [[selector]];
    }
  }
  const directFields = [
    "url", "key", "x", "y", "expression", "width", "height", "timeout", "visible", "operator", "count",
    "button", "offset", "offsetX", "offsetY", "target", "frame", "assertedEvents", "deviceScaleFactor", "isMobile", "selectors"
  ];
  for (const field of directFields) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) raw[field] = cloneJson(patch[field]);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "action")) {
    raw.type = patch.action === "press_key" ? "keyDown" : (patch.action === "type" || patch.action === "select") ? "change" : patch.action;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "value")) {
    const value = patch.value;
    raw.value = raw.type === "change" && (value === "checked" || value === "unchecked")
      ? value === "checked"
      : value;
  }
}

export function internalStepFromRecorder(step, index) {
  if (!step || typeof step !== "object") throw new Error(`Invalid Recorder step at index ${index}`);
  if (step.id !== undefined && (typeof step.id !== "string" || step.id.length > MAX_STEP_ID_LENGTH)) {
    throw new Error(`Invalid Chrome Recorder step ID at index ${index}`);
  }
  const type = String(step.type || step.action || "");
  const selector = selectorFromRecorderStep(step) || undefined;
  const base = {
    id: typeof step.id === "string" ? step.id : `step_${index + 1}`,
    selector,
    url: step.url ? String(step.url) : undefined,
    timestamp: Date.now(),
    recorder: cloneJson(step),
    button: step.button !== undefined ? String(step.button) : undefined,
    offset: step.offset && typeof step.offset === "object" ? cloneJson(step.offset) : undefined,
    target: step.target !== undefined ? String(step.target) : undefined,
    frame: step.frame !== undefined ? cloneJson(step.frame) : undefined,
    assertedEvents: Array.isArray(step.assertedEvents) ? cloneJson(step.assertedEvents) : undefined
  };
  if (type === "navigate") return { ...base, action: "navigate", description: `Navigate to ${step.url || ""}` };
  if (type === "click" || type === "doubleClick" || type === "hover") {
    return { ...base, action: type, description: `${type} ${selector || ""}`.trim() };
  }
  if (type === "change") {
    const value = typeof step.value === "boolean" ? (step.value ? "checked" : "unchecked") : String(step.value ?? "");
    return { ...base, action: "type", value, description: `Change ${selector || ""}`.trim() };
  }
  if (type === "keyDown" || type === "keyUp") {
    return { ...base, action: type, key: String(step.key || "Enter"), description: `${type} ${step.key || "Enter"}` };
  }
  if (type === "scroll") {
    return { ...base, action: "scroll", x: Number(step.x) || 0, y: Number(step.y) || 0, description: `Scroll to ${Number(step.x) || 0},${Number(step.y) || 0}` };
  }
  if (type === "waitForElement") {
    return {
      ...base,
      action: "waitForElement",
      timeout: Number(step.timeout) || 5000,
      visible: step.visible,
      operator: step.operator,
      count: step.count,
      description: `Wait for ${selector || "element"}`
    };
  }
  if (type === "waitForExpression") {
    return { ...base, action: "waitForExpression", expression: String(step.expression || "true"), timeout: Number(step.timeout) || 5000, description: "Wait for expression" };
  }
  if (type === "setViewport") return { ...base, action: "setViewport", width: Number(step.width) || 0, height: Number(step.height) || 0, description: "Set viewport" };
  throw new Error(`Unsupported Chrome Recorder step type: ${type || "unknown"}`);
}

export function recorderFlowFromSteps(title, steps, metadata = {}) {
  return {
    ...cloneJson(metadata || {}),
    title: String(title || "Agent Pilot flow").slice(0, 200),
    steps: steps.map((step) => recorderStepFromInternal(step))
  };
}

export function normalizeFlowSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.map((step, index) => (
    step?.type ? internalStepFromRecorder(step, index) : { ...step }
  ));
}

export function validateFlowSteps(steps) {
  if (!Array.isArray(steps)) throw new Error("Flow steps must be an array");
  if (steps.length > MAX_ACTIVE_STEPS) throw new Error(`Flow cannot exceed ${MAX_ACTIVE_STEPS} steps`);
  const ids = new Set();
  for (const [index, step] of steps.entries()) {
    if (!step || typeof step !== "object" || !String(step.action || "")) {
      throw new Error(`Invalid flow step at index ${index}`);
    }
    if (!Number.isInteger(index) || index < 0) throw new Error(`Invalid flow step index: ${index}`);
    const id = String(step.id || `step_${index + 1}`);
    if (step.id !== undefined && typeof step.id !== "string") throw new Error(`Flow step ID at index ${index} must be a string`);
    if (id.length > MAX_STEP_ID_LENGTH) throw new Error(`Flow step ID exceeds ${MAX_STEP_ID_LENGTH} characters`);
    if (ids.has(id)) throw new Error(`Duplicate flow step ID: ${id}`);
    ids.add(id);
  }
}

/**
 * Convert recorded steps into Agent Pilot Batch JSON format.
 */
export function formatFlowAsBatch(steps, lastUrl = "", fallbackUrl = "", fallbackTitle = "") {
  const actions = steps.map((step) => {
    assertMainFrameStep(step, "Batch");
    if ((step.action === "click" || step.action === "doubleClick") && hasUnsupportedClickDetails(step)) {
      throw new Error("Batch export does not support Recorder button/offset click details");
    }
    if (step.action === "navigate") {
      return {
        action: "navigate",
        url: step.url
      };
    }
    if (step.action === "type") {
      return {
        action: "type",
        selector: step.selector,
        text: step.value === "[REDACTED]" ? "<SENSITIVE_VALUE>" : (step.value || ""),
        clear: true
      };
    }
    if (step.action === "press_key") {
      return {
        action: "press_key",
        selector: step.selector,
        key: step.key || "Enter"
      };
    }
    if (step.action === "select") {
      throw new Error("Batch export does not support select/change steps; use Recorder JSON or Playwright export");
    }
    if (step.action === "scroll") {
      return {
        action: "evaluate",
        expression: `window.scrollTo(${Number(step.x) || 0}, ${Number(step.y) || 0})`
      };
    }
    if (step.action === "hover") {
      return { action: "hover", selector: step.selector };
    }
    if (step.action === "waitForElement") {
      if (step.visible === false || step.operator || step.count !== undefined || step.recorder?.assertedEvents?.length) {
        throw new Error("Batch export does not support waitForElement visibility/count/assertedEvents conditions");
      }
      return { action: "wait_for_selector", selector: step.selector, timeout: Number(step.timeout) || 5000 };
    }
    if (step.action === "click" || step.action === "doubleClick") {
      return { action: "click", selector: step.selector, ...(step.action === "doubleClick" ? { clickCount: 2 } : {}) };
    }
    throw new Error(`Batch export does not support Recorder step: ${step.action}`);
  });

  const startUrl = steps.find((s) => s.url)?.url || lastUrl || fallbackUrl;
  return {
    url: startUrl,
    title: fallbackTitle || undefined,
    generatedAt: new Date().toISOString(),
    actions
  };
}

/**
 * Convert recorded steps into a ready-to-run Playwright (.spec.ts) test script.
 */
export function formatFlowAsPlaywright(steps, lastUrl = "", fallbackUrl = "") {
  const lines = [
    "import { test, expect } from '@playwright/test';",
    "",
    "test('Recorded QA Flow', async ({ page }) => {"
  ];

  const firstStep = steps[0];
  const initialUrl = (firstStep && firstStep.url) || lastUrl || fallbackUrl;
  if (initialUrl && (!firstStep || firstStep.action !== "navigate")) {
    lines.push(`  await page.goto(${JSON.stringify(initialUrl)});`);
  }

  for (const step of steps) {
    assertMainFrameStep(step, "Playwright");
    const locatorExpr = step.playwrightLocator || (step.selector ? `page.locator(${JSON.stringify(step.selector)})` : "page");
    if (step.action === "navigate" && step.url) {
      lines.push(`  await page.goto(${JSON.stringify(step.url)});`);
    } else if (step.action === "click") {
      const options = playwrightClickOptions(step);
      lines.push(options ? `  await ${locatorExpr}.click(${options});` : `  await ${locatorExpr}.click();`);
    } else if (step.action === "doubleClick") {
      const options = playwrightClickOptions(step);
      lines.push(options ? `  await ${locatorExpr}.dblclick(${options});` : `  await ${locatorExpr}.dblclick();`);
    } else if (step.action === "hover") {
      lines.push(`  await ${locatorExpr}.hover();`);
    } else if (step.action === "scroll") {
      lines.push(`  await page.evaluate(({ x, y }) => window.scrollTo(x, y), ${JSON.stringify({ x: Number(step.x) || 0, y: Number(step.y) || 0 })});`);
    } else if (step.action === "waitForElement") {
      if (step.operator || step.count !== undefined || step.recorder?.assertedEvents?.length) {
        throw new Error("Playwright export does not support waitForElement count/assertedEvents conditions");
      }
      const state = step.visible === false ? "hidden" : "visible";
      lines.push(`  await ${locatorExpr}.waitFor({ state: ${JSON.stringify(state)}, timeout: ${Number(step.timeout) || 5000} });`);
    } else if (step.action === "waitForExpression") {
      lines.push(`  await page.waitForFunction(() => (${step.expression || "true"}), null, { timeout: ${Number(step.timeout) || 5000} });`);
    } else if (step.action === "setViewport") {
      if (!(Number(step.width) > 0 && Number(step.height) > 0)) throw new Error("Playwright export requires positive viewport width and height");
      lines.push(`  await page.setViewportSize(${JSON.stringify({ width: Number(step.width), height: Number(step.height) })});`);
    } else if (step.action === "keyDown" || step.action === "keyUp") {
      if (step.selector) lines.push(`  await ${locatorExpr}.focus();`);
      lines.push(`  await page.keyboard.${step.action === "keyDown" ? "down" : "up"}(${JSON.stringify(step.key || "Enter")});`);
    } else if (step.action === "select") {
      const val = step.value === "[REDACTED]" ? "<SENSITIVE_VALUE>" : (step.value || "");
      lines.push(`  await ${locatorExpr}.selectOption(${JSON.stringify(val)});`);
    } else if (step.action === "type") {
      const val = step.value === "[REDACTED]" ? "<SENSITIVE_VALUE>" : (step.value || "");
      if (val === "checked") {
        lines.push(`  await ${locatorExpr}.check();`);
      } else if (val === "unchecked") {
        lines.push(`  await ${locatorExpr}.uncheck();`);
      } else {
        lines.push(`  await ${locatorExpr}.fill(${JSON.stringify(val)});`);
      }
    } else if (step.action === "press_key") {
      const key = step.key || "Enter";
      lines.push(`  await ${locatorExpr}.press(${JSON.stringify(key)});`);
    } else {
      throw new Error(`Playwright export does not support Recorder step: ${step.action}`);
    }
  }

  lines.push("});");
  return lines.join("\n");
}

export function assertMainFrameStep(step, format) {
  const recorder = step.recorder || {};
  const target = step.target || recorder.target;
  const frame = step.frame !== undefined ? step.frame : recorder.frame;
  const assertedEvents = step.assertedEvents || recorder.assertedEvents;
  if (target && target !== "main") {
    throw new Error(`${format} export does not support Recorder target: ${target}`);
  }
  if (!isMainFrameDescriptor(frame)) {
    throw new Error(`${format} export does not support Recorder frame targeting`);
  }
  if (assertedEvents?.length) {
    throw new Error(`${format} export does not support Recorder assertedEvents`);
  }
}

export function recorderClickDetails(step) {
  const recorder = step.recorder || {};
  const button = step.button || recorder.button || "primary";
  const offset = step.offset || recorder.offset || (
    recorder.offsetX !== undefined || recorder.offsetY !== undefined
      ? { x: recorder.offsetX, y: recorder.offsetY }
      : null
  );
  return { button, offset };
}

export function hasUnsupportedClickDetails(step) {
  const { button, offset } = recorderClickDetails(step);
  return !["primary", "left"].includes(button) || Boolean(offset);
}

export function playwrightClickOptions(step) {
  const { button, offset } = recorderClickDetails(step);
  const mappedButton = button === "primary" ? "left" : button === "secondary" ? "right" : button === "auxiliary" ? "middle" : button;
  if (!["left", "right", "middle"].includes(mappedButton)) {
    throw new Error(`Playwright export does not support Recorder button: ${button}`);
  }
  const options = {};
  if (mappedButton !== "left") options.button = mappedButton;
  if (offset) {
    const x = Number(offset.x ?? offset.offsetX);
    const y = Number(offset.y ?? offset.offsetY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Recorder click offset must contain finite x and y values");
    options.position = { x, y };
  }
  return Object.keys(options).length ? JSON.stringify(options) : "";
}

export function isMainFrameDescriptor(frame) {
  return frame === undefined || frame === null || frame === "" || (Array.isArray(frame) && frame.length === 0);
}

export function assertReplaySupported(step) {
  const supported = new Set(["navigate", "click", "doubleClick", "hover", "scroll", "waitForElement", "waitForExpression", "type", "select", "press_key", "keyDown", "keyUp"]);
  if (!supported.has(step.action)) {
    throw new Error(`Recorder replay does not support step: ${step.action || "unknown"}`);
  }
  const recorder = step.recorder || {};
  const target = step.target || recorder.target;
  const frame = step.frame !== undefined ? step.frame : recorder.frame;
  const assertedEvents = step.assertedEvents || recorder.assertedEvents;
  if (target && target !== "main") {
    throw new Error(`Recorder replay does not support target: ${target}`);
  }
  if (!isMainFrameDescriptor(frame)) {
    throw new Error("Recorder replay does not support frame targeting");
  }
  if (assertedEvents?.length) {
    throw new Error("Recorder replay does not support assertedEvents");
  }
  if ((step.action === "click" || step.action === "doubleClick") &&
      ((step.button && !["left", "primary"].includes(step.button)) ||
       (recorder.button && !["left", "primary"].includes(recorder.button)) ||
       step.offset || recorder.offset || recorder.offsetX !== undefined || recorder.offsetY !== undefined)) {
    throw new Error("Recorder replay does not yet support non-primary button or offset clicks");
  }
  if (step.action === "waitForElement" && (step.visible === false || step.operator || step.count !== undefined)) {
    throw new Error("Recorder replay does not support waitForElement visibility/count conditions");
  }
  if (step.action === "waitForExpression" && !String(step.expression || "true").trim()) {
    throw new Error("Recorder waitForExpression requires a non-empty expression");
  }
  if (step.action === "navigate" && !step.url) throw new Error("Recorder navigate step is missing its URL");
}
