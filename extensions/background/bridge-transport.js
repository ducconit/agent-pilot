/**
 * Agent Pilot - Hybrid Transport (Native Messaging IPC primary + WebSocket fallback)
 *
 * Prefers Chrome Native Messaging (`com.ducconit.agent_pilot`) over a shared Unix
 * domain socket for zero-TCP-port, zero-systemd, multi-session operation. Falls
 * back transparently to ws://127.0.0.1:<port> when running headless E2E tests,
 * custom ports, API-key bridges, or when the native host is not registered.
 */

import {
  BRIDGE,
  CANONICAL_DEFAULT_PORT,
  DEFAULT_AGENT_PORT,
  EXTENSION_BUILD_ID,
  EXTENSION_VERSION,
  LIMITS,
  NATIVE_HOST_NAME,
  currentPlatform,
  logDebug,
  platformPromise
} from "./constants.js";

const AGENT_CAPABILITIES = Object.freeze([
  "tabs", "cdp", "cursor", "type", "click", "scroll", "inspector", "eyedropper", "screenshot",
  "batch", "devtools", "devtools.css", "devtools.audit", "devtools.metrics", "devtools.heap",
  "extensions", "network", "console", "performance"
]);

const NATIVE_ACK_TIMEOUT_MS = 4000;
const NATIVE_UNAVAILABLE_COOLDOWN_MS = 60000;
const NATIVE_UNAVAILABLE_SHORT_COOLDOWN_MS = 10000;
const NATIVE_CHUNK_TTL_MS = 30000;
const NATIVE_CHUNK_MAX_BYTES = 48 * 1024 * 1024;
const NATIVE_CHUNK_MAX_TOTAL = 256;
const NATIVE_CHUNK_MAX_IN_FLIGHT = 8;

function decodeBase64Utf8(base64Str) {
  const binary = atob(base64Str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

export function initializeTransport(client, broadcastFn) {
  client.port = DEFAULT_AGENT_PORT;
  client.ws = null;
  client.nativePort = null;
  client.nativeAckTimer = null;
  client.nativeHandshakeAcked = false;
  client.nativeUnavailableUntil = 0;
  client.nativeChunks = new Map();
  client.droppedNativeChunkIds = new Set();
  client.nativeChunkEvictTimer = null;
  client.pendingBridgeRequests = new Map();
  client.nativeFeedbackSeq = 0;
  client._dirtyConfigKeys = new Set();
  client.transport = "disconnected";
  client.transportPreference = "auto";
  client.socketPath = "";
  client.connected = false;
  client.reconnectTimer = null;
  client.reconnectDelay = BRIDGE.RECONNECT_BASE_MS;
  client.maxReconnectDelay = BRIDGE.RECONNECT_MAX_MS;
  client.enabled = true;
  client.lastAgentTabId = null;
  client.agentLastTabIds = new Map();
  client.tabOwners = new Map();
  client.ownershipHydrated = false;
  client.ownershipHydrationPromise = null;
  client.apiKey = "";
  client.broadcastFn = broadcastFn;
  client.outboundQueue = [];
  client.maxQueueSize = LIMITS.OUTBOUND_QUEUE_MAX;

  if (chrome.windows && chrome.windows.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener((windowId) => {
      if (windowId === chrome.windows.WINDOW_ID_NONE) return;
      if (client.connected) {
        chrome.tabs.query({ active: true, windowId }, (tabs) => {
          if (chrome.runtime?.lastError) return;
          const tab = tabs && tabs[0];
          client.send({
            type: "WINDOW_FOCUS",
            windowId,
            activeTabTitle: tab?.title || "",
            activeTabUrl: tab?.url || ""
          });
        });
      }
    });
  }

  if (chrome.storage && chrome.storage.local) {
    client.configLoaded = new Promise((resolve) => {
      try {
        chrome.storage.local.get(
          ["agent_port", "agent_bridge_enabled", "agent_bridge_api_key", "agent_bridge_transport"],
          (res) => {
            const dirty = client._dirtyConfigKeys || new Set();
            if (!dirty.has("port") && res?.agent_port) client.port = Number(res.agent_port) || DEFAULT_AGENT_PORT;
            if (!dirty.has("enabled") && res?.agent_bridge_enabled !== undefined) client.enabled = !!res.agent_bridge_enabled;
            if (!dirty.has("apiKey") && typeof res?.agent_bridge_api_key === "string") client.apiKey = res.agent_bridge_api_key.trim();
            if (!dirty.has("transport") && (res?.agent_bridge_transport === "ws" || res?.agent_bridge_transport === "native" || res?.agent_bridge_transport === "auto")) {
              client.transportPreference = res.agent_bridge_transport;
            }
            resolve();
            if (client.enabled) client.connect();
            else client.disconnect();
          }
        );
      } catch (_) {
        resolve();
      }
    });
  } else {
    client.configLoaded = Promise.resolve();
    client.connect();
  }
  client.ensureOwnershipHydrated?.();
}

export const transportMethods = {
  setBroadcastFn(fn) {
    this.broadcastFn = fn;
  },

  getStatus() {
    const isNative = this.transport === "native";
    return {
      connected: this.connected,
      transport: this.transport || "disconnected",
      socketPath: this.socketPath || "",
      port: this.port,
      enabled: this.enabled,
      authConfigured: Boolean(this.apiKey),
      url: isNative && this.socketPath ? `unix://${this.socketPath}` : `ws://127.0.0.1:${this.port}`
    };
  },

  setPort(newPort) {
    const p = Number(newPort);
    if (p > 0 && p < 65536) {
      this._dirtyConfigKeys?.add("port");
      this.port = p;
      this.reconnectDelay = BRIDGE.RECONNECT_BASE_MS;
      if (p === CANONICAL_DEFAULT_PORT) {
        this.nativeUnavailableUntil = 0;
      }
      if (chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ agent_port: this.port });
      }
      this.reconnect();
    }
  },

  setApiKey(value) {
    this._dirtyConfigKeys?.add("apiKey");
    this.apiKey = typeof value === "string" ? value.trim() : "";
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ agent_bridge_api_key: this.apiKey });
    }
    this.reconnect();
  },

  setEnabled(enabled) {
    this._dirtyConfigKeys?.add("enabled");
    this.enabled = !!enabled;
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ agent_bridge_enabled: this.enabled });
    }
    if (this.enabled) this.connect();
    else this.disconnect();
  },

  shouldTryNative() {
    if (typeof chrome === "undefined" || typeof chrome.runtime?.connectNative !== "function") {
      return false;
    }
    if (this.transportPreference === "ws") return false;
    if (this.port !== CANONICAL_DEFAULT_PORT) return false;
    if (this.apiKey) return false;
    return Date.now() >= (this.nativeUnavailableUntil || 0);
  },

  buildHandshakeFrame(transportKind = "ws") {
    const ua = typeof navigator !== "undefined" ? (navigator.userAgent || "") : "";
    const browserName = ua.includes("Edg/") ? "Microsoft Edge"
      : ua.includes("Brave") ? "Brave"
      : ua.includes("Chrome") ? "Google Chrome"
      : "Chromium";
    return {
      type: "HANDSHAKE",
      version: EXTENSION_VERSION,
      agent: "AgentPilot-Extension",
      ...(this.apiKey ? { apiKey: this.apiKey } : {}),
      capabilities: AGENT_CAPABILITIES,
      details: {
        browser: browserName,
        os: currentPlatform,
        extensionId: (typeof chrome !== "undefined" && chrome.runtime?.id) || "",
        extensionVersion: EXTENSION_VERSION,
        extensionBuildId: EXTENSION_BUILD_ID,
        bridgePort: this.port,
        transport: transportKind,
        windowCount: 1,
        activeTabTitle: "Active Tab",
        activeTabUrl: "",
        capabilities: AGENT_CAPABILITIES
      }
    };
  },

  sendInitialWindowFocus(isStillActive) {
    Promise.resolve(platformPromise).then(() => {
      if (!isStillActive()) return;
      if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
        chrome.tabs.query({ active: true, lastFocusedWindow: true }, (activeTabs) => {
          if (!isStillActive()) return;
          const currentTab = activeTabs && activeTabs[0];
          if (typeof chrome !== "undefined" && chrome.windows && chrome.windows.getAll) {
            chrome.windows.getAll((windows) => {
              if (!isStillActive()) return;
              this.send({
                type: "WINDOW_FOCUS",
                activeTabTitle: currentTab?.title || "Active Tab",
                activeTabUrl: currentTab?.url || "",
                windowCount: windows ? windows.length : 1
              });
            });
          }
        });
      }
    });
  },

  clearNativeAckTimer() {
    if (this.nativeAckTimer) {
      clearTimeout(this.nativeAckTimer);
      this.nativeAckTimer = null;
    }
  },

  rejectPendingBridgeRequests(errMessage) {
    if (!(this.pendingBridgeRequests instanceof Map) || this.pendingBridgeRequests.size === 0) return;
    for (const [, pending] of this.pendingBridgeRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error(errMessage));
    }
    this.pendingBridgeRequests.clear();
  },

  clearNativeChunkState() {
    if (this.nativeChunkEvictTimer) {
      clearTimeout(this.nativeChunkEvictTimer);
      this.nativeChunkEvictTimer = null;
    }
    this.nativeChunks?.clear();
    this.droppedNativeChunkIds?.clear();
  },

  scheduleNativeChunkEviction() {
    if (this.nativeChunkEvictTimer || !this.nativeChunks?.size) return;
    this.nativeChunkEvictTimer = setTimeout(() => {
      this.nativeChunkEvictTimer = null;
      this.evictStaleNativeChunks();
      if (this.nativeChunks?.size) {
        this.scheduleNativeChunkEviction();
      }
    }, NATIVE_CHUNK_TTL_MS);
  },

  evictStaleNativeChunks() {
    if (!(this.nativeChunks instanceof Map) || this.nativeChunks.size === 0) return;
    const now = Date.now();
    for (const [id, entry] of this.nativeChunks) {
      if (now - entry.createdAt > NATIVE_CHUNK_TTL_MS) {
        this.nativeChunks.delete(id);
      }
    }
  },

  markNativeChunkDropped(chunkId) {
    if (!this.droppedNativeChunkIds) this.droppedNativeChunkIds = new Set();
    if (this.droppedNativeChunkIds.size > 64) {
      this.droppedNativeChunkIds.clear();
    }
    this.droppedNativeChunkIds.add(chunkId);
  },

  handleNativeChunk(msg) {
    const chunkId = typeof msg?.chunkId === "string" ? msg.chunkId : "";
    const index = Number(msg?.index);
    const total = Number(msg?.total);
    const data = typeof msg?.data === "string" ? msg.data : "";
    if (!chunkId || !Number.isInteger(total) || total <= 0 || total > NATIVE_CHUNK_MAX_TOTAL || !Number.isInteger(index) || index < 0 || index >= total) {
      return null;
    }
    if (this.droppedNativeChunkIds?.has(chunkId)) {
      return null;
    }
    this.evictStaleNativeChunks();
    let entry = this.nativeChunks.get(chunkId);
    if (!entry) {
      if (this.nativeChunks.size >= NATIVE_CHUNK_MAX_IN_FLIGHT) {
        const oldestKey = this.nativeChunks.keys().next().value;
        this.nativeChunks.delete(oldestKey);
        this.markNativeChunkDropped(oldestKey);
      }
      entry = {
        parts: new Array(total),
        received: 0,
        total,
        totalBytes: 0,
        createdAt: Date.now()
      };
      this.nativeChunks.set(chunkId, entry);
      this.scheduleNativeChunkEviction();
    }
    if (entry.total !== total) {
      this.nativeChunks.delete(chunkId);
      this.markNativeChunkDropped(chunkId);
      return null;
    }
    if (entry.parts[index] === undefined) {
      entry.parts[index] = data;
      entry.received += 1;
      entry.totalBytes += data.length;
      if (entry.totalBytes > NATIVE_CHUNK_MAX_BYTES) {
        this.nativeChunks.delete(chunkId);
        this.markNativeChunkDropped(chunkId);
        console.warn("[AgentPilot] Dropped oversized native chunked message:", chunkId);
        return null;
      }
    }
    if (entry.received < entry.total) return null;
    this.nativeChunks.delete(chunkId);
    try {
      const jsonStr = decodeBase64Utf8(entry.parts.join(""));
      return JSON.parse(jsonStr);
    } catch (err) {
      console.error("[AgentPilot] Failed to decode native chunked message:", err);
      return null;
    }
  },

  handleInboundBridgeMessage(message) {
    if (!message || typeof message !== "object") return;
    if (
      message.id !== undefined &&
      this.pendingBridgeRequests instanceof Map &&
      this.pendingBridgeRequests.has(message.id)
    ) {
      const pending = this.pendingBridgeRequests.get(message.id);
      this.pendingBridgeRequests.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) {
        pending.reject(new Error(String(message.error)));
      } else {
        pending.resolve(message.result);
      }
      return;
    }
    Promise.resolve(this.handleAgentMessage(message)).catch((err) => {
      console.error("[AgentPilot] Error handling agent message:", err);
    });
  },

  connect() {
    if (!this.enabled) return;
    if (this.nativePort) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.clearReconnect();

    if (this.shouldTryNative()) {
      this.connectNative();
      return;
    }
    this.connectWebSocket();
  },

  connectNative() {
    if (!this.enabled) return;
    this.clearNativeAckTimer();
    if (this.ws) {
      try { this.ws.close(); } catch (err) { logDebug("WS previous connection close error", err); }
      this.ws = null;
    }

    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    } catch (err) {
      logDebug("Native host connectNative unavailable, falling back to WS", err);
      this.nativeUnavailableUntil = Date.now() + NATIVE_UNAVAILABLE_COOLDOWN_MS;
      this.connectWebSocket();
      return;
    }

    this.nativePort = port;
    this.nativeHandshakeAcked = false;

    const fallbackToWS = (reason) => {
      if (this.nativePort !== port) return;
      this.clearNativeAckTimer();
      this.nativePort = null;
      this.nativeHandshakeAcked = false;
      this.clearNativeChunkState();
      this.connected = false;
      this.transport = "disconnected";
      this.socketPath = "";
      try { port.disconnect(); } catch (_) {}
      if (this.transportPreference === "native") {
        logDebug(`Native messaging unavailable (${reason}), retrying native (preference=native)`);
        this.scheduleReconnect();
        return;
      }
      this.nativeUnavailableUntil = Date.now() + NATIVE_UNAVAILABLE_COOLDOWN_MS;
      logDebug(`Native messaging unavailable (${reason}), falling back to WebSocket`);
      this.connectWebSocket();
    };

    this.nativeAckTimer = setTimeout(() => {
      if (this.nativePort === port && !this.nativeHandshakeAcked) {
        fallbackToWS("handshake ack timeout");
      }
    }, NATIVE_ACK_TIMEOUT_MS);

    port.onMessage.addListener((rawMsg) => {
      if (this.nativePort !== port) return;
      let msg = rawMsg;
      if (msg && msg.type === "AP_NATIVE_CHUNK") {
        msg = this.handleNativeChunk(msg);
        if (!msg) return;
      }
      if (msg && msg.type === "HANDSHAKE_ACK") {
        this.clearNativeAckTimer();
        this.nativeHandshakeAcked = true;
        this.connected = true;
        this.transport = "native";
        this.socketPath = typeof msg.socketPath === "string" ? msg.socketPath : "";
        this.reconnectDelay = BRIDGE.RECONNECT_BASE_MS;
        this.broadcastStatus();
        this.sendInitialWindowFocus(() => this.nativePort === port && this.connected);
        this.flushOutboundQueue();
        return;
      }
      this.handleInboundBridgeMessage(msg);
    });

    port.onDisconnect.addListener(() => {
      if (this.nativePort !== port) return;
      const errMsg = chrome.runtime?.lastError?.message || "";
      this.clearNativeAckTimer();
      this.rejectPendingBridgeRequests(`native host disconnected${errMsg ? `: ${errMsg}` : ""}`);
      if (!this.nativeHandshakeAcked) {
        fallbackToWS(errMsg || "disconnected before handshake ack");
        return;
      }
      this.nativePort = null;
      this.nativeHandshakeAcked = false;
      this.clearNativeChunkState();
      this.outboundQueue = [];
      this.connected = false;
      this.transport = "disconnected";
      this.socketPath = "";
      this.broadcastStatus();
      this.scheduleReconnect();
    });

    try {
      port.postMessage(this.buildHandshakeFrame("native"));
    } catch (err) {
      fallbackToWS(err?.message || "postMessage handshake failed");
    }
  },

  connectWebSocket() {
    if (!this.enabled) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.clearReconnect();
    if (this.ws) {
      try { this.ws.close(); } catch (err) { logDebug("WS previous connection close error", err); }
      this.ws = null;
    }

    const url = `ws://127.0.0.1:${this.port}`;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        if (typeof WebSocket !== "undefined" && ws.readyState !== undefined && ws.readyState !== WebSocket.OPEN) return;

        // Send HANDSHAKE synchronously as Frame #1 BEFORE marking connected or
        // broadcasting status so API-key-protected bridges never reject an
        // earlier telemetry frame or lose a race while awaiting platform info.
        const handshakeFrame = this.buildHandshakeFrame("ws");
        if (typeof ws.send === "function") {
          try {
            ws.send(JSON.stringify(handshakeFrame));
          } catch (e) {
            logDebug("WS handshake send error", e);
            return;
          }
        }

        this.connected = true;
        this.transport = "ws";
        this.socketPath = "";
        this.reconnectDelay = BRIDGE.RECONNECT_BASE_MS;
        this.broadcastStatus();
        this.sendInitialWindowFocus(() => this.ws === ws && this.connected);
        this.flushOutboundQueue();
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          this.handleInboundBridgeMessage(message);
        } catch (err) {
          console.error("[AgentPilot] Error handling agent message:", err);
        }
      };

      ws.onerror = () => {};
      ws.onclose = (ev) => {
        if (this.ws === ws) {
          this.ws = null;
          const wasConnected = this.connected;
          this.connected = false;
          this.outboundQueue = [];
          if (this.transport === "ws") this.transport = "disconnected";
          if (ev && ev.code === 1008) {
            // Policy violation (invalid API key): back off immediately to avoid 2s storm.
            this.reconnectDelay = this.maxReconnectDelay;
          } else if (!wasConnected && this.transportPreference === "auto" && this.nativeUnavailableUntil > Date.now() + NATIVE_UNAVAILABLE_SHORT_COOLDOWN_MS) {
            // If WS fallback also failed, shorten the native lockout so recovery stays snappy.
            this.nativeUnavailableUntil = Date.now() + NATIVE_UNAVAILABLE_SHORT_COOLDOWN_MS;
          }
          this.broadcastStatus();
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      this.ws = null;
      this.connected = false;
      this.transport = "disconnected";
      this.broadcastStatus();
      this.scheduleReconnect();
    }
  },

  disconnect() {
    this.clearReconnect();
    this.clearNativeAckTimer();
    this.rejectPendingBridgeRequests("bridge disconnected");
    let changed = false;
    if (this.nativePort) {
      const port = this.nativePort;
      this.nativePort = null;
      this.nativeHandshakeAcked = false;
      this.clearNativeChunkState();
      try { port.disconnect(); } catch (err) { logDebug("Native port disconnect error", err); }
      changed = true;
    }
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      try { socket.close(); } catch (err) { logDebug("WS socket close error", err); }
      changed = true;
    }
    // Drop queued RPC replies across transport resets so a stale {id: 1} reply
    // can never corrupt a brand-new command after bridge restart.
    if (Array.isArray(this.outboundQueue) && this.outboundQueue.length > 0) {
      this.outboundQueue = [];
    }
    if (changed || this.connected || this.transport !== "disconnected") {
      this.connected = false;
      this.transport = "disconnected";
      this.socketPath = "";
      this.broadcastStatus();
    }
  },

  reconnect() {
    this.nativeUnavailableUntil = 0;
    this.disconnect();
    this.connect();
  },

  scheduleReconnect() {
    if (!this.enabled || this.reconnectTimer) return;
    const jitter = Math.floor(this.reconnectDelay * BRIDGE.RECONNECT_JITTER_RATIO * Math.random());
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, this.maxReconnectDelay);
      this.connect();
    }, this.reconnectDelay + jitter);
  },

  requestReconnect() {
    if (!this.enabled || this.connected || this.nativePort) return;
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;
    if (this.reconnectTimer) return;
    if (this.configLoaded && typeof this.configLoaded.then === "function") {
      this.configLoaded.then(() => {
        if (!this.enabled || this.connected || this.nativePort) return;
        if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;
        if (this.reconnectTimer) return;
        this.connect();
      });
      return;
    }
    this.connect();
  },

  clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  },

  sendNativeFeedback(type, payload, timeoutMs = 5000) {
    if (!this.connected || this.transport !== "native" || !this.nativePort) {
      return Promise.reject(new Error("Native messaging transport is not connected"));
    }
    const seq = (this.nativeFeedbackSeq || 0) + 1;
    this.nativeFeedbackSeq = seq;
    const id = `fb_${seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingBridgeRequests.delete(id);
        reject(new Error("Native feedback request timed out"));
      }, timeoutMs);
      this.pendingBridgeRequests.set(id, { resolve, reject, timer });
      try {
        this.nativePort.postMessage({ id, type, payload });
      } catch (err) {
        clearTimeout(timer);
        this.pendingBridgeRequests.delete(id);
        reject(err);
      }
    });
  },

  trySend(data) {
    if (!this.connected) return false;
    if (this.transport === "native" && this.nativePort) {
      try {
        this.nativePort.postMessage(data);
        return true;
      } catch (e) {
        console.warn("[AgentPilot] Failed to send over native messaging:", e);
        return false;
      }
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(data));
      return true;
    } catch (e) {
      console.warn("[AgentPilot] Failed to send over websocket:", e);
      return false;
    }
  },

  send(data) {
    if (this.trySend(data)) return;

    // Only queue while disconnected/reconnecting; if the transport is open, a
    // failed send is a poison-pill serialization/size error — dropping it keeps
    // subsequent frames from wedging forever behind it.
    if (!this.enabled || this.connected) return;
    if (!Array.isArray(this.outboundQueue)) this.outboundQueue = [];
    const maxQueue = this.maxQueueSize || LIMITS.OUTBOUND_QUEUE_MAX;
    if (this.outboundQueue.length >= maxQueue) {
      this.outboundQueue.shift();
      console.warn("[AgentPilot] Outbound queue full; dropped oldest message");
    }
    this.outboundQueue.push(data);
  },

  flushOutboundQueue() {
    if (!Array.isArray(this.outboundQueue) || !this.outboundQueue.length) return;
    const queued = this.outboundQueue;
    this.outboundQueue = [];
    for (let index = 0; index < queued.length; index++) {
      // If the socket closes between two frames, preserve the failed frame and
      // every remaining frame in order for the next reconnect.
      if (!this.trySend(queued[index])) {
        this.outboundQueue = queued.slice(index);
        return;
      }
    }
  },

  broadcastStatus() {
    if (typeof this.broadcastFn === "function") {
      this.broadcastFn({ type: "AGENT_BRIDGE_STATUS_CHANGED", status: this.getStatus() });
    }
  }
};

export function installTransportMethods(ClientClass) {
  Object.assign(ClientClass.prototype, transportMethods);
}
