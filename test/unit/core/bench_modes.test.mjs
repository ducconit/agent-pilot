import test from "node:test";
import assert from "node:assert/strict";

import {
  MIN_AGENT_PILOT_VERSION,
  assertMinAgentPilotVersion,
  checkLocalAgentPilotVersion,
  compareSemver,
  parseHitRefFromSnapshot,
  renderCanvasAppHtml,
  renderObfuscatedHtmlAppHtml,
  startBenchmarkServer,
} from "../../../scripts/bench_modes.mjs";

test("benchmark server serves moving canvas and obfuscated HTML apps cleanly", async () => {
  const srv = await startBenchmarkServer({ durationSec: 30 });
  try {
    const canvasRes = await fetch(`${srv.baseUrl}/canvas`);
    assert.equal(canvasRes.status, 200);
    const canvasHtml = await canvasRes.text();
    assert.match(canvasHtml, /<canvas id="arena-canvas" width="800" height="500">/);
    assert.match(canvasHtml, /Math\.min\(420, 45 \+ score \* 12\)/);
    assert.doesNotMatch(canvasHtml, /window\.__target/);

    const htmlRes = await fetch(`${srv.baseUrl}/html-obfuscated`);
    assert.equal(htmlRes.status, 200);
    const obfHtml = await htmlRes.text();
    assert.match(obfHtml, /function obfuscateDom\(\)/);
    assert.match(obfHtml, /item\.el\.id = "_" \+ randHex\(6\)/);
    assert.match(obfHtml, /item\.el\.className = "c_" \+ randHex\(5\) \+ " m_" \+ randHex\(4\)/);
    assert.match(obfHtml, /Math\.min\(380, 40 \+ score \* 12\)/);
    assert.match(obfHtml, /btn\.textContent = isTarget \? "HIT"/);
  } finally {
    await srv.close();
  }
});

test("renderers honor custom duration and parseHitRefFromSnapshot handles JSON and text", () => {
  assert.match(renderCanvasAppHtml({ durationSec: 15 }), />15<\/b>s/);
  assert.match(renderObfuscatedHtmlAppHtml({ durationSec: 15 }), />15<\/b>s/);

  const jsonSnap = JSON.stringify({
    nodes: [
      { ref: "@1", role: "RootWebArea", name: "" },
      { ref: "@3", role: "button", name: "SKIP" },
      { ref: "@7", role: "button", name: "HIT" },
    ],
  });
  assert.equal(parseHitRefFromSnapshot(jsonSnap), "@7");
  assert.equal(parseHitRefFromSnapshot(JSON.parse(jsonSnap)), "@7");

  const textSnap = [
    "@1 RootWebArea",
    '@2 button "SKIP"',
    '@11 [button] "HIT"',
  ].join("\n");
  assert.equal(parseHitRefFromSnapshot(textSnap), "@11");
  assert.equal(parseHitRefFromSnapshot('@2 button "NOPE"'), null);
});

test("semver and local version check enforce v2.0.0 minimum", async () => {
  assert.equal(MIN_AGENT_PILOT_VERSION, "v2.0.0");
  assert.equal(compareSemver("v2.0.0", "v2.0.0"), 0);
  assert.equal(compareSemver("v1.6.3", "v2.0.0"), -1);
  assert.equal(compareSemver("v2.0.0-rc.1", "v2.0.0"), -1);
  assert.equal(assertMinAgentPilotVersion("v2.0.0"), "v2.0.0");

  const ok = await checkLocalAgentPilotVersion({
    probeFn: async () => "Agent Pilot CLI v2.0.0 (8beb589)",
  });
  assert.equal(ok, "v2.0.0");

  await assert.rejects(
    () =>
      checkLocalAgentPilotVersion({
        probeFn: async () => "Agent Pilot CLI v1.6.3 (old)",
      }),
    /below minimum supported version v2\.0\.0/,
  );
});
