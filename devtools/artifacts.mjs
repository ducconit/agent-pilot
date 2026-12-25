import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const artifactRoot = process.env.AGENT_PILOT_ARTIFACT_DIR || path.join(os.homedir(), ".agent-pilot", "artifacts");

const forbiddenSystemPrefixes = [
  "/etc", "/proc", "/sys", "/dev", "/boot", "/root",
  "/bin", "/sbin", "/usr", "/lib"
];

export function validateSafeOutputPath(targetPath) {
  const resolved = path.resolve(targetPath);
  for (const forbidden of forbiddenSystemPrefixes) {
    if (resolved === forbidden || resolved.startsWith(forbidden + path.sep) || resolved.startsWith(forbidden + "/")) {
      throw new Error(`Access denied: writing to sensitive system path "${resolved}" is not permitted`);
    }
  }
  const lower = resolved.toLowerCase();
  if (
    lower.includes(path.sep + ".ssh" + path.sep) || lower.endsWith(path.sep + ".ssh") ||
    lower.includes("authorized_keys") ||
    lower.endsWith(".bashrc") || lower.endsWith(".zshrc") || lower.endsWith(".profile")
  ) {
    throw new Error(`Access denied: writing to sensitive user configuration "${resolved}" is not permitted`);
  }
  return resolved;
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
