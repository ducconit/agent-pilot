import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

import {
  resolvePlatformSpec,
  parseInstallerArgs,
  parseChecksum,
  verifySha256,
  extractZipBuffer,
  downloadAndInstallBundle,
} from "../../../bin/agent-pilot.mjs";
import { createZip } from "../../../scripts/lib/zip.mjs";

console.log("==================================================================");
console.log("🧪 KIỂM THỬ: NPX GITHUB INSTALLER & PURE-NODE ZIP EXTRACTOR");
console.log("==================================================================");

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log(`✅ PASS: ${name}`);
  passed++;
}

function buildMinimalZip(entries) {
  // Build a valid ZIP supporting Store (0) and Deflate (8) for Zip Slip & format tests.
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || "");
    const useDeflate = Boolean(entry.deflate);
    const body = useDeflate ? zlib.deflateRawSync(raw) : raw;
    const method = useDeflate ? 8 : 0;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(body.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lfh, nameBuf, body);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(body.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE((entry.mode || 0o644) << 16, 38);
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + body.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

await test("1. resolvePlatformSpec maps supported OS/arch and rejects unsupported", () => {
  assert.equal(resolvePlatformSpec("linux", "x64", {}, "/home/u").osKey, "linux");
  assert.equal(resolvePlatformSpec("darwin", "arm64", {}, "/Users/u").osKey, "macos");
  const win = resolvePlatformSpec("win32", "x64", { LOCALAPPDATA: "C:\\Local" }, "C:\\Users\\u");
  assert.equal(win.osKey, "windows");
  assert.equal(win.binaryName, "agent-pilot.exe");
  assert.throws(() => resolvePlatformSpec("freebsd", "x64"), /Unsupported platform/);
  assert.throws(() => resolvePlatformSpec("linux", "arm64"), /Unsupported platform/);
});

await test("2. parseInstallerArgs handles install flags, passthrough, and rejects unsafe version", () => {
  assert.deepEqual(parseInstallerArgs([]), { mode: "help" });
  assert.deepEqual(parseInstallerArgs(["mcp", "--mode", "code"]), {
    mode: "passthrough",
    forwardArgs: ["mcp", "--mode", "code"],
  });
  const inst = parseInstallerArgs(["install", "--version", "1.5.0", "--no-service", "--no-skill", "--dry-run"]);
  assert.equal(inst.mode, "install");
  assert.equal(inst.version, "v1.5.0");
  assert.equal(inst.noService, true);
  assert.equal(inst.noSkill, true);
  assert.equal(inst.dryRun, true);
  assert.throws(() => parseInstallerArgs(["install", "--version", "../evil"]), /Invalid --version/);
  assert.throws(() => parseInstallerArgs(["install", "--bogus"]), /Unknown install option/);
});

await test("3. parseChecksum and verifySha256 validate integrity", () => {
  const payload = Buffer.from("agent-pilot-test-payload");
  const hash = crypto.createHash("sha256").update(payload).digest("hex");
  const text = `${hash}  dist/bundles/agent-pilot-v1.5.0-linux.zip\n`;
  assert.equal(parseChecksum(text, "agent-pilot-v1.5.0-linux.zip"), hash);
  assert.equal(parseChecksum(text, "missing.zip"), null);
  assert.equal(verifySha256(payload, hash), hash);
  assert.throws(() => verifySha256(Buffer.from("tampered"), hash), /SHA-256 checksum mismatch/);
});

await test("4. extractZipBuffer handles store + deflate and blocks Zip Slip", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ap-zip-test-"));
  try {
    const validZip = buildMinimalZip([
      { name: "pkg/hello.txt", data: "store-content", deflate: false },
      { name: "pkg/bin/tool", data: "#!/bin/sh\necho ok\n", deflate: true, mode: 0o755 },
    ]);
    extractZipBuffer(validZip, tmpDir);
    assert.equal(fs.readFileSync(path.join(tmpDir, "pkg/hello.txt"), "utf8"), "store-content");
    assert.equal(fs.readFileSync(path.join(tmpDir, "pkg/bin/tool"), "utf8"), "#!/bin/sh\necho ok\n");
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(path.join(tmpDir, "pkg/bin/tool")).mode & 0o111, 0o111);
    }

    const evilZip = buildMinimalZip([{ name: "../escape.txt", data: "boom" }]);
    assert.throws(() => extractZipBuffer(evilZip, tmpDir), /Zip Slip/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await test("5. downloadAndInstallBundle works end-to-end against local mock HTTP server", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ap-npx-e2e-"));
  const stageSrc = path.join(tmpRoot, "bundle-src", "agent-pilot-v1.5.0-linux");
  const binSrc = path.join(stageSrc, "skills", "agent-pilot", "scripts", "agent-pilot");
  fs.mkdirSync(path.dirname(binSrc), { recursive: true });
  fs.mkdirSync(path.join(stageSrc, "extensions"), { recursive: true });
  fs.writeFileSync(binSrc, "#!/bin/sh\necho mock-agent-pilot\n", { mode: 0o755 });
  fs.writeFileSync(path.join(stageSrc, "extensions", "manifest.json"), '{"manifest_version":3}');

  const zipFile = path.join(tmpRoot, "agent-pilot-v1.5.0-linux.zip");
  createZip(path.join(tmpRoot, "bundle-src"), zipFile, { excludes: [], quiet: true });
  const zipBuf = fs.readFileSync(zipFile);
  const hash = crypto.createHash("sha256").update(zipBuf).digest("hex");
  const sumsText = `${hash}  agent-pilot-v1.5.0-linux.zip\n`;

  const server = http.createServer((req, res) => {
    if (req.url === "/checksums.txt") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(sumsText);
      return;
    }
    if (req.url === "/agent-pilot-v1.5.0-linux.zip") {
      res.writeHead(200, { "Content-Type": "application/zip" });
      res.end(zipBuf);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const prevBase = process.env.AGENT_PILOT_RELEASE_BASE_URL;
  try {
    const port = server.address().port;
    process.env.AGENT_PILOT_RELEASE_BASE_URL = `http://127.0.0.1:${port}`;
    const spec = { osKey: "linux", binaryName: "agent-pilot", defaultBundleDir: "", defaultBinDir: "" };
    const res = await downloadAndInstallBundle({
      spec,
      version: "v1.5.0",
      bundleDir: path.join(tmpRoot, "installed", "bundle"),
      binDir: path.join(tmpRoot, "installed", "bin"),
      noService: true,
      noSkill: true,
      logToStderr: true,
    });
    assert.equal(res.sha256, hash);
    assert.ok(fs.existsSync(res.installedBin));
    assert.ok(fs.existsSync(path.join(res.extensionsDir, "manifest.json")));

    const dry = await downloadAndInstallBundle({
      spec,
      version: "v1.5.0",
      bundleDir: path.join(tmpRoot, "dry", "bundle"),
      binDir: path.join(tmpRoot, "dry", "bin"),
      dryRun: true,
      logToStderr: true,
    });
    assert.equal(dry.dryRun, true);
    assert.equal(fs.existsSync(dry.installedBin), false);
  } finally {
    if (prevBase === undefined) delete process.env.AGENT_PILOT_RELEASE_BASE_URL;
    else process.env.AGENT_PILOT_RELEASE_BASE_URL = prevBase;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

console.log(`\n🎉 ALL ${passed}/5 NPX INSTALLER TESTS PASSED!`);
