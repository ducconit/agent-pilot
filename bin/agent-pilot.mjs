#!/usr/bin/env node
/**
 * Agent Pilot - Zero-Dependency Cross-Platform Installer & Launcher
 *
 * Usage:
 *   npx -y github:ducconit/agent-pilot install [options]
 *   npx -y github:ducconit/agent-pilot mcp --mode code
 *
 * Options for `install`:
 *   --version <vX.Y.Z>   Release tag to download (default: v<package.json version>)
 *   --dir <path>         Bundle extraction directory
 *   --bin-dir <path>     Directory to install the native agent-pilot executable
 *   --no-service         Skip registering/restarting the background bridge daemon
 *   --no-skill           Skip running `agent-pilot skill install --force`
 *   --dry-run            Resolve URLs and paths without downloading or writing files
 *   -h, --help           Show help message
 */

import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_PATH = path.resolve(__dirname, "..", "package.json");
const REPO = "ducconit/agent-pilot";
const SAFE_TAG_RE = /^[a-zA-Z0-9._-]+$/;

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"));
    return pkg.version ? `v${String(pkg.version).replace(/^v/, "")}` : "v1.5.0";
  } catch {
    return "v1.5.0";
  }
}

export function resolvePlatformSpec(platform = process.platform, arch = process.arch, env = process.env, homeDir = os.homedir()) {
  if (platform === "linux" && arch === "x64") {
    return {
      osKey: "linux",
      binaryName: "agent-pilot",
      defaultBundleDir: path.join(homeDir, ".agent-pilot", "bundle"),
      defaultBinDir: path.join(homeDir, ".local", "bin"),
    };
  }
  if (platform === "darwin" && arch === "arm64") {
    return {
      osKey: "macos",
      binaryName: "agent-pilot",
      defaultBundleDir: path.join(homeDir, ".agent-pilot", "bundle"),
      defaultBinDir: path.join(homeDir, ".local", "bin"),
    };
  }
  if (platform === "win32" && arch === "x64") {
    const localAppData = env.LOCALAPPDATA || path.join(homeDir, "AppData", "Local");
    return {
      osKey: "windows",
      binaryName: "agent-pilot.exe",
      defaultBundleDir: path.join(localAppData, "AgentPilot", "bundle"),
      defaultBinDir: path.join(localAppData, "Programs", "agent-pilot"),
    };
  }
  throw new Error(
    `Unsupported platform: ${platform}-${arch}. Supported release bundles: linux-x64, darwin-arm64, win32-x64.`
  );
}

export function parseInstallerArgs(argv, defaultVersion = readPackageVersion()) {
  if (argv.length === 0 || (argv.length === 1 && (argv[0] === "-h" || argv[0] === "--help"))) {
    return { mode: "help" };
  }
  if (argv[0] !== "install") {
    return { mode: "passthrough", forwardArgs: argv };
  }

  const opts = {
    mode: "install",
    version: defaultVersion,
    bundleDir: "",
    binDir: "",
    noService: false,
    noSkill: false,
    dryRun: false,
  };

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      return { mode: "help" };
    }
    if (arg === "--no-service") {
      opts.noService = true;
    } else if (arg === "--no-skill") {
      opts.noSkill = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--version" || arg.startsWith("--version=")) {
      const raw = arg === "--version" ? argv[++i] : arg.slice("--version=".length);
      if (!raw || !SAFE_TAG_RE.test(raw)) {
        throw new Error(`Invalid --version value: ${JSON.stringify(raw)}`);
      }
      opts.version = raw === "latest" ? "latest" : (raw.startsWith("v") ? raw : `v${raw}`);
    } else if (arg === "--dir" || arg.startsWith("--dir=")) {
      const raw = arg === "--dir" ? argv[++i] : arg.slice("--dir=".length);
      if (!raw) throw new Error("--dir requires a directory path");
      opts.bundleDir = raw;
    } else if (arg === "--bin-dir" || arg.startsWith("--bin-dir=")) {
      const raw = arg === "--bin-dir" ? argv[++i] : arg.slice("--bin-dir=".length);
      if (!raw) throw new Error("--bin-dir requires a directory path");
      opts.binDir = raw;
    } else {
      throw new Error(`Unknown install option: ${arg}`);
    }
  }
  return opts;
}

export function parseChecksum(checksumsText, assetName) {
  const target = assetName.toLowerCase();
  for (const rawLine of String(checksumsText || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const [, hash, fileField] = match;
    const normalized = path.posix.basename(fileField.trim().replace(/\\/g, "/")).toLowerCase();
    if (normalized === target) {
      return hash.toLowerCase();
    }
  }
  return null;
}

export function verifySha256(buffer, expectedHex) {
  const actual = crypto.createHash("sha256").update(buffer).digest("hex").toLowerCase();
  const expected = String(expectedHex || "").trim().toLowerCase();
  if (!expected || expected.length !== 64) {
    throw new Error("Missing or invalid expected SHA-256 checksum");
  }
  if (actual !== expected) {
    throw new Error(`SHA-256 checksum mismatch (expected ${expected}, got ${actual})`);
  }
  return actual;
}

function assertSafeZipEntryPath(destRoot, rawEntryName) {
  const normalizedName = rawEntryName.replace(/\\/g, "/");
  if (
    !normalizedName ||
    normalizedName.startsWith("/") ||
    /^[a-zA-Z]:/.test(normalizedName) ||
    normalizedName.includes("\0")
  ) {
    throw new Error(`Unsafe zip entry path rejected: ${rawEntryName}`);
  }
  const segments = normalizedName.split("/");
  if (segments.some((seg) => seg === "..")) {
    throw new Error(`Zip Slip path traversal rejected: ${rawEntryName}`);
  }
  const resolvedDest = path.resolve(destRoot);
  const resolvedTarget = path.resolve(resolvedDest, normalizedName);
  if (resolvedTarget !== resolvedDest && !resolvedTarget.startsWith(resolvedDest + path.sep)) {
    throw new Error(`Zip entry escapes destination directory: ${rawEntryName}`);
  }
  return resolvedTarget;
}

/**
 * Pure-Node ZIP extractor supporting Store (0) and Deflate (8) entries.
 * Fails closed on path traversal (Zip Slip) or malformed headers.
 */
export function extractZipBuffer(zipBuffer, destDir) {
  const buf = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer);
  if (buf.length < 22) {
    throw new Error("Invalid ZIP archive: file too short");
  }

  // Locate End of Central Directory (0x06054b50) within trailing 64 KiB + 22 B.
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid ZIP archive: End of Central Directory not found");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset + 0 > buf.length) {
    throw new Error("Invalid ZIP archive: central directory offset out of bounds");
  }

  fs.mkdirSync(destDir, { recursive: true });
  const extracted = [];
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Invalid ZIP archive: bad central directory header at entry ${idx}`);
    }
    const compression = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const externalAttrs = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    const targetPath = assertSafeZipEntryPath(destDir, entryName);
    if (entryName.endsWith("/") || entryName.endsWith("\\")) {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP archive: bad local header for ${entryName}`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`Invalid ZIP archive: truncated data for ${entryName}`);
    }

    const compressed = buf.subarray(dataStart, dataEnd);
    let content;
    if (compression === 0) {
      content = compressed;
    } else if (compression === 8) {
      content = zlib.inflateRawSync(compressed);
    } else {
      throw new Error(`Unsupported ZIP compression method ${compression} for ${entryName}`);
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, content);
    if (process.platform !== "win32") {
      const mode = (externalAttrs >>> 16) & 0o777;
      if (mode !== 0) {
        fs.chmodSync(targetPath, mode);
      }
    }
    extracted.push(targetPath);
  }
  return extracted;
}

function findBundleRoot(extractedDir, binaryName) {
  const direct = path.join(extractedDir, "skills", "agent-pilot", "scripts", binaryName);
  if (fs.existsSync(direct)) {
    return extractedDir;
  }
  for (const entry of fs.readdirSync(extractedDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(extractedDir, entry.name);
    if (fs.existsSync(path.join(candidate, "skills", "agent-pilot", "scripts", binaryName))) {
      return candidate;
    }
  }
  throw new Error(`Could not locate skills/agent-pilot/scripts/${binaryName} inside extracted bundle`);
}

function atomicCopyExecutable(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp.${process.pid}.${Date.now()}`;
  fs.copyFileSync(src, tmp);
  if (process.platform !== "win32") {
    fs.chmodSync(tmp, 0o755);
  }
  try {
    fs.renameSync(tmp, dest);
  } catch {
    fs.copyFileSync(tmp, dest);
    try { fs.unlinkSync(tmp); } catch {}
  }
}

async function resolveTagAndBaseUrl(version) {
  if (process.env.AGENT_PILOT_RELEASE_BASE_URL) {
    const base = process.env.AGENT_PILOT_RELEASE_BASE_URL.replace(/\/+$/, "");
    const tag = version === "latest" ? readPackageVersion() : version;
    return { tag, baseUrl: base };
  }
  if (version === "latest") {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "agent-pilot-installer" },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      throw new Error(`Failed to resolve latest release from GitHub API: HTTP ${res.status}`);
    }
    const data = await res.json();
    const tag = String(data.tag_name || "").trim();
    if (!tag || !SAFE_TAG_RE.test(tag)) {
      throw new Error(`Unexpected tag_name from GitHub API: ${JSON.stringify(tag)}`);
    }
    return { tag, baseUrl: `https://github.com/${REPO}/releases/download/${tag}` };
  }
  return { tag: version, baseUrl: `https://github.com/${REPO}/releases/download/${version}` };
}

async function fetchBuffer(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "agent-pilot-installer" },
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status} ${res.statusText}): ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function downloadAndInstallBundle(opts = {}) {
  const spec = opts.spec || resolvePlatformSpec();
  const requestedVersion = opts.version || readPackageVersion();
  const bundleDir = path.resolve(opts.bundleDir || spec.defaultBundleDir);
  const binDir = path.resolve(opts.binDir || spec.defaultBinDir);
  const log = opts.logToStderr ? (...a) => console.error(...a) : (...a) => console.log(...a);

  const { tag, baseUrl } = await resolveTagAndBaseUrl(requestedVersion);
  const assetName = `agent-pilot-${tag}-${spec.osKey}.zip`;
  const zipUrl = `${baseUrl}/${assetName}`;
  const sumsUrl = `${baseUrl}/checksums.txt`;
  const installedBin = path.join(binDir, spec.binaryName);

  if (opts.dryRun) {
    log(`Dry run (nothing downloaded or written):`);
    log(`  OS/Arch    : ${process.platform}-${process.arch} (${spec.osKey})`);
    log(`  Release    : ${tag}`);
    log(`  Bundle URL : ${zipUrl}`);
    log(`  Checksums  : ${sumsUrl}`);
    log(`  Bundle dir : ${bundleDir}`);
    log(`  Binary dst : ${installedBin}`);
    return { tag, assetName, zipUrl, sumsUrl, bundleDir, installedBin, extensionsDir: path.join(bundleDir, "extensions"), dryRun: true };
  }

  log(`Downloading ${assetName} and checksums.txt (${tag})...`);
  const [sumsBuf, zipBuf] = await Promise.all([fetchBuffer(sumsUrl), fetchBuffer(zipUrl)]);
  const expectedHash = parseChecksum(sumsBuf.toString("utf8"), assetName);
  if (!expectedHash) {
    throw new Error(`Checksum entry for ${assetName} not found in checksums.txt`);
  }
  const actualHash = verifySha256(zipBuf, expectedHash);
  log(`Verified SHA-256: ${actualHash.slice(0, 16)}...`);

  fs.mkdirSync(path.dirname(bundleDir), { recursive: true });
  const stageDir = fs.mkdtempSync(path.join(path.dirname(bundleDir), ".agent-pilot-stage-"));
  try {
    extractZipBuffer(zipBuf, stageDir);
    const extractedRoot = findBundleRoot(stageDir, spec.binaryName);

    if (process.platform === "darwin") {
      try { spawnSync("xattr", ["-dr", "com.apple.quarantine", extractedRoot], { stdio: "ignore" }); } catch {}
    }

    fs.rmSync(bundleDir, { recursive: true, force: true });
    fs.renameSync(extractedRoot, bundleDir);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }

  const srcBin = path.join(bundleDir, "skills", "agent-pilot", "scripts", spec.binaryName);
  atomicCopyExecutable(srcBin, installedBin);
  const extensionsDir = path.join(bundleDir, "extensions");

  if (!opts.noService) {
    const svc = spawnSync(installedBin, ["service", "install"], { stdio: opts.logToStderr ? "ignore" : "inherit" });
    if (svc.status === 0) {
      spawnSync(installedBin, ["service", "restart"], { stdio: opts.logToStderr ? "ignore" : "inherit" });
    } else {
      log(`Note: background service setup skipped/returned ${svc.status ?? "error"} (run "${installedBin} service install" manually if needed).`);
    }
  }

  if (!opts.noSkill) {
    const sk = spawnSync(installedBin, ["skill", "install", "--force"], { stdio: opts.logToStderr ? "ignore" : "inherit" });
    if (sk.status !== 0) {
      log(`Note: skill install returned ${sk.status ?? "error"} (run "${installedBin} skill install --force" manually if needed).`);
    }
  }

  log("");
  log(`Agent Pilot ${tag} installed successfully!`);
  log(`  Binary     : ${installedBin}`);
  log(`  Extensions : ${extensionsDir}`);
  log("");
  log("Next steps:");
  log(`  1. Open chrome://extensions -> Developer mode -> Load unpacked -> select: ${extensionsDir}`);
  log("  2. Add recommended MCP Code Mode config to your AI client:");
  log(JSON.stringify({
    mcpServers: {
      "agent-pilot": {
        command: installedBin,
        args: ["mcp", "--mode", "code"],
        env: { AGENT_PILOT_PORT: "58765" },
      },
    },
  }, null, 2));

  return { tag, assetName, zipUrl, sumsUrl, bundleDir, installedBin, extensionsDir, sha256: actualHash };
}

function findExistingBinary(spec) {
  const candidates = [
    path.join(spec.defaultBinDir, spec.binaryName),
    path.join(spec.defaultBundleDir, "skills", "agent-pilot", "scripts", spec.binaryName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const probe = spawnSync(spec.binaryName, ["--version"], { stdio: "ignore" });
  if (probe.status === 0) {
    return spec.binaryName;
  }
  return null;
}

function printHelp() {
  console.log(`Agent Pilot Installer & Launcher (${readPackageVersion()})

Usage:
  npx -y github:${REPO} install [options]
  npx -y github:${REPO} mcp --mode code
  npx -y github:${REPO} <cli-command> [args...]

Install options:
  --version <vX.Y.Z|latest>   Release tag to download (default: ${readPackageVersion()})
  --dir <path>                Bundle extraction directory
  --bin-dir <path>            Binary installation directory
  --no-service                Skip registering/starting background daemon
  --no-skill                  Skip installing the agent-pilot skill
  --dry-run                   Print resolved URLs and target paths only
  -h, --help                  Show this help`);
}

async function main() {
  const parsed = parseInstallerArgs(process.argv.slice(2));
  if (parsed.mode === "help") {
    printHelp();
    return;
  }
  if (parsed.mode === "install") {
    await downloadAndInstallBundle(parsed);
    return;
  }

  const spec = resolvePlatformSpec();
  let binary = findExistingBinary(spec);
  if (!binary) {
    const installed = await downloadAndInstallBundle({
      spec,
      noService: true,
      noSkill: true,
      logToStderr: true,
    });
    binary = installed.installedBin;
  }

  const child = spawnSync(binary, parsed.forwardArgs, { stdio: "inherit" });
  process.exit(child.status ?? (child.error ? 1 : 0));
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
}

if (isDirectRun()) {
  main().catch((err) => {
    console.error(`Error: ${err?.message || err}`);
    process.exit(1);
  });
}
