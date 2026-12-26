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

const { safelyRemoveTab, getActiveTabId, getTargetTabId, assignTabToAgentGroup, pendingReuseTabIds } =
  await import("../../../extensions/background/tab-manager.js");
const { tabsHandlers } = await import("../../../extensions/background/agent-handlers/tabs.js");
const { navigationHandlers } = await import("../../../extensions/background/batch-navigation.js");
const { agentControlledTabs, attachedTabs, tabLockStates, resolveAgentGroupSpec, AGENT_GROUP_TITLE } = await import("../../../extensions/background/constants.js");

function makeClient(tabOwners = new Map()) {
  const client = {
    tabOwners,
    agentLastTabIds: new Map(),
    lastAgentTabId: null,
    broadcastFn: null,
    getActiveTabId: () => getActiveTabId(),
    getAgentLastTabId: (aid) => (aid ? client.agentLastTabIds.get(aid) || null : client.lastAgentTabId),
    getTargetTabId: (tid, aid, opts) => getTargetTabId(tid, client.getAgentLastTabId(aid), { tabOwners: client.tabOwners, agentId: aid, ...opts }),
    assignTabToAgentGroup: (tab, opts) => assignTabToAgentGroup(tab, opts),
    recordAgentTab: (tid, aid, { isOwner = false, forceOwner = false } = {}) => {
      if (aid) {
        const existingOwner = client.tabOwners.get(tid);
        if (existingOwner && existingOwner !== aid && !forceOwner) return;
        if (forceOwner && existingOwner && existingOwner !== aid && client.agentLastTabIds.get(existingOwner) === tid) {
          client.agentLastTabIds.delete(existingOwner);
        }
        client.agentLastTabIds.set(aid, tid);
        if (isOwner || forceOwner || !existingOwner) client.tabOwners.set(tid, aid);
      }
      client.lastAgentTabId = tid;
    },
    clearAgentTab: (tid) => {
      client.tabOwners.delete(tid);
      for (const [aid, lastTid] of client.agentLastTabIds.entries()) {
        if (lastTid === tid) client.agentLastTabIds.delete(aid);
      }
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

await test("10. same agentId with different agentName never hijacks another group's tab", async () => {
  const { events, tabMap, groupMap } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 60, url: "https://reports.test", groupId: 12, windowId: 1, active: false }
    ],
    groups: [{ id: 12, title: "🤖 QA-Reports", color: "blue", windowId: 1 }]
  });
  agentControlledTabs.add(60);
  const sharedAgentId = "mcp_1465307_1798197686897286223";
  const client = makeClient(new Map([[60, sharedAgentId]]));
  client.agentLastTabIds.set(sharedAgentId, 60);
  client.lastAgentTabId = 60;

  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://sales.test",
    agentId: sharedAgentId,
    agentName: "QA-Sales",
    agentColor: "purple",
    waitUntil: false
  });
  assert.notEqual(res.id, 60);
  assert.equal(res.reused, undefined);
  assert.equal(events.filter((e) => e.op === "create").length, 1);
  assert.equal(groupMap.get(tabMap.get(60).groupId).title, "🤖 QA-Reports");
  assert.equal(groupMap.get(tabMap.get(res.id).groupId).title, "🤖 QA-Sales");
});

await test("11. concurrent sessions in same named group never hijack each other's live tab", async () => {
  const { events, tabMap, groupMap } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 70, url: "https://ops-old.test", groupId: 15, windowId: 1, active: false }
    ],
    groups: [{ id: 15, title: "🤖 QA-Ops", color: "green", windowId: 1 }]
  });
  agentControlledTabs.add(70);
  const oldAgentId = "mcp_111_111:qa-ops";
  const newAgentId = "mcp_222_222:qa-ops";
  const client = makeClient(new Map([[70, oldAgentId]]));
  client.agentLastTabIds.set(oldAgentId, 70);

  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://ops-new.test",
    agentId: newAgentId,
    agentName: "QA-Ops",
    waitUntil: false
  });
  assert.notEqual(res.id, 70);
  assert.equal(Boolean(res.reused), false);
  assert.equal(events.filter((e) => e.op === "create").length, 1);
  assert.equal(client.tabOwners.get(70), oldAgentId);
  assert.equal(client.tabOwners.get(res.id), newAgentId);
  assert.equal(groupMap.get(tabMap.get(res.id).groupId).title, "🤖 QA-Ops");
  await assert.rejects(() => client.getTargetTabId(70, newAgentId, { agentName: "QA-Ops" }), /owned by another agent/);
  assert.equal(await client.getTargetTabId(res.id, newAgentId, { agentName: "QA-Ops" }), res.id);
});

await test("12. user-closed tab transparently recreates a new tab in the same group (normal + mid-flight)", async () => {
  // 12a: tab already closed before tabs.create
  const mockA = setupChromeMock({
    tabs: [{ id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true }],
    groups: []
  });
  const clientA = makeClient(new Map([[80, "mcp_333_333:qa-ops"]]));
  clientA.agentLastTabIds.set("mcp_333_333:qa-ops", 80);
  const resA = await invokeHandler(tabsHandlers["tabs.create"], clientA, {
    url: "https://ops-reborn.test",
    agentId: "mcp_333_333:qa-ops",
    agentName: "QA-Ops",
    waitUntil: false
  });
  assert.notEqual(resA.id, 80);
  assert.equal(resA.reused, undefined);
  assert.equal(clientA.tabOwners.has(80), false);
  assert.equal(mockA.groupMap.get(mockA.tabMap.get(resA.id).groupId).title, "🤖 QA-Ops");

  // 12b: tab disappears mid-flight right before chrome.tabs.update
  agentControlledTabs.clear();
  const mockB = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 81, url: "https://ops-vanishing.test", groupId: 18, windowId: 1, active: false }
    ],
    groups: [{ id: 18, title: "🤖 QA-Ops", color: "blue", windowId: 1 }]
  });
  agentControlledTabs.add(81);
  const origUpdate = globalThis.chrome.tabs.update;
  globalThis.chrome.tabs.update = (id, props, cb) => {
    if (id === 81) {
      mockB.tabMap.delete(81);
      globalThis.chrome.runtime.lastError = new Error("No tab with id: 81.");
      cb(undefined);
      globalThis.chrome.runtime.lastError = null;
      return undefined;
    }
    return origUpdate(id, props, cb);
  };
  const clientB = makeClient(new Map([[81, "mcp_444_444:qa-ops"]]));
  const resB = await invokeHandler(tabsHandlers["tabs.create"], clientB, {
    url: "https://ops-recovered.test",
    agentId: "mcp_444_444:qa-ops",
    agentName: "QA-Ops",
    waitUntil: false
  });
  assert.notEqual(resB.id, 81);
  assert.equal(resB.reused, undefined);
  assert.equal(pendingReuseTabIds.has(81), false);
  assert.equal(clientB.tabOwners.has(81), false);
  assert.equal(mockB.groupMap.get(mockB.tabMap.get(resB.id).groupId).title, "🤖 QA-Ops");
});

await test("13. concurrent tabs.create calls targeting same group do not double-book one idle tab", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 90, url: "https://idle.test", groupId: 21, windowId: 1, active: false }
    ],
    groups: [{ id: 21, title: "🤖 QA-Concurrent", color: "green", windowId: 1 }]
  });
  agentControlledTabs.add(90);
  const origUpdate = globalThis.chrome.tabs.update;
  globalThis.chrome.tabs.update = (id, props, cb) => {
    if (id === 90) {
      setTimeout(() => origUpdate(id, props, cb), 20);
      return undefined;
    }
    return origUpdate(id, props, cb);
  };
  const client = makeClient(new Map([[90, "mcp_555_555:qa-concurrent"]]));
  client.agentLastTabIds.set("mcp_555_555:qa-concurrent", 90);

  const [r1, r2] = await Promise.all([
    invokeHandler(tabsHandlers["tabs.create"], client, {
      url: "https://first-concurrent.test",
      agentId: "mcp_555_555:qa-concurrent",
      agentName: "QA-Concurrent",
      waitUntil: false
    }),
    invokeHandler(tabsHandlers["tabs.create"], client, {
      url: "https://second-concurrent.test",
      agentId: "mcp_555_555:qa-concurrent",
      agentName: "QA-Concurrent",
      waitUntil: false
    })
  ]);
  assert.notEqual(r1.id, r2.id);
  const reusedCount = [r1, r2].filter((r) => r.reused === true).length;
  assert.equal(reusedCount, 1);
  assert.equal(events.filter((e) => e.op === "create").length, 1);
  assert.equal(pendingReuseTabIds.size, 0);
});

await test("14. ephemeral :run_N worker does not steal base worker tab and falls back to default group", async () => {
  const { events } = setupChromeMock({
    tabs: [
      { id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true },
      { id: 95, url: "https://base.test", groupId: 25, windowId: 1, active: false }
    ],
    groups: [{ id: 25, title: "🤖 antigravity-client", color: "purple", windowId: 1 }]
  });
  agentControlledTabs.add(95);
  const baseId = "mcp_123_456";
  const ephemeralId = "mcp_123_456:run_2";
  const client = makeClient(new Map([[95, baseId]]));
  client.agentLastTabIds.set(baseId, 95);

  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "https://ephemeral.test",
    agentId: ephemeralId,
    agentName: "antigravity-client",
    waitUntil: false
  });
  assert.notEqual(res.id, 95);
  assert.equal(res.reused, undefined);
  assert.equal(events.filter((e) => e.op === "create").length, 1);
  assert.equal(client.tabOwners.get(95), baseId);
  assert.equal(client.tabOwners.get(res.id), ephemeralId);

  const ephemeralSpec = resolveAgentGroupSpec({ agentId: ephemeralId });
  assert.equal(ephemeralSpec.title, AGENT_GROUP_TITLE);
  assert.equal(ephemeralSpec.isDefault, true);
  assert.equal(ephemeralSpec.hasExplicitName, false);
});

await test("15. follow-up calls with lowercased scoped agentId or name preserve existing group title and color", async () => {
  const { events, tabMap, groupMap } = setupChromeMock({
    tabs: [
      { id: 98, url: "https://roles.test", groupId: 33, windowId: 1, active: false }
    ],
    groups: [{ id: 33, title: "🤖 R3-Security", color: "red", windowId: 1 }]
  });
  agentControlledTabs.add(98);

  // Follow-up call carrying only lowercased scoped agentId (no agentName/agentColor)
  await assignTabToAgentGroup(98, { agentId: "mcp_2773363_1798220026813895884:r3-security" });
  // Explicit call with different casing
  await assignTabToAgentGroup(98, { agentName: "r3-security" });

  assert.equal(groupMap.size, 1);
  assert.equal(tabMap.get(98).groupId, 33);
  assert.equal(groupMap.get(33).title, "🤖 R3-Security");
  assert.equal(groupMap.get(33).color, "red");
  assert.equal(events.filter((e) => e.op === "group").length, 0);
});

await test("16. tabs.create pre-attaches CDP debugger on about:blank before navigating to http(s) URL", async () => {
  attachedTabs.clear();
  const { events } = setupChromeMock({
    tabs: [{ id: 1, url: "https://user.test", groupId: -1, windowId: 1, active: true }],
    groups: []
  });
  const callOrder = [];
  const origCreate = globalThis.chrome.tabs.create;
  globalThis.chrome.tabs.create = (opts, cb) => {
    callOrder.push(`create:${opts.url}`);
    return origCreate(opts, cb);
  };
  const origUpdate = globalThis.chrome.tabs.update;
  globalThis.chrome.tabs.update = (id, props, cb) => {
    if (props?.url) callOrder.push(`update:${props.url}`);
    return origUpdate(id, props, cb);
  };
  globalThis.chrome.debugger = {
    getTargets: (cb) => cb([]),
    attach: (target, _v, cb) => {
      callOrder.push(`attach:${target.tabId}`);
      cb();
    },
    sendCommand: (_t, _m, _p, cb) => cb({})
  };

  const client = makeClient();
  const res = await invokeHandler(tabsHandlers["tabs.create"], client, {
    url: "http://127.0.0.1:9999/buggy.html",
    agentId: "agent-preattach",
    waitUntil: false
  });
  assert.equal(callOrder[0], "create:about:blank");
  const attachIdx = callOrder.findIndex((x) => x === `attach:${res.id}`);
  const navIdx = callOrder.findIndex((x) => x === "update:http://127.0.0.1:9999/buggy.html");
  assert.ok(attachIdx >= 0 && navIdx > attachIdx, `expected attach before navigate, got ${JSON.stringify(callOrder)}`);
  assert.ok(events.some((e) => e.op === "create"));
});

console.log(`\n🎉 ALL ${passed}/16 TAB LIFECYCLE TESTS PASSED!`);
