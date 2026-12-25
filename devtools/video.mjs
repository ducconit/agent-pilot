import fs from "node:fs/promises";
import { outputPath } from "./artifacts.mjs";

const recordings = new Map();

function recordingClient(page) {
  const client = page.mainFrame()?.client;
  if (!client) throw new Error("The target page does not expose a CDP client for video recording");
  return client;
}

function buildExtensionOverlayScript(showCursor) {
  const attrs = showCursor
    ? [["data-ap-hide-border", "1"], ["data-ap-hide-cursor-coords", "1"]]
    : [["data-ap-hide-border", "1"], ["data-ap-hide-cursor", "1"]];
  const removes = showCursor ? ["data-ap-hide-cursor"] : ["data-ap-hide-cursor-coords"];
  return `(() => {
    const apply = () => {
      const root = document.documentElement;
      if (!root) return false;
      ${attrs.map(([k, v]) => `root.setAttribute(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n      ")}
      ${removes.map((k) => `root.removeAttribute(${JSON.stringify(k)});`).join("\n      ")}
      return true;
    };
    if (!apply()) {
      if (typeof MutationObserver === "function") {
        const obs = new MutationObserver(() => { if (apply()) obs.disconnect(); });
        obs.observe(document, { childList: true });
      }
      document.addEventListener("DOMContentLoaded", apply, { once: true });
    }
  })();`;
}

const ISOLATED_CURSOR_SCRIPT = `(() => {
  if (typeof window.__apRemoveIsolatedCursor === "function") {
    window.__apRemoveIsolatedCursor();
  }
  const STYLE_ID = "__ap_isolated_cursor_style__";
  const LAYER_ID = "__ap_isolated_cursor__";
  const ensureMounted = () => {
    if (!document.documentElement) return null;
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = \`
        #\${LAYER_ID} { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; overflow: hidden; }
        #\${LAYER_ID} .ap-iso-ptr { position: fixed; top: 0; left: 0; width: 24px; height: 28px; pointer-events: none; transform: translate3d(-100px, -100px, 0); filter: drop-shadow(0 2px 4px rgba(15,23,42,0.45)); }
        #\${LAYER_ID} .ap-iso-ripple { position: fixed; width: 28px; height: 28px; border-radius: 50%; border: 2px solid #0ea5e9; background: rgba(14,165,233,0.18); pointer-events: none; transform: translate(-50%, -50%) scale(0.3); opacity: 0.95; transition: transform 0.35s ease-out, opacity 0.35s ease-out; }
      \`;
      document.documentElement.appendChild(style);
    }
    let layer = document.getElementById(LAYER_ID);
    if (!layer) {
      layer = document.createElement("div");
      layer.id = LAYER_ID;
      const ptr = document.createElement("div");
      ptr.className = "ap-iso-ptr";
      ptr.innerHTML = '<svg width="24" height="28" viewBox="0 0 24 28" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 1 L1 22 L6.5 16.8 L10.8 25 L14 23.4 L9.8 15.2 L17.2 15.2 Z" fill="#ffffff" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/></svg>';
      layer.appendChild(ptr);
      document.documentElement.appendChild(layer);
    }
    return { layer, ptr: layer.querySelector(".ap-iso-ptr") };
  };
  const move = (e) => {
    const mounted = ensureMounted();
    if (!mounted?.ptr) return;
    mounted.ptr.style.transform = \`translate3d(\${e.clientX}px, \${e.clientY}px, 0)\`;
  };
  const down = (e) => {
    const mounted = ensureMounted();
    if (!mounted?.layer) return;
    if (mounted.ptr) mounted.ptr.style.transform = \`translate3d(\${e.clientX}px, \${e.clientY}px, 0)\`;
    const r = document.createElement("div");
    r.className = "ap-iso-ripple";
    r.style.left = \`\${e.clientX}px\`;
    r.style.top = \`\${e.clientY}px\`;
    mounted.layer.appendChild(r);
    setTimeout(() => { r.style.transform = "translate(-50%, -50%) scale(1.6)"; r.style.opacity = "0"; }, 16);
    setTimeout(() => r.remove(), 400);
  };
  ensureMounted();
  window.addEventListener("mousemove", move, { capture: true, passive: true });
  window.addEventListener("pointermove", move, { capture: true, passive: true });
  window.addEventListener("mousedown", down, { capture: true, passive: true });
  window.__apRemoveIsolatedCursor = () => {
    window.removeEventListener("mousemove", move, { capture: true });
    window.removeEventListener("pointermove", move, { capture: true });
    window.removeEventListener("mousedown", down, { capture: true });
    document.getElementById(LAYER_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    delete window.__apRemoveIsolatedCursor;
  };
})();`;

async function cleanupOverlay(session) {
  const { client, newDocScriptId, isExtensionTab, showCursor, extensionFn, tabId, instanceId, agentId } = session;
  if (newDocScriptId) {
    await client.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: newDocScriptId }).catch(() => {});
  }
  if (isExtensionTab) {
    let extCleared = false;
    if (typeof extensionFn === "function" && tabId) {
      extCleared = await extensionFn("page.setCaptureOverlay", {
        tabId,
        scope: "screencast",
        active: false,
        instanceId,
        agentId
      }).then(() => true, () => false);
    }
    if (!extCleared) {
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const r = document.documentElement;
          if (!r) return;
          r.removeAttribute("data-ap-hide-border");
          r.removeAttribute("data-ap-hide-cursor");
          r.removeAttribute("data-ap-hide-cursor-coords");
        })()`
      }).catch(() => {});
    }
  } else if (showCursor) {
    await client.send("Runtime.evaluate", {
      expression: "window.__apRemoveIsolatedCursor?.()"
    }).catch(() => {});
  }
}

async function finishRecording(session) {
  const { client, stream, file } = session;
  try {
    await client.send("Page.stopScreenRecording");
    let eof = false;
    let bytes = 0;
    while (!eof) {
      const chunk = await client.send("IO.read", { handle: stream });
      eof = Boolean(chunk.eof);
      if (!chunk.data) continue;
      const data = Buffer.from(chunk.data, chunk.base64Encoded ? "base64" : "utf8");
      await file.write(data);
      bytes += data.length;
    }
    return bytes;
  } finally {
    await cleanupOverlay(session);
    await client.send("IO.close", { handle: stream }).catch(() => {});
    await file.close().catch(() => {});
  }
}

export async function screencast(target, key, options = {}, extensionFn = null) {
  const page = target?.page || target;
  const isExtensionTab = Boolean(target?.transport);
  const tabId = target?.tabId;
  const action = options.action || "start";
  if (action === "start") {
    if (recordings.has(key)) throw new Error("A recording is already running on this tab");
    const fps = Number(options.fps ?? 20);
    if (!Number.isFinite(fps) || fps < 1 || fps > 60) throw new Error("fps must be between 1 and 60");
    const showCursor = Boolean(options.showCursor);
    const filePath = await outputPath(options.filePath || options.path, ".mp4", "recording");
    const file = await fs.open(filePath, "wx", 0o600);
    const client = recordingClient(page);
    let newDocScript = null;
    try {
      if (isExtensionTab) {
        if (typeof extensionFn === "function" && tabId) {
          await extensionFn("page.setCaptureOverlay", {
            tabId,
            scope: "screencast",
            active: true,
            hideBorder: true,
            hideCursor: !showCursor,
            hideCursorCoords: showCursor,
            forceShowCursor: showCursor,
            instanceId: options.instanceId,
            agentId: options.agentId
          }).catch(() => {});
        }
        const extScript = buildExtensionOverlayScript(showCursor);
        newDocScript = await client.send("Page.addScriptToEvaluateOnNewDocument", { source: extScript }).catch(() => null);
        await client.send("Runtime.evaluate", { expression: extScript }).catch(() => {});
        await new Promise((r) => setTimeout(r, 25));
      } else if (showCursor) {
        newDocScript = await client.send("Page.addScriptToEvaluateOnNewDocument", { source: ISOLATED_CURSOR_SCRIPT }).catch(() => null);
        await client.send("Runtime.evaluate", { expression: ISOLATED_CURSOR_SCRIPT }).catch(() => {});
      }

      const result = await client.send("Page.startScreenRecording", {
        frameRate: fps,
        ...(Number.isFinite(Number(options.maxWidth)) ? { maxWidth: Math.round(Number(options.maxWidth)) } : {}),
        ...(Number.isFinite(Number(options.maxHeight)) ? { maxHeight: Math.round(Number(options.maxHeight)) } : {})
      });
      if (!result?.stream) throw new Error("Chrome did not return a screen recording stream");
      recordings.set(key, {
        client,
        stream: result.stream,
        file,
        filePath,
        started: Date.now(),
        showCursor,
        isExtensionTab,
        tabId,
        instanceId: options.instanceId,
        agentId: options.agentId,
        extensionFn,
        newDocScriptId: newDocScript?.identifier || null
      });
      return { success: true, action, path: filePath, fps, format: "mp4", encoder: "chrome", showCursor };
    } catch (error) {
      await cleanupOverlay({
        client,
        newDocScriptId: newDocScript?.identifier || null,
        isExtensionTab,
        showCursor,
        extensionFn,
        tabId,
        instanceId: options.instanceId,
        agentId: options.agentId
      });
      await file.close().catch(() => {});
      await fs.unlink(filePath).catch(() => {});
      if (/startScreenRecording.*(wasn't found|not found|not supported)/i.test(error.message)) throw new Error("Video recording requires an up-to-date Chrome with Page.startScreenRecording support; the Chrome encoder is used directly, with no FFmpeg installation");
      throw error;
    }
  }
  if (action !== "stop") throw new Error("Screencast action must be start or stop");
  const session = recordings.get(key);
  if (!session) throw new Error("No recording is running on this tab");
  try {
    const bytes = await finishRecording(session);
    return { success: true, action, path: session.filePath, bytes, durationMs: Date.now() - session.started, format: "mp4" };
  } finally { recordings.delete(key); }
}
export async function stopAllRecordings() {
  await Promise.all([...recordings.values()].map(session => finishRecording(session).catch(() => {})));
  recordings.clear();
}
