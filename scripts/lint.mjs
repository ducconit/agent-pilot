#!/usr/bin/env node
/**
 * Agent Pilot - Fast Parallel Lint & Static Sanity Check
 *
 * 1. Parallel `node --check` over bin/, extensions/, scripts/, devtools/, test/.
 * 2. Extension manifest.json version parity & content_scripts file existence check.
 * 3. `gofmt -l cli/ embed.go` formatting check.
 * 4. `go vet ./...`.
 */

import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TARGET_DIRS = ["bin", "extensions", "scripts", "devtools", "test"];
const CONCURRENCY = 12;

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(entryPath);
    } else if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".mjs"))) {
      files.push(entryPath);
    }
  }
}
for (const dir of TARGET_DIRS) {
  walk(path.join(ROOT_DIR, dir));
}
files.sort();

let failed = 0;
let cursor = 0;
async function worker() {
  for (;;) {
    const idx = cursor++;
    if (idx >= files.length) return;
    const file = files[idx];
    try {
      await execFileAsync(process.execPath, ["--check", file]);
    } catch (err) {
      failed++;
      console.error(`❌ Syntax error: ${path.relative(ROOT_DIR, file)}`);
      const output = (err.stderr || err.stdout || "").toString().trim();
      if (output) console.error(output);
    }
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker()));

if (failed > 0) {
  console.error(`\n❌ Syntax check failed for ${failed}/${files.length} files`);
  process.exit(1);
}
console.log(`✅ Syntax check passed for ${files.length} files`);

// Manifest version & content_scripts integrity check
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
const manifestPath = path.join(ROOT_DIR, "extensions", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (manifest.version !== pkg.version) {
  console.error(`❌ Version mismatch: package.json=${pkg.version} vs extensions/manifest.json=${manifest.version}`);
  process.exit(1);
}
const missingAssets = [];
for (const entry of manifest.content_scripts || []) {
  for (const rel of [...(entry.js || []), ...(entry.css || [])]) {
    if (!fs.existsSync(path.join(ROOT_DIR, "extensions", rel))) {
      missingAssets.push(rel);
    }
  }
}
if (missingAssets.length > 0) {
  console.error(`❌ Missing files referenced in extensions/manifest.json: ${missingAssets.join(", ")}`);
  process.exit(1);
}
console.log(`✅ Manifest sanity check passed (v${manifest.version})`);

try {
  const unformatted = execFileSync("gofmt", ["-l", "cli", "embed.go"], { cwd: ROOT_DIR, stdio: "pipe" })
    .toString()
    .trim();
  if (unformatted) {
    console.error("❌ Unformatted Go files (run `gofmt -w cli embed.go`):");
    console.error(unformatted);
    process.exit(1);
  }
  console.log("✅ Gofmt check passed");
} catch (err) {
  if (err?.code === "ENOENT") {
    console.warn("⚠️ Skipping gofmt: 'gofmt' binary not found on PATH");
  } else {
    throw err;
  }
}

try {
  execFileSync("go", ["vet", "./..."], { cwd: ROOT_DIR, stdio: "pipe" });
  console.log("✅ Go vet passed (./...)");
} catch (err) {
  if (err?.code === "ENOENT") {
    console.warn("⚠️ Skipping go vet: 'go' binary not found on PATH");
  } else {
    console.error("❌ Go vet failed (./...)");
    const output = (err.stderr || err.stdout || "").toString().trim();
    if (output) console.error(output);
    process.exit(1);
  }
}
