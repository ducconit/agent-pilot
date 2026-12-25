import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeArtifact } from "../../../devtools/artifacts.mjs";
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
} finally {
  await fs.rm(tmpDir, { recursive: true, force: true });
}

console.log(`\n🎉 ALL ${passed}/7 DEVTOOLS CONCURRENCY TESTS PASSED!`);
