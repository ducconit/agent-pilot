import assert from "node:assert/strict";

console.log("==================================================================");
console.log("🧪 KIỂM THỬ: TAB LIFECYCLE (UNGROUP-ON-CLOSE, NO FOCUS, AUTO-REUSE)");
console.log("==================================================================");

function setupChromeMock({ tabs = [], groups = [], activeOverrideOnCreate = false } = {}) {
  const events = [];
  const tabMap = new Map(tabs.map((t) => [t.id, { ...t }]));
  const groupMap = new Map(groups.map((g) => [g.id, { ...g }]));
  let nextTabId = 500;
  let nextGroupId = 90;

  globalThis.chrome = {
    runtime: { lastError: null, id: "mock-ext" },
    action: {
      setBadgeText: async () => {},
      setBadgeBackgroundColor: async () => {},
      setTitle: async () => {}
    },
    debugger: {
      attach: (_t, _v, cb) => cb(),
      detach: (_t, cb) => cb(),
      sendCommand: (_t, _m, _p, cb) => cb({})
    },
    tabGroups: {
      TAB_GROUP_ID_NONE: -1,
      query: async (q = {}) => {
        const list = Array.from(groupMap.values());
        return q.windowId !== undefined ? list.filter((g) => g.windowId === q.windowId) : list;
      },
      get: async (id) => {
        const g = groupMap.get(id);
        if (!g) throw new Error(`No group ${id}`);
        return { ...g };
      },
      update: async (id, props) => {
        const g = groupMap.get(id) || { id };
        Object.assign(g, props);
        groupMap.set(id, g);
        return { ...g };
      }
    },
    tabs: {
      onUpdated: { addListener: () => {}, removeListener: () => {} },
      onRemoved: { addListener: () => {}, removeListener: () => {} },
      get: async (id) => {
        const t = tabMap.get(id);
        if (!t) throw new Error(`No tab ${id}`);
        return { ...t };
      },
      query: (q, cb) => {
        let list = Array.from(tabMap.values());
        if (q.active !== undefined) list = list.filter((t) => Boolean(t.active) === q.active);
        if (q.windowId !== undefined) list = list.filter((t) => t.windowId === q.windowId);
        if (q.lastFocusedWindow) list = list.filter((t) => t.windowId === 1);
        const res = list.map((t) => ({ ...t }));
        if (typeof cb === "function") {
          cb(res);
          return undefined;
        }
        return Promise.resolve(res);
      },
      create: (opts, cb) => {
        const id = nextTabId++;
        const tab = {
          id,
          url: opts.url,
          status: "complete",
          windowId: 1,
          groupId: -1,
          active: Boolean(opts.active || activeOverrideOnCreate)
        };
        if (tab.active) {
          for (const t of tabMap.values()) {
            if (t.windowId === tab.windowId) t.active = false;
          }
        }
        tabMap.set(id, tab);
        events.push({ op: "create", id, url: opts.url, active: Boolean(opts.active) });
        if (typeof cb === "function") cb({ ...tab });
        return Promise.resolve({ ...tab });
      },
      update: (id, props, cb) => {
        const t = tabMap.get(id);
        if (!t) {
          const err = new Error(`No tab ${id}`);
          if (typeof cb === "function") {
            globalThis.chrome.runtime.lastError = err;
            cb(undefined);
            globalThis.chrome.runtime.lastError = null;
            return undefined;
          }
          return Promise.reject(err);
        }
        if (props.active === true) {
          for (const other of tabMap.values()) {
            if (other.windowId === t.windowId) other.active = false;
          }
        }
        Object.assign(t, props);
        events.push({ op: "update", id, props: { ...props } });
        if (typeof cb === "function") cb({ ...t });
        return Promise.resolve({ ...t });
      },
      group: async ({ tabIds, groupId }) => {
        const gid = groupId || nextGroupId++;
        const firstTab = tabMap.get(tabIds[0]);
        if (!groupMap.has(gid)) {
          groupMap.set(gid, { id: gid, windowId: firstTab?.windowId || 1, title: "", color: "grey" });
        }
        for (const tid of tabIds) {
          const t = tabMap.get(tid);
          if (t) t.groupId = gid;
        }
        events.push({ op: "group", tabIds: [...tabIds], groupId: gid });
        return gid;
      },
      ungroup: async (tabId) => {
        const ids = Array.isArray(tabId) ? tabId : [tabId];
        for (const id of ids) {
          const t = tabMap.get(id);
          if (t) t.groupId = -1;
        }
        events.push({ op: "ungroup", tabId });
      },
      remove: (tabId, cb) => {
        tabMap.delete(tabId);
        events.push({ op: "remove", tabId });
        if (typeof cb === "function") cb();
        return Promise.resolve();
      }
    }
  };

  return { events, tabMap, groupMap };
}

const { safelyRemoveTab, getActiveTabId, getTargetTabId, assignTabToAgentGroup } =
  await import("../../../extensions/background/tab-manager.js");
const { tabsHandlers } = await import("../../../extensions/background/agent-handlers/tabs.js");
const { navigationHandlers } = await import("../../../extensions/background/batch-navigation.js");
const { agentControlledTabs, tabLockStates } = await import("../../../extensions/background/constants.js");

function makeClient(tabOwners = new Map()) {
  const client = {
    tabOwners,
    lastAgentTabId: null,
    broadcastFn: null,
    getActiveTabId: () => getActiveTabId(),
    getTargetTabId: (tid, aid, opts) => getTargetTabId(tid, client.lastAgentTabId, { tabOwners: client.tabOwners, agentId: aid, ...opts }),
    assignTabToAgentGroup: (tab, opts) => assignTabToAgentGroup(tab, opts),
    recordAgentTab: (tid, aid, { isOwner = false } = {}) => {
      if (aid && (isOwner || !client.tabOwners.has(tid))) client.tabOwners.set(tid, aid);
      client.lastAgentTabId = tid;
    },
    clearAgentTab: (tid) => {
      client.tabOwners.delete(tid);
      if (client.lastAgentTabId === tid) client.lastAgentTabId = null;
    }
  };
  return client;
}

function invokeHandler(handler, client, params) {
  return new Promise((resolve, reject) => {
    handler(client, params, (res, err) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

let passed = 0;
async function test(name, fn) {
  agentControlledTabs.clear();
  await fn();
  console.log(`✅ PASS: ${name}`);
  passed++;
}

await test("1. safelyRemoveTab ungroups grouped tab before removing, skips ungroup if ungrouped", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 10, url: "https://example.com", groupId: 5, windowId: 1 },
      { id: 11, url: "https://example.com", groupId: -1, windowId: 1 }
    ],
    groups: [{ id: 5, title: "🤖 Agent Pilot", windowId: 1 }]
  });
  await safelyRemoveTab(10);
  await safelyRemoveTab(11);
  assert.deepEqual(
    events.map((e) => `${e.op}:${e.tabId}`),
    ["ungroup:10", "remove:10", "remove:11"]
  );
});

await test("2. tabs.remove and batch close both ungroup before removing", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 20, url: "https://a.test", groupId: 7, windowId: 1 },
      { id: 21, url: "https://b.test", groupId: 7, windowId: 1 }
    ],
    groups: [{ id: 7, title: "🤖 Agent A", windowId: 1 }]
  });
  agentControlledTabs.add(20);
  agentControlledTabs.add(21);
  const client = makeClient(new Map([[20, "a"], [21, "a"]]));
  await invokeHandler(tabsHandlers["tabs.remove"], client, { tabId: 20, agentId: "a" });
  const ctx = { bridgeClient: client, currentTabId: 21, params: { agentId: "a" }, stepResult: {} };
  await navigationHandlers.close(ctx, { tabId: 21, agentId: "a" });
  assert.deepEqual(
    events.map((e) => `${e.op}:${e.tabId}`),
    ["ungroup:20", "remove:20", "ungroup:21", "remove:21"]
  );
});

await test("3. tabs.create with agentId reuses agent's existing tab in background without chrome.tabs.create", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user-typing.test", groupId: -1, windowId: 1, active: true },
      { id: 30, url: "https://first.test", groupId: 8, windowId: 1, active: false }
    ],
    groups: [{ id: 8, title: "🤖 Agent A", windowId: 1 }]
  });
  agentControlledTabs.add(30);
  const client = makeClient(new Map([[30, "agent-a"]]));
  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://second.test",
    agentId: "agent-a",
    waitUntil: false
  });
  assert.equal(res.id, 30);
  assert.equal(res.reused, true);
  assert.equal(events.some((e) => e.op === "create"), false);
  const upd = events.find((e) => e.op === "update" && e.id === 30);
  assert.ok(upd);
  assert.equal(upd.props.url, "https://second.test");
  assert.equal(upd.props.active, undefined);
});

await test("4. tabs.create with agentId + newTab: true opens a new background tab", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user-typing.test", groupId: -1, windowId: 1, active: true },
      { id: 30, url: "https://first.test", groupId: 8, windowId: 1, active: false }
    ],
    groups: [{ id: 8, title: "🤖 Agent A", windowId: 1 }]
  });
  agentControlledTabs.add(30);
  const client = makeClient(new Map([[30, "agent-a"]]));
  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://parallel.test",
    agentId: "agent-a",
    newTab: true,
    waitUntil: false
  });
  assert.notEqual(res.id, 30);
  assert.equal(res.reused, undefined);
  const created = events.find((e) => e.op === "create");
  assert.ok(created);
  assert.equal(created.active, false);
});

await test("5. tabs.create with a different agentId never reuses another agent's tab", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 30, url: "https://a.test", groupId: 8, windowId: 1, active: false }
    ],
    groups: [{ id: 8, title: "🤖 Agent A", windowId: 1 }]
  });
  agentControlledTabs.add(30);
  const client = makeClient(new Map([[30, "agent-a"]]));
  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://b.test",
    agentId: "agent-b",
    waitUntil: false
  });
  assert.notEqual(res.id, 30);
  assert.equal(events.filter((e) => e.op === "create").length, 1);
  assert.equal(client.tabOwners.get(30), "agent-a");
  assert.equal(client.tabOwners.get(res.id), "agent-b");
});

await test("6. tabs.create restores the exact previous active tab in that window if Chrome steals focus", async () => {
  const { tabMap } = setupChromeMock({
    tabs: [
      { id: 100, url: "https://user-work.test", groupId: -1, windowId: 1, active: true },
      { id: 200, url: "https://other-win.test", groupId: -1, windowId: 2, active: true }
    ],
    activeOverrideOnCreate: true
  });
  const client = makeClient();
  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://bg-agent.test",
    agentId: "agent-focus",
    waitUntil: false
  });
  assert.equal(tabMap.get(100).active, true);
  assert.equal(tabMap.get(res.id).active, false);
});

await test("7. tabs.create skips busy tab (autoCount > 0) and opens a new background tab", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 30, url: "https://busy.test", groupId: 8, windowId: 1, active: false }
    ],
    groups: [{ id: 8, title: "🤖 Agent A", windowId: 1 }]
  });
  agentControlledTabs.add(30);
  tabLockStates.set(30, { manualLock: false, autoCount: 1, unlockTimer: null, currentAction: "click", sessionActive: false, sessionName: "" });
  try {
    const client = makeClient(new Map([[30, "agent-a"]]));
    client.lastAgentTabId = 30;
    const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
      url: "https://parallel-busy.test",
      agentId: "agent-a",
      waitUntil: false
    });
    assert.notEqual(res.id, 30);
    assert.equal(res.reused, undefined);
    assert.equal(events.filter((e) => e.op === "create").length, 1);
  } finally {
    tabLockStates.delete(30);
  }
});

await test("8. concurrent assignTabToAgentGroup in same window creates a single group", async () => {
  const { groupMap, tabMap } = setupChromeMock({
    tabs: [
      { id: 41, url: "https://one.test", groupId: -1, windowId: 1 },
      { id: 42, url: "https://two.test", groupId: -1, windowId: 1 },
      { id: 43, url: "https://three.test", groupId: -1, windowId: 1 }
    ]
  });
  await Promise.all([
    assignTabToAgentGroup(41, { agentName: "QA-Parallel", agentColor: "blue" }),
    assignTabToAgentGroup(42, { agentName: "QA-Parallel", agentColor: "blue" }),
    assignTabToAgentGroup(43, { agentName: "QA-Parallel", agentColor: "blue" })
  ]);
  const qaGroups = Array.from(groupMap.values()).filter((g) => g.title === "🤖 QA-Parallel");
  assert.equal(qaGroups.length, 1, `expected 1 group, got ${qaGroups.length}`);
  assert.equal(tabMap.get(41).groupId, qaGroups[0].id);
  assert.equal(tabMap.get(42).groupId, qaGroups[0].id);
  assert.equal(tabMap.get(43).groupId, qaGroups[0].id);
});

await test("9. assignTabToAgentGroup skips redundant chrome.tabs.group when already in target group", async () => {
  const { events } = setupChromeMock({
    tabs: [{ id: 50, url: "https://already.test", groupId: 77, windowId: 1 }],
    groups: [{ id: 77, title: "🤖 QA-Same", color: "green", windowId: 1 }]
  });
  await assignTabToAgentGroup(50, { agentName: "QA-Same", agentColor: "green" });
  assert.equal(events.filter((e) => e.op === "group").length, 0);
});

console.log(`\n🎉 ALL ${passed}/9 TAB LIFECYCLE TESTS PASSED!`);
