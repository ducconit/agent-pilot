import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { artifactRoot, outputPath, writeArtifact } from "../../../devtools/artifacts.mjs";
import { Browsers } from "../../../devtools/browser.mjs";

console.log("==================================================================");
console.log("🧪 KIỂM THỬ: DEVTOOLS CONCURRENCY & SAFE ARTIFACT OVERWRITE");
console.log("==================================================================");

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log(`✅ PASS: ${name}`);
  passed++;
}

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ap-devtools-unit-"));
try {
  await test("1. writeArtifact defaults to wx and rejects overwriting existing file", async () => {
    const file = path.join(tmpDir, "strict.webp");
    await writeArtifact(file, Buffer.from("first"));
    await assert.rejects(
      () => writeArtifact(file, Buffer.from("second")),
      (err) => err && err.code === "EEXIST"
    );
    assert.equal(await fs.readFile(file, "utf8"), "first");
  });

  await test("2. writeArtifact with overwrite: true replaces regular file safely", async () => {
    const file = path.join(tmpDir, "retry.webp");
    await writeArtifact(file, Buffer.from("old-bytes"));
    const res = await writeArtifact(file, Buffer.from("new-bytes-longer"), { overwrite: true });
    assert.equal(res.bytes, Buffer.byteLength("new-bytes-longer"));
    assert.equal(await fs.readFile(file, "utf8"), "new-bytes-longer");
  });

  await test("3. writeArtifact with overwrite: true creates file if missing", async () => {
    const file = path.join(tmpDir, "fresh.webp");
    const res = await writeArtifact(file, Buffer.from("hello"), { overwrite: true });
    assert.equal(res.bytes, 5);
    assert.equal(await fs.readFile(file, "utf8"), "hello");
  });

  await test("4. writeArtifact with overwrite: true refuses symbolic link and directory", async () => {
    const target = path.join(tmpDir, "target.txt");
    const link = path.join(tmpDir, "link.webp");
    const dir = path.join(tmpDir, "subdir.webp");
    await fs.writeFile(target, "keep");
    await fs.symlink(target, link);
    await fs.mkdir(dir);

    await assert.rejects(
      () => writeArtifact(link, Buffer.from("boom"), { overwrite: true }),
      /symbolic link/i
    );
    await assert.rejects(
      () => writeArtifact(dir, Buffer.from("boom"), { overwrite: true }),
      /non-regular file/i
    );
    assert.equal(await fs.readFile(target, "utf8"), "keep");
  });

  await test("5. writeArtifact with overwrite: true refuses files inside .git", async () => {
    const gitFile = path.join(tmpDir, ".git", "config");
    await assert.rejects(
      () => writeArtifact(gitFile, Buffer.from("bad"), { overwrite: true }),
      /\.git/i
    );
  });

  await test("6. Browsers.browser() uses single-flight promise for concurrent callers", async () => {
    const browsers = new Browsers(() => Promise.resolve({}));
    let launches = 0;
    let resolveLaunch;
    const fakeBrowser = { id: "fake-chromium" };

    browsers._launchBrowser = () => {
      launches++;
      return new Promise((resolve) => {
        resolveLaunch = () => {
          browsers.managedBrowser = fakeBrowser;
          resolve(fakeBrowser);
        };
      });
    };

    const p1 = browsers.browser({ headless: true });
    const p2 = browsers.browser({ headless: true });
    const p3 = browsers.browser({ headless: true });
    assert.equal(launches, 1, "concurrent callers must share a single launch promise");

    resolveLaunch();
    const [b1, b2, b3] = await Promise.all([p1, p2, p3]);
    assert.equal(b1, fakeBrowser);
    assert.equal(b2, fakeBrowser);
    assert.equal(b3, fakeBrowser);

    // Subsequent call returns cached instance without relaunching
    assert.equal(await browsers.browser({ headless: true }), fakeBrowser);
    assert.equal(launches, 1);
  });

  await test("7. Browsers.browser() resets single-flight promise after launch failure", async () => {
    const browsers = new Browsers(() => Promise.resolve({}));
    let attempts = 0;
    const fakeBrowser = { id: "recovered-chromium" };

    browsers._launchBrowser = async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error("transient launch failure");
      }
      browsers.managedBrowser = fakeBrowser;
      return fakeBrowser;
    };

    await assert.rejects(() => browsers.browser({ headless: true }), /transient launch failure/);
    const recovered = await browsers.browser({ headless: true });
    assert.equal(recovered, fakeBrowser);
    assert.equal(attempts, 2);
  });

  await test("8. Browsers.owns allows parent cleanup of scoped child contexts while isolating siblings and foreign agents", () => {
    const browsers = new Browsers(() => Promise.resolve({}));
    assert.equal(browsers.owns("mcp_1:qa-sec", "mcp_1:qa-sec"), true);
    assert.equal(browsers.owns("mcp_1:qa-sec", "mcp_1"), true);
    assert.equal(browsers.owns("mcp_1:qa-sec", "mcp_1:qa-ops"), false);
    assert.equal(browsers.owns("mcp_1:qa-sec", "mcp_2"), false);
    assert.equal(browsers.owns("mcp_10:qa-sec", "mcp_1"), false);
  });

  await test("9. Parent can list and close child contexts while siblings stay isolated and share context names", async () => {
    const browsers = new Browsers(() => Promise.resolve({}));
    const closed = [];
    browsers.managedBrowser = {
      createBrowserContext: async () => {
        const id = closed.length + Math.random();
        return { close: async () => { closed.push(id); } };
      }
    };

    const secCtx = await browsers.context("create", { agentId: "mcp_1:qa-sec", name: "worker" });
    const opsCtx = await browsers.context("create", { agentId: "mcp_1:qa-ops", name: "worker" });
    assert.notEqual(secCtx.contextId, opsCtx.contextId);

    const siblingList = await browsers.context("list", { agentId: "mcp_1:qa-ops" });
    assert.deepEqual(siblingList.contexts.map((c) => c.contextId), [opsCtx.contextId]);
    await assert.rejects(
      () => browsers.context("close", { agentId: "mcp_1:qa-ops", contextId: secCtx.contextId }),
      /Context not found/i
    );

    const parentList = await browsers.context("list", { agentId: "mcp_1" });
    assert.equal(parentList.contexts.length, 2);

    await browsers.context("close", { agentId: "mcp_1", contextId: secCtx.contextId });
    await browsers.context("close", { agentId: "mcp_1", contextId: opsCtx.contextId });
    const afterClose = await browsers.context("list", { agentId: "mcp_1" });
    assert.equal(afterClose.contexts.length, 0);
    assert.equal(closed.length, 2);
  });

  await test("10. Browsers.context exposes id alias on create/list and rejects missing contextId clearly", async () => {
    const browsers = new Browsers(() => Promise.resolve({}));
    browsers.managedBrowser = {
      createBrowserContext: async () => ({ close: async () => {} })
    };

    const created = await browsers.context("create", { agentId: "mcp_9", name: "alias-test" });
    assert.equal(created.id, created.contextId);

    const listed = await browsers.context("list", { agentId: "mcp_9" });
    assert.equal(listed.contexts.length, 1);
    assert.equal(listed.contexts[0].id, created.contextId);

    await assert.rejects(
      () => browsers.context("close", { agentId: "mcp_9" }),
      /Missing required parameter 'contextId'/
    );

    await browsers.context("close", { agentId: "mcp_9", contextId: created.id });
  });

  await test("11. artifactRoot defaults to OS temp dir and outputPath honors explicit long-term paths", async () => {
    if (!process.env.AGENT_PILOT_ARTIFACT_DIR) {
      assert.equal(artifactRoot, path.join(os.tmpdir(), "agent-pilot", "artifacts"));
    }
    const shotPath = await outputPath("", [".webp", ".png"], "screenshot");
    const recPath = await outputPath("", ".mp4", "recording");
    assert.equal(path.dirname(shotPath), path.resolve(artifactRoot));
    assert.ok(shotPath.endsWith(".webp"));
    assert.equal(path.dirname(recPath), path.resolve(artifactRoot));
    assert.ok(recPath.endsWith(".mp4"));

    const explicit = path.join(tmpDir, "long-term", "keep.mp4");
    assert.equal(await outputPath(explicit, ".mp4", "recording"), path.resolve(explicit));
  });
} finally {
  await fs.rm(tmpDir, { recursive: true, force: true });
}

console.log(`\n🎉 ALL ${passed}/11 DEVTOOLS CONCURRENCY TESTS PASSED!`);
