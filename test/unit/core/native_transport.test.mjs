import test from "node:test";
import assert from "node:assert/strict";
import { AgentBridgeClient } from "../../../extensions/background/bridge-client.js";
import { CANONICAL_DEFAULT_PORT, NATIVE_HOST_NAME } from "../../../extensions/background/constants.js";
import { saveFeedbackInbox, pushFeedbackLive } from "../../../extensions/background/feedback-client.js";

function setupChromeMock({ connectNativeImpl, lastErrorRef } = {}) {
  const prevChrome = globalThis.chrome;
  const prevWS = globalThis.WebSocket;
  const prevFetch = globalThis.fetch;

  const wsInstances = [];
  class FakeWebSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    constructor(url) {
      this.url = url;
      this.readyState = FakeWebSocket.OPEN;
      this.sent = [];
      wsInstances.push(this);
      queueMicrotask(() => {
        if (this.onopen) this.onopen();
      });
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
      if (this.onclose) this.onclose();
    }
  }

  globalThis.WebSocket = FakeWebSocket;
  globalThis.chrome = {
    runtime: {
      id: "afeanpemgamjilclibalhaancbkcpgin",
      getManifest: () => ({ version: "2.0.0", version_name: "2.0.0" }),
      get lastError() {
        return lastErrorRef?.value || null;
      },
      connectNative: connectNativeImpl
    },
    storage: {
      local: {
        get: (_keys, cb) => cb({}),
        set: (_obj, cb) => cb && cb()
      },
      session: {
        get: (_keys, cb) => cb && cb({}),
        set: (_obj, cb) => cb && cb()
      }
    },
    windows: {
      WINDOW_ID_NONE: -1,
      onFocusChanged: { addListener: () => {} },
      getAll: (cb) => cb([{ id: 1 }])
    },
    tabs: {
      query: (_q, cb) => cb([])
    }
  };

  return {
    wsInstances,
    restore: () => {
      globalThis.chrome = prevChrome;
      globalThis.WebSocket = prevWS;
      globalThis.fetch = prevFetch;
    }
  };
}

function createFakeNativePort() {
  const messageListeners = [];
  const disconnectListeners = [];
  const posted = [];
  let disconnected = false;
  return {
    posted,
    get disconnected() { return disconnected; },
    onMessage: { addListener: (fn) => messageListeners.push(fn) },
    onDisconnect: { addListener: (fn) => disconnectListeners.push(fn) },
    postMessage: (msg) => posted.push(msg),
    disconnect: () => {
      disconnected = true;
    },
    emitMessage: (msg) => {
      for (const fn of messageListeners) fn(msg);
    },
    emitDisconnect: () => {
      disconnected = true;
      for (const fn of disconnectListeners) fn();
    }
  };
}

test("native transport connects, acks, and reassembles UTF-8 chunks", async () => {
  let activePort = null;
  let requestedHost = "";
  const mock = setupChromeMock({
    connectNativeImpl: (name) => {
      requestedHost = name;
      activePort = createFakeNativePort();
      return activePort;
    }
  });
  try {
    const events = [];
    const client = new AgentBridgeClient((ev) => events.push(ev));
    await client.configLoaded;

    assert.equal(requestedHost, NATIVE_HOST_NAME);
    assert.ok(activePort);
    assert.equal(activePort.posted[0].type, "HANDSHAKE");
    assert.equal(activePort.posted[0].details.transport, "native");
    assert.equal(mock.wsInstances.length, 0);

    activePort.emitMessage({
      type: "HANDSHAKE_ACK",
      transport: "native",
      role: "master",
      socketPath: "/home/test/.agent-pilot/bridge.sock"
    });

    assert.equal(client.connected, true);
    assert.equal(client.transport, "native");
    assert.equal(client.getStatus().url, "unix:///home/test/.agent-pilot/bridge.sock");

    // Send a chunked command containing UTF-8 Vietnamese characters
    const payload = JSON.stringify({ id: 99, method: "ping", params: { note: "Rắn săn mồi 🐍" } });
    const b64 = Buffer.from(payload, "utf8").toString("base64");
    const mid = Math.floor(b64.length / 2);

    activePort.emitMessage({ type: "AP_NATIVE_CHUNK", chunkId: "c1", index: 0, total: 2, data: b64.slice(0, mid) });
    activePort.emitMessage({ type: "AP_NATIVE_CHUNK", chunkId: "c1", index: 1, total: 2, data: b64.slice(mid) });

    await new Promise((r) => setTimeout(r, 20));
    const reply = activePort.posted.find((m) => m.id === 99);
    assert.ok(reply, "expected ping reply over native port");
    assert.equal(reply.result.pong, true);

    client.disconnect();
  } finally {
    mock.restore();
  }
});

test("native disconnect before handshake ack immediately falls back to WebSocket", async () => {
  const lastErrorRef = { value: null };
  let activePort = null;
  const mock = setupChromeMock({
    lastErrorRef,
    connectNativeImpl: () => {
      activePort = createFakeNativePort();
      return activePort;
    }
  });
  try {
    const client = new AgentBridgeClient(() => {});
    await client.configLoaded;

    lastErrorRef.value = { message: "Specified native messaging host not found." };
    activePort.emitDisconnect();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(mock.wsInstances.length, 1);
    assert.equal(mock.wsInstances[0].url, `ws://127.0.0.1:${CANONICAL_DEFAULT_PORT}`);
    assert.equal(client.transport, "ws");
    assert.equal(client.connected, true);

    client.disconnect();
  } finally {
    mock.restore();
  }
});

test("custom bridge port bypasses native messaging and connects via WebSocket", async () => {
  let nativeCalls = 0;
  const mock = setupChromeMock({
    connectNativeImpl: () => {
      nativeCalls += 1;
      return createFakeNativePort();
    }
  });
  try {
    const client = new AgentBridgeClient(() => {});
    await client.configLoaded;
    client.setPort(58799);
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(client.transport, "ws");
    assert.equal(mock.wsInstances.at(-1).url, "ws://127.0.0.1:58799");
    client.disconnect();
    // Fresh reconnect on custom port must not invoke native messaging
    nativeCalls = 0;
    client.connect();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(nativeCalls, 0);
    client.disconnect();
  } finally {
    mock.restore();
  }
});

test("feedback-client uses native IPC without HTTP fetch when transport=native", async () => {
  let activePort = null;
  let fetchCalled = false;
  const mock = setupChromeMock({
    connectNativeImpl: () => {
      activePort = createFakeNativePort();
      return activePort;
    }
  });
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("should not call fetch");
  };
  try {
    const client = new AgentBridgeClient(() => {});
    await client.configLoaded;
    activePort.emitMessage({ type: "HANDSHAKE_ACK", socketPath: "/tmp/ap.sock" });

    const origPost = activePort.postMessage;
    activePort.postMessage = (msg) => {
      origPost(msg);
      if (msg.type === "FEEDBACK_SAVE" || msg.type === "FEEDBACK_SUBMISSION") {
        queueMicrotask(() => {
          activePort.emitMessage({ id: msg.id, result: { success: true, sessionId: "s_123" } });
        });
      }
    };

    const saved = await saveFeedbackInbox(client, { items: [], timestamp: 123 });
    assert.equal(saved.success, true);
    assert.equal(saved.channel, "native_ipc");
    assert.equal(saved.sessionId, "s_123");

    const pushed = await pushFeedbackLive(client, { items: [], timestamp: 124 });
    assert.equal(pushed.success, true);
    assert.equal(pushed.channel, "native_ipc");
    assert.equal(fetchCalled, false);

    client.disconnect();
  } finally {
    mock.restore();
  }
});
