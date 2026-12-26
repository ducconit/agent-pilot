import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const artifactRoot = process.env.AGENT_PILOT_ARTIFACT_DIR || path.join(os.tmpdir(), "agent-pilot", "artifacts");

const forbiddenSystemPrefixes = [
  "/etc", "/private/etc", "/proc", "/sys", "/dev", "/boot", "/root",
  "/bin", "/sbin", "/usr", "/lib", "/system", "/library"
];

function resolveDeepestExistingPath(targetPath) {
  let cur = path.resolve(targetPath);
  const tail = [];
  for (;;) {
    try {
      const real = fsSync.realpathSync(cur);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch (_) {
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

export function isInsideAllowedRoot(candidatePath) {
  const roots = [process.cwd(), os.tmpdir(), artifactRoot, "/tmp", "/var/tmp", "/var/folders", "/private/tmp", "/private/var/folders"]
    .filter(Boolean)
    .flatMap((r) => {
      const res = path.resolve(r);
      try {
        return [res, fsSync.realpathSync(res)];
      } catch (_) {
        return [res];
      }
    });
  for (const root of roots) {
    const rel = path.relative(root, candidatePath);
    if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) {
      return true;
    }
  }
  return false;
}

export function validateSafeOutputPath(targetPath) {
  const resolved = path.resolve(targetPath);
  const candidates = [resolved];
  const deepest = resolveDeepestExistingPath(resolved);
  if (deepest && deepest !== resolved) {
    candidates.push(deepest);
  }
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    for (const forbidden of forbiddenSystemPrefixes) {
      if (lower === forbidden || lower.startsWith(forbidden + path.sep) || lower.startsWith(forbidden + "/")) {
        throw new Error(`Access denied: writing to sensitive system path "${resolved}" is not permitted`);
      }
    }
    const posixLower = lower.replace(/\\/g, "/").replace(/\/+/g, "/");
    if (posixLower.startsWith("c:/windows") || posixLower.startsWith("c:/program files")) {
      throw new Error(`Access denied: writing to sensitive system path "${resolved}" is not permitted`);
    }
    if (
      posixLower.includes("/.ssh/") || posixLower.endsWith("/.ssh") ||
      posixLower.includes("/.aws/") || posixLower.includes("/.gnupg/") ||
      posixLower.includes("/.kube/") || posixLower.includes("/.docker/") ||
      posixLower.includes("/.config/") || posixLower.includes("/.agent-pilot/") ||
      posixLower.includes("/.git/") || posixLower.endsWith("/.git") ||
      posixLower.includes("authorized_keys") ||
      posixLower.endsWith(".npmrc") || posixLower.endsWith(".netrc") ||
      posixLower.endsWith(".bashrc") || posixLower.endsWith(".zshrc") || posixLower.endsWith(".profile")
    ) {
      throw new Error(`Access denied: writing to sensitive user configuration "${resolved}" is not permitted`);
    }
    if (!isInsideAllowedRoot(candidate)) {
      throw new Error(`Access denied: writing outside workspace, temp, or artifact directory "${resolved}" is not permitted`);
    }
  }
  return resolved;
}

export async function validateSafeReadPath(targetPath, { maxBytes = 256 * 1024 * 1024 } = {}) {
  const resolved = path.resolve(targetPath);
  const stat = await fs.lstat(resolved);
  if (stat.isSymbolicLink()) {
    throw new Error(`Access denied: refusing to read symbolic link "${resolved}"`);
  }
  if (!stat.isFile()) {
    throw new Error(`Access denied: expected regular file "${resolved}"`);
  }
  const real = fsSync.realpathSync(resolved);
  const lower = real.toLowerCase().replace(/\\/g, "/").replace(/\/+/g, "/");
  for (const forbidden of forbiddenSystemPrefixes) {
    if (lower === forbidden || lower.startsWith(forbidden + "/")) {
      throw new Error(`Access denied: reading sensitive system path "${resolved}" is not permitted`);
    }
  }
  if (
    lower.includes("/.ssh/") || lower.includes("/.aws/") || lower.includes("/.gnupg/") ||
    lower.includes("/.kube/") || lower.includes("/.docker/") || lower.includes("/.git-credentials") ||
    lower.endsWith(".env") || lower.includes("/.env.") || lower.endsWith(".npmrc") || lower.endsWith(".netrc")
  ) {
    throw new Error(`Access denied: reading sensitive credential file "${resolved}" is not permitted`);
  }
  if (!isInsideAllowedRoot(real)) {
    throw new Error(`Access denied: reading outside workspace, temp, or artifact directory "${resolved}" is not permitted`);
  }
  if (stat.size > maxBytes) {
    throw new Error(`File "${resolved}" exceeds maximum allowed read size (${maxBytes} bytes)`);
  }
  return real;
}

export async function outputPath(requested, extension, prefix) {
  const allowed = (Array.isArray(extension) ? extension : [extension]).map((ext) => String(ext).toLowerCase());
  const defaultExt = allowed[0] || "";
  let destination;
  if (requested) {
    destination = validateSafeOutputPath(requested);
  } else {
    destination = path.resolve(path.join(artifactRoot, `${prefix}-${Date.now()}-${randomUUID().slice(0, 8)}${defaultExt}`));
  }
  const lowerDest = destination.toLowerCase();
  if (!allowed.some((ext) => lowerDest.endsWith(ext))) {
    throw new Error(`Output file must end with ${allowed.join(" or ")}`);
  }
  await fs.mkdir(path.dirname(destination), { recursive: true });
  return destination;
}
export async function writeArtifact(filePath, data, { overwrite = false } = {}) {
  if (!overwrite) {
    // Never silently overwrite a user's file when overwrite is not enabled.
    await fs.writeFile(filePath, data, { flag: "wx", mode: 0o600 });
    return { path: filePath, bytes: (await fs.stat(filePath)).size };
  }
  const normalized = path.resolve(filePath);
  if (normalized.includes(path.sep + ".git" + path.sep) || normalized.endsWith(path.sep + ".git")) {
    throw new Error(`Access denied: refusing to overwrite file inside .git "${normalized}"`);
  }
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symbolic link: ${filePath}`);
    }
    if (!stat.isFile()) {
      throw new Error(`Refusing to overwrite non-regular file: ${filePath}`);
    }
  } catch (err) {
    if (err?.code !== "ENOENT") {
      throw err;
    }
  }
  await fs.writeFile(filePath, data, { flag: "w", mode: 0o600 });
  return { path: filePath, bytes: (await fs.stat(filePath)).size };
}
export function boundedJSON(value, { maxItems = 50, maxDepth = 7 } = {}) {
  const seen = new WeakSet();
  function visit(item, depth) {
    if (typeof item === "bigint") return String(item);
    if (item === null || typeof item !== "object") return typeof item === "function" ? undefined : item;
    if (item instanceof Error) return { error: item.message };
    if (seen.has(item)) return "[reference]";
    if (depth >= maxDepth) return "[nested data; inspect saved artifact]";
    seen.add(item);
    if (item instanceof Map) return Object.fromEntries([...item].slice(0, maxItems).map(([key, val]) => [String(key), visit(val, depth + 1)]));
    if (item instanceof Set) return [...item].slice(0, maxItems).map(val => visit(val, depth + 1));
    if (Array.isArray(item)) return item.slice(0, maxItems).map(val => visit(val, depth + 1));
    return Object.fromEntries(Object.entries(item).filter(([key]) => !["parent", "children", "callTree"].includes(key)).map(([key, val]) => [key, visit(val, depth + 1)]));
  }
  return visit(value, 0);
}
