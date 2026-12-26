/** Build-time only: embed a verified Node executable and locked JS assets. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createZip } from "./lib/zip.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE_VERSION = "24.13.0";
const RUNTIME_ROOT_DEPS = ["puppeteer-core", "lighthouse", "ws"];
const RUNTIME_BACKGROUND_FILES = [
  "cdp-performance.js",
  "cdp-emulation.js",
  "cdp-css.js",
  "constants.js",
  "cdp-connection.js",
  "build-info.js"
];

function matchesPlatform(meta, targetNodeOS, targetArch) {
  if (!meta) return true;
  if (Array.isArray(meta.os) && meta.os.length > 0) {
    const allowed = meta.os.filter((entry) => !entry.startsWith("!"));
    const blocked = meta.os.filter((entry) => entry.startsWith("!")).map((entry) => entry.slice(1));
    if (allowed.length > 0 && !allowed.includes(targetNodeOS)) return false;
    if (blocked.includes(targetNodeOS)) return false;
  }
  if (Array.isArray(meta.cpu) && meta.cpu.length > 0) {
    const allowed = meta.cpu.filter((entry) => !entry.startsWith("!"));
    const blocked = meta.cpu.filter((entry) => entry.startsWith("!")).map((entry) => entry.slice(1));
    if (allowed.length > 0 && !allowed.includes(targetArch)) return false;
    if (blocked.includes(targetArch)) return false;
  }
  return true;
}

function resolveLockfilePackageKey(packages, parentKey, depName) {
  let cur = parentKey;
  for (;;) {
    const candidate = cur ? `${cur}/node_modules/${depName}` : `node_modules/${depName}`;
    if (packages[candidate]) return candidate;
    const nmIdx = cur.lastIndexOf("/node_modules/");
    if (nmIdx >= 0) {
      cur = cur.slice(0, nmIdx);
    } else if (cur.startsWith("node_modules/")) {
      cur = "";
    } else {
      return null;
    }
  }
}

function copyRuntimeNodeModules(rootDir, stageDir, { nodeOS, goarch }) {
  const lockPath = path.join(rootDir, "package-lock.json");
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const packages = lock.packages || {};
  const targetNodeOS = nodeOS === "win" ? "win32" : nodeOS;
  const targetArch = architecture[goarch];

  const queue = [];
  const selected = new Set();
  for (const depName of RUNTIME_ROOT_DEPS) {
    const key = resolveLockfilePackageKey(packages, "", depName);
    if (key && !selected.has(key)) {
      selected.add(key);
      queue.push(key);
    }
  }

  for (let head = 0; head < queue.length; head++) {
    const pkgKey = queue[head];
    const meta = packages[pkgKey];
    if (!meta) continue;
    const deps = Object.keys(meta.dependencies || {});
    const optDeps = Object.keys(meta.optionalDependencies || {});
    for (const depName of deps) {
      const childKey = resolveLockfilePackageKey(packages, pkgKey, depName);
      if (childKey && !selected.has(childKey)) {
        selected.add(childKey);
        queue.push(childKey);
      }
    }
    for (const depName of optDeps) {
      const childKey = resolveLockfilePackageKey(packages, pkgKey, depName);
      if (!childKey || selected.has(childKey)) continue;
      if (!matchesPlatform(packages[childKey], targetNodeOS, targetArch)) continue;
      selected.add(childKey);
      queue.push(childKey);
    }
  }

  const stageModulesRoot = path.join(stageDir, "node_modules");
  fs.mkdirSync(stageModulesRoot, { recursive: true });
  for (const pkgKey of selected) {
    const srcDir = path.join(rootDir, pkgKey);
    if (!fs.existsSync(srcDir)) continue;
    const dstDir = path.join(stageDir, pkgKey);
    fs.mkdirSync(path.dirname(dstDir), { recursive: true });
    fs.cpSync(srcDir, dstDir, {
      recursive: true,
      filter: (source) => {
        if (source === srcDir) return true;
        const base = path.basename(source);
        if (base === "node_modules" || base === ".bin" || base === "test" || base === "tests" || base === ".cache") return false;
        if (source.endsWith(".map") || source.endsWith(".d.ts")) return false;
        return true;
      }
    });
  }
  return selected.size;
}
const architecture = { amd64: "x64", arm64: "arm64" };
export async function prepareDevtoolsRuntime({ goos = process.platform === "win32" ? "windows" : process.platform, goarch = process.arch === "x64" ? "amd64" : process.arch, release = false } = {}) {
  const nodeOS = goos === "windows" ? "win" : goos;
  if (!["linux", "darwin", "win"].includes(nodeOS) || !architecture[goarch]) throw new Error(`Unsupported runtime platform: ${goos}-${goarch}`);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "agent-pilot-runtime-"));
  const destination = path.join(root, "cli", "devtools", "payload", "runtime.zip");
  try {
    const executableName = goos === "windows" ? "node.exe" : "node";
    // Offline developer builds can opt into the build machine's executable.
    // Releases always use the pinned, checksum-verified distribution below.
    if (process.env.AGENT_PILOT_BUILD_NODE_BINARY && !release) {
      if (goos !== (process.platform === "win32" ? "windows" : process.platform) || goarch !== (process.arch === "x64" ? "amd64" : process.arch)) throw new Error("Cannot cross-build with the build machine's Node binary");
      fs.copyFileSync(process.env.AGENT_PILOT_BUILD_NODE_BINARY, path.join(stage, executableName));
    } else {
      const name = `node-v${NODE_VERSION}-${nodeOS}-${architecture[goarch]}`;
      const extension = nodeOS === "win" ? ".zip" : ".tar.gz";
      const url = `https://nodejs.org/dist/v${NODE_VERSION}/`;
      const cache = path.join(root, "dist", "runtime-cache");
      fs.mkdirSync(cache, { recursive: true });
      const archivePath = path.join(cache, name + extension), sumsPath = path.join(cache, `SHASUMS256-v${NODE_VERSION}.txt`);
      for (const [remote, local] of [["SHASUMS256.txt", sumsPath], [name + extension, archivePath]]) {
        if (fs.existsSync(local)) continue;
        const response = await fetch(url + remote, { signal: AbortSignal.timeout(120000) });
        if (!response.ok) throw new Error(`Cannot download build runtime: ${response.status} ${remote}`);
        fs.writeFileSync(local, Buffer.from(await response.arrayBuffer()));
      }
      const expected = fs.readFileSync(sumsPath, "utf8").split(/\r?\n/).map(line => line.trim().split(/\s+/)).find(([, file]) => file === name + extension)?.[0];
      const actual = crypto.createHash("sha256").update(fs.readFileSync(archivePath)).digest("hex");
      if (!expected || expected !== actual) throw new Error(`Runtime checksum mismatch: ${archivePath}`);
      const unpack = path.join(stage, "distribution"); fs.mkdirSync(unpack);
      if (nodeOS === "win" && process.platform !== "win32") execFileSync("unzip", ["-q", archivePath, "-d", unpack]);
      else execFileSync("tar", ["-xf", archivePath, "-C", unpack]);
      const distribution = path.join(unpack, name);
      fs.copyFileSync(path.join(distribution, nodeOS === "win" ? "node.exe" : "bin/node"), path.join(stage, executableName));
      fs.copyFileSync(path.join(distribution, "LICENSE"), path.join(stage, "NODE-LICENSE.txt"));
      fs.rmSync(unpack, { recursive: true, force: true });
    }
    fs.chmodSync(path.join(stage, executableName), 0o755);
    if (!fs.existsSync(path.join(root, "node_modules", "lighthouse", "package.json"))) throw new Error("Missing build dependencies; run npm ci on the build machine");
    const copiedPkgCount = copyRuntimeNodeModules(root, stage, { nodeOS, goarch });
    fs.cpSync(path.join(root, "devtools"), path.join(stage, "devtools"), { recursive: true });
    fs.mkdirSync(path.join(stage, "scripts"));
    fs.copyFileSync(path.join(root, "scripts", "browser_resolver.mjs"), path.join(stage, "scripts", "browser_resolver.mjs"));
    const bgDest = path.join(stage, "extensions", "background");
    fs.mkdirSync(bgDest, { recursive: true });
    for (const file of RUNTIME_BACKGROUND_FILES) {
      fs.copyFileSync(path.join(root, "extensions", "background", file), path.join(bgDest, file));
    }
    fs.writeFileSync(path.join(stage, "package.json"), JSON.stringify({ private: true, type: "module" }));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    createZip(stage, destination, { excludes: [], quiet: true });
    console.log(`Embedded DevTools runtime prepared for ${goos}-${goarch} (${copiedPkgCount} runtime packages)`);
    return destination;
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepareDevtoolsRuntime({ goos: process.argv[2], goarch: process.argv[3] });
