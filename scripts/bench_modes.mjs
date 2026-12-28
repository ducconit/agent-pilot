#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MIN_AGENT_PILOT_VERSION = "v2.0.0";

function parseSemver(ver) {
  const m = String(ver ?? "")
    .trim()
    .match(/^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) {
    throw new Error(`Invalid Agent Pilot semver "${ver}"`);
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] || "",
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (const k of ["major", "minor", "patch"]) {
    if (pa[k] !== pb[k]) return pa[k] < pb[k] ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

export function assertMinAgentPilotVersion(
  version,
  minVersion = MIN_AGENT_PILOT_VERSION,
) {
  if (compareSemver(version, minVersion) < 0) {
    throw new Error(
      `Agent Pilot version "${version}" is below minimum supported version ${minVersion}`,
    );
  }
  return version;
}

export function renderCanvasAppHtml({ durationSec = 30 } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Agent Pilot Benchmark — Moving Canvas Target</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #090d16;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      user-select: none;
    }
    .hud {
      width: 800px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 8px;
      font-size: 14px;
    }
    .hud b { color: #38bdf8; }
    canvas {
      display: block;
      width: 800px;
      height: 500px;
      border: 2px solid #334155;
      border-radius: 8px;
      background: #0f172a;
      cursor: crosshair;
    }
  </style>
</head>
<body>
  <div class="hud">
    <span>MODE: <b>CANVAS</b></span>
    <span>Hits: <b id="hud-score">0</b></span>
    <span>Misses: <b id="hud-misses">0</b></span>
    <span>Speed: <b id="hud-speed">45</b> px/s</span>
    <span>Radius: <b id="hud-radius">28</b> px</span>
    <span>Window: <b id="hud-timer">${Number(durationSec)}</b>s</span>
  </div>
  <canvas id="arena-canvas" width="800" height="500"></canvas>
  <script>
    (() => {
      const canvas = document.getElementById("arena-canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const hudScore = document.getElementById("hud-score");
      const hudMisses = document.getElementById("hud-misses");
      const hudSpeed = document.getElementById("hud-speed");
      const hudRadius = document.getElementById("hud-radius");

      const W = canvas.width;
      const H = canvas.height;
      let score = 0;
      let misses = 0;
      let radius = 28;
      let speed = 45;
      let angle = Math.random() * Math.PI * 2;
      let tx = 400;
      let ty = 250;
      let vx = Math.cos(angle) * speed;
      let vy = Math.sin(angle) * speed;
      let flashRing = null;

      function respawnTarget(prevX, prevY) {
        const pad = radius + 16;
        let nx = tx;
        let ny = ty;
        for (let attempt = 0; attempt < 24; attempt++) {
          const cx = pad + Math.random() * (W - pad * 2);
          const cy = pad + Math.random() * (H - pad * 2);
          if (Math.hypot(cx - prevX, cy - prevY) >= 120) {
            nx = cx;
            ny = cy;
            break;
          }
        }
        tx = nx;
        ty = ny;
        radius = Math.max(14, 28 - Math.floor(score / 8));
        speed = Math.min(420, 45 + score * 12);
        angle = Math.random() * Math.PI * 2;
        vx = Math.cos(angle) * speed;
        vy = Math.sin(angle) * speed;
      }

      respawnTarget(-999, -999);

      function updateHud() {
        hudScore.textContent = String(score);
        hudMisses.textContent = String(misses);
        hudSpeed.textContent = String(Math.round(speed));
        hudRadius.textContent = String(radius);
      }
      updateHud();

      function drawFrame(now) {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, W, H);

        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 1;
        for (let gx = 40; gx < W; gx += 40) {
          ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
        }
        for (let gy = 40; gy < H; gy += 40) {
          ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
        }

        if (flashRing && now < flashRing.until) {
          ctx.beginPath();
          ctx.arc(flashRing.x, flashRing.y, radius + 10, 0, Math.PI * 2);
          ctx.strokeStyle = flashRing.color;
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(tx, ty, radius, 0, Math.PI * 2);
        ctx.fillStyle = "#ff3b30";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(4, Math.floor(radius * 0.28)), 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }

      canvas.addEventListener("pointerdown", (ev) => {
        const rect = canvas.getBoundingClientRect();
        const cx = (ev.clientX - rect.left) * (W / rect.width);
        const cy = (ev.clientY - rect.top) * (H / rect.height);
        const dist = Math.hypot(cx - tx, cy - ty);
        const now = performance.now();
        if (dist <= radius + 2) {
          score += 1;
          flashRing = { x: tx, y: ty, color: "#22c55e", until: now + 180 };
          respawnTarget(tx, ty);
        } else {
          misses += 1;
          flashRing = { x: cx, y: cy, color: "#f59e0b", until: now + 180 };
        }
        updateHud();
        drawFrame(now);
      });

      let lastTs = performance.now();
      function frame(now) {
        const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
        lastTs = now;

        tx += vx * dt;
        ty += vy * dt;
        const pad = radius + 6;
        if (tx < pad) { tx = pad; vx = Math.abs(vx); }
        else if (tx > W - pad) { tx = W - pad; vx = -Math.abs(vx); }
        if (ty < pad) { ty = pad; vy = Math.abs(vy); }
        else if (ty > H - pad) { ty = H - pad; vy = -Math.abs(vy); }

        drawFrame(now);
        requestAnimationFrame(frame);
      }
      drawFrame(performance.now());
      requestAnimationFrame(frame);
    })();
  </script>
</body>
</html>`;
}

export function renderObfuscatedHtmlAppHtml({ durationSec = 30 } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Agent Pilot Benchmark — Obfuscated HTML Target</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #090d16;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      user-select: none;
    }
    .hud {
      width: 800px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 8px;
      font-size: 14px;
    }
    .hud b { color: #34d399; }
    main {
      position: relative;
      width: 800px;
      height: 500px;
      border: 2px solid #334155;
      border-radius: 8px;
      background: #0f172a;
      overflow: hidden;
    }
    main > button {
      position: absolute;
      left: 0;
      top: 0;
      width: 76px;
      height: 36px;
      border-radius: 999px;
      font-family: inherit;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      border: 2px solid #475569;
      background: #1e293b;
      color: #94a3b8;
      will-change: transform;
    }
  </style>
</head>
<body>
  <div class="hud">
    <span>MODE: <b>OBFUSCATED-HTML</b></span>
    <span>Hits: <b data-hud="score">0</b></span>
    <span>Misses: <b data-hud="misses">0</b></span>
    <span>Speed: <b data-hud="speed">40</b> px/s</span>
    <span>Nodes: <b data-hud="nodes">15</b></span>
    <span>Window: <b data-hud="timer">${Number(durationSec)}</b>s</span>
  </div>
  <main id="_init_arena" class="c_init"></main>
  <script>
    (() => {
      const arena = document.querySelector("main");
      const hudScore = document.querySelector('[data-hud="score"]');
      const hudMisses = document.querySelector('[data-hud="misses"]');
      const hudSpeed = document.querySelector('[data-hud="speed"]');

      const W = 800;
      const H = 500;
      const BW = 76;
      const BH = 36;
      const TOTAL = 15;
      const DECOY_LABELS = ["SKIP", "WAIT", "NOPE", "IDLE", "VOID", "NULL", "TRAP"];

      let score = 0;
      let misses = 0;
      let speed = 40;
      const items = [];

      function randHex(len) {
        const chars = "0123456789abcdef";
        let s = "";
        for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
        return s;
      }

      function obfuscateDom() {
        arena.id = "_" + randHex(6);
        arena.className = "a_" + randHex(5) + " g_" + randHex(4);
        const order = [...items].sort(() => Math.random() - 0.5);
        for (const item of order) {
          item.el.id = "_" + randHex(6);
          item.el.className = "c_" + randHex(5) + " m_" + randHex(4);
          arena.appendChild(item.el);
        }
      }

      function placeRandomly(item, prevX, prevY) {
        const pad = 14;
        for (let attempt = 0; attempt < 24; attempt++) {
          const nx = pad + Math.random() * (W - BW - pad * 2);
          const ny = pad + Math.random() * (H - BH - pad * 2);
          if (Math.hypot(nx - prevX, ny - prevY) >= 120) {
            item.x = nx;
            item.y = ny;
            break;
          }
        }
        const a = Math.random() * Math.PI * 2;
        const spd = item.isTarget ? speed : Math.max(24, speed * 0.7);
        item.vx = Math.cos(a) * spd;
        item.vy = Math.sin(a) * spd;
        item.el.style.transform = "translate3d(" + item.x.toFixed(1) + "px, " + item.y.toFixed(1) + "px, 0)";
      }

      function updateHud() {
        hudScore.textContent = String(score);
        hudMisses.textContent = String(misses);
        hudSpeed.textContent = String(Math.round(speed));
      }

      for (let i = 0; i < TOTAL; i++) {
        const isTarget = i === 0;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = isTarget ? "HIT" : DECOY_LABELS[i % DECOY_LABELS.length];
        if (isTarget) {
          btn.style.background = "#10b981";
          btn.style.borderColor = "#ecfdf5";
          btn.style.color = "#052e16";
          btn.style.zIndex = "10";
        }
        const item = { el: btn, isTarget, x: 40 + i * 35, y: 40 + (i % 5) * 70, vx: 30, vy: 30 };
        placeRandomly(item, -999, -999);
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (item.isTarget) {
            score += 1;
            speed = Math.min(380, 40 + score * 12);
            for (const it of items) {
              placeRandomly(it, it.x, it.y);
            }
            obfuscateDom();
          } else {
            misses += 1;
          }
          updateHud();
        });
        items.push(item);
      }

      arena.addEventListener("click", () => {
        misses += 1;
        updateHud();
      });

      obfuscateDom();
      updateHud();

      let lastTs = performance.now();
      function tick(now) {
        const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
        lastTs = now;
        const pad = 8;
        for (const it of items) {
          it.x += it.vx * dt;
          it.y += it.vy * dt;
          if (it.x < pad) { it.x = pad; it.vx = Math.abs(it.vx); }
          else if (it.x > W - BW - pad) { it.x = W - BW - pad; it.vx = -Math.abs(it.vx); }
          if (it.y < pad) { it.y = pad; it.vy = Math.abs(it.vy); }
          else if (it.y > H - BH - pad) { it.y = H - BH - pad; it.vy = -Math.abs(it.vy); }
          it.el.style.transform = "translate3d(" + it.x.toFixed(1) + "px, " + it.y.toFixed(1) + "px, 0)";
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })();
  </script>
</body>
</html>`;
}

export function startBenchmarkServer({ durationSec = 30 } = {}) {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (reqUrl.pathname === "/canvas") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(renderCanvasAppHtml({ durationSec }));
      return;
    }
    if (reqUrl.pathname === "/html-obfuscated") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(renderObfuscatedHtmlAppHtml({ durationSec }));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

export function parseHitRefFromSnapshot(snapshotOutput) {
  if (!snapshotOutput) return null;
  let data = snapshotOutput;
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        data = JSON.parse(trimmed);
      } catch {
        data = snapshotOutput;
      }
    }
  }
  if (data && typeof data === "object") {
    const nodes = Array.isArray(data.nodes) ? data.nodes : Array.isArray(data) ? data : [];
    const hitNode = nodes.find(
      (n) =>
        n &&
        n.ref &&
        String(n.name ?? "").trim() === "HIT" &&
        (!n.role || String(n.role).toLowerCase() === "button"),
    );
    if (hitNode) return String(hitNode.ref);
    if (typeof data.text === "string") data = data.text;
  }
  if (typeof data === "string") {
    for (const line of data.split(/\r?\n/)) {
      if (/\bbutton\b/i.test(line) && /["']HIT["']|\bHIT\b/.test(line)) {
        const m = line.match(/(@\d+)\b/);
        if (m) return m[1];
      }
    }
  }
  return null;
}

export async function checkLocalAgentPilotVersion({
  probeFn = async () => {
    const { stdout, stderr } = await execFileAsync("agent-pilot", ["--version"], {
      encoding: "utf8",
      timeout: 5000,
    });
    return `${stdout}\n${stderr}`;
  },
} = {}) {
  const out = await probeFn();
  const m = String(out).match(/\b(v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/);
  if (!m) {
    throw new Error(`Could not detect Agent Pilot version from output: ${String(out).trim()}`);
  }
  return assertMinAgentPilotVersion(m[1], MIN_AGENT_PILOT_VERSION);
}

const CANVAS_SCAN_EXPR = `(() => {
  const c = document.getElementById("arena-canvas");
  if (!c) return null;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const w = c.width, h = c.height;
  const data = ctx.getImageData(0, 0, w, h).data;
  let sx = 0, sy = 0, cnt = 0;
  for (let y = 0; y < h; y += 4) {
    const row = y * w * 4;
    for (let x = 0; x < w; x += 4) {
      const i = row + x * 4;
      if (data[i] > 220 && data[i + 1] < 85 && data[i + 2] < 80) {
        sx += x; sy += y; cnt += 1;
      }
    }
  }
  if (!cnt) return null;
  const rect = c.getBoundingClientRect();
  return {
    x: rect.left + (sx / cnt) * (rect.width / w),
    y: rect.top + (sy / cnt) * (rect.height / h)
  };
})()`;

const CANVAS_HUD_EXPR = `(() => ({
  hits: Number(document.getElementById("hud-score")?.textContent || 0),
  misses: Number(document.getElementById("hud-misses")?.textContent || 0),
  speed: Number(document.getElementById("hud-speed")?.textContent || 0)
}))()`;

const HTML_HUD_EXPR = `(() => ({
  hits: Number(document.querySelector('[data-hud="score"]')?.textContent || 0),
  misses: Number(document.querySelector('[data-hud="misses"]')?.textContent || 0),
  speed: Number(document.querySelector('[data-hud="speed"]')?.textContent || 0)
}))()`;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function summarizeRun({ app, mode, durationSec, hud, cycles, latencies, errors, calls, subprocesses }) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const avgMs = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
  const hits = hud?.hits ?? 0;
  const misses = hud?.misses ?? 0;
  const totalClicks = hits + misses;
  const accuracyPct = totalClicks > 0 ? (hits / totalClicks) * 100 : 0;
  return {
    app,
    mode,
    durationSec,
    hits,
    misses,
    accuracyPct: Number(accuracyPct.toFixed(1)),
    hitsPerSec: Number((hits / durationSec).toFixed(2)),
    finalSpeed: hud?.speed ?? 0,
    cycles,
    calls,
    subprocesses,
    avgMs: Number(avgMs.toFixed(1)),
    p50Ms: Number(percentile(sorted, 0.5).toFixed(1)),
    p95Ms: Number(percentile(sorted, 0.95).toFixed(1)),
    errors: errors.length,
    firstError: errors[0] || null,
  };
}

function createMcpStdioClient(mode, env) {
  const child = spawn("agent-pilot", ["mcp", "--mode", mode], {
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "";
  let nextId = 1;
  const pending = new Map();
  let stderrTail = "";

  child.stderr.on("data", (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1000);
  });

  child.stdout.on("data", (chunk) => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && pending.has(msg.id)) {
          const { resolve, reject } = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch {
        // ignore non-JSON line
      }
    }
  });

  child.on("exit", (code) => {
    for (const { reject } of pending.values()) {
      reject(new Error(`MCP server (${mode}) exited (${code}): ${stderrTail}`));
    }
    pending.clear();
  });

  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  const notify = (method, params) => {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  };

  const callTool = async (name, args) => {
    const res = await rpc("tools/call", { name, arguments: args });
    if (res?.isError) {
      const txt = res?.content?.[0]?.text || JSON.stringify(res);
      throw new Error(txt);
    }
    const txt = res?.content?.[0]?.text ?? "";
    if (!txt) return res;
    try {
      return JSON.parse(txt);
    } catch {
      return txt;
    }
  };

  return {
    async init(clientName) {
      await rpc("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: clientName, version: "1.0.0" },
      });
      notify("notifications/initialized", {});
    },
    callTool,
    close() {
      try {
        child.kill();
      } catch {
        // ignore
      }
    },
  };
}

async function runCliBench({ app, url, durationSec }) {
  const env = {
    ...process.env,
    AGENT_PILOT_AGENT_NAME: `Bench-CLI-${app}`,
    AGENT_PILOT_AGENT_ID: `bench-cli-${app}-${Date.now()}`,
  };
  let subprocesses = 0;
  let calls = 0;
  let cycles = 0;
  const latencies = [];
  const errors = [];
  let ctxId = null;

  const runCmd = async (args) => {
    subprocesses += 1;
    calls += 1;
    const { stdout } = await execFileAsync("agent-pilot", args, {
      env,
      encoding: "utf8",
      timeout: 25000,
    });
    return stdout.trim();
  };

  let hud = { hits: 0, misses: 0, speed: 0 };
  try {
    const ctxRaw = await runCmd([
      "devtools",
      "context-create",
      "--params",
      JSON.stringify({ name: `cli-${app}`, headless: false }),
    ]);
    ctxId = JSON.parse(ctxRaw).contextId;

    const openRaw = await runCmd([
      "open",
      url,
      "--context-id",
      ctxId,
      "--format",
      "json",
    ]);
    const tabId = JSON.parse(openRaw).tabId;

    const deadline = Date.now() + durationSec * 1000;
    while (Date.now() < deadline) {
      const t0 = performance.now();
      try {
        if (app === "canvas") {
          const evalOut = await runCmd([
            "evaluate",
            CANVAS_SCAN_EXPR,
            "-t",
            String(tabId),
            "--format",
            "json",
          ]);
          const pos = evalOut ? JSON.parse(evalOut) : null;
          if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
            await runCmd([
              "click",
              "--x",
              String(Math.round(pos.x)),
              "--y",
              String(Math.round(pos.y)),
              "-t",
              String(tabId),
              "--via",
              "cdp",
              "--format",
              "json",
            ]);
          }
        } else {
          const snapOut = await runCmd([
            "snapshot",
            "-t",
            String(tabId),
            "--format",
            "json",
          ]);
          const ref = parseHitRefFromSnapshot(snapOut);
          if (ref) {
            await runCmd([
              "click",
              ref,
              "-t",
              String(tabId),
              "--via",
              "cdp",
              "--format",
              "json",
            ]);
          }
        }
        cycles += 1;
        latencies.push(performance.now() - t0);
      } catch (err) {
        errors.push(String(err.message || err).slice(0, 160));
      }
    }

    const hudExpr = app === "canvas" ? CANVAS_HUD_EXPR : HTML_HUD_EXPR;
    const hudOut = await runCmd([
      "evaluate",
      hudExpr,
      "-t",
      String(tabId),
      "--format",
      "json",
    ]);
    hud = JSON.parse(hudOut);
  } finally {
    if (ctxId) {
      try {
        await execFileAsync(
          "agent-pilot",
          [
            "devtools",
            "context-close",
            "--params",
            JSON.stringify({ contextId: ctxId }),
          ],
          { env, timeout: 10000 },
        );
      } catch {
        // ignore cleanup failure
      }
    }
  }

  return summarizeRun({
    app,
    mode: "cli",
    durationSec,
    hud,
    cycles,
    latencies,
    errors,
    calls,
    subprocesses,
  });
}

async function runMcpClassicBench({ app, url, durationSec }) {
  const env = {
    ...process.env,
    AGENT_PILOT_AGENT_NAME: `Bench-Classic-${app}`,
    AGENT_PILOT_AGENT_ID: `bench-classic-${app}-${Date.now()}`,
  };
  const mcp = createMcpStdioClient("classic", env);
  let calls = 0;
  let cycles = 0;
  const latencies = [];
  const errors = [];
  let ctxId = null;
  let hud = { hits: 0, misses: 0, speed: 0 };

  const tool = async (name, args) => {
    calls += 1;
    return mcp.callTool(name, args);
  };

  try {
    await mcp.init(`Bench-Classic-${app}`);
    const ctx = await tool("browser_create_context", {
      name: `classic-${app}`,
      headless: false,
    });
    ctxId = ctx.contextId;
    const opened = await tool("browser_open_tab", {
      contextId: ctxId,
      url,
    });
    const tabId = opened.tabId ?? opened.id;

    const deadline = Date.now() + durationSec * 1000;
    while (Date.now() < deadline) {
      const t0 = performance.now();
      try {
        if (app === "canvas") {
          const pos = await tool("browser_evaluate", {
            contextId: ctxId,
            tabId,
            expression: CANVAS_SCAN_EXPR,
          });
          const coords = pos?.result ?? pos;
          if (coords && typeof coords.x === "number" && typeof coords.y === "number") {
            await tool("browser_click", {
              contextId: ctxId,
              tabId,
              x: coords.x,
              y: coords.y,
              via: "cdp",
            });
          }
        } else {
          const snap = await tool("browser_snapshot", {
            contextId: ctxId,
            tabId,
            format: "json",
          });
          const ref = parseHitRefFromSnapshot(snap);
          if (ref) {
            await tool("browser_click", {
              contextId: ctxId,
              tabId,
              selector: ref,
              via: "cdp",
            });
          }
        }
        cycles += 1;
        latencies.push(performance.now() - t0);
      } catch (err) {
        errors.push(String(err.message || err).slice(0, 160));
      }
    }

    const hudRes = await tool("browser_evaluate", {
      contextId: ctxId,
      tabId,
      expression: app === "canvas" ? CANVAS_HUD_EXPR : HTML_HUD_EXPR,
    });
    hud = hudRes?.result ?? hudRes;
  } finally {
    if (ctxId) {
      try {
        await mcp.callTool("browser_close_context", { contextId: ctxId });
      } catch {
        // ignore
      }
    }
    mcp.close();
  }

  return summarizeRun({
    app,
    mode: "mcp-classic",
    durationSec,
    hud,
    cycles,
    latencies,
    errors,
    calls,
    subprocesses: 1,
  });
}

async function runMcpCodeModeBench({ app, url, durationSec }) {
  const env = {
    ...process.env,
    AGENT_PILOT_AGENT_NAME: `Bench-CodeMode-${app}`,
    AGENT_PILOT_AGENT_ID: `bench-codemode-${app}-${Date.now()}`,
  };
  const mcp = createMcpStdioClient("code", env);
  let roundTrips = 0;
  let internalCalls = 0;
  let cycles = 0;
  const latencies = [];
  const errors = [];
  let ctxId = null;
  let tabId = null;
  let hud = { hits: 0, misses: 0, speed: 0 };

  const execCode = async (code, timeoutMs = 40000) => {
    roundTrips += 1;
    const res = await mcp.callTool("pilot_execute", { code, timeoutMs, maxCalls: 500 });
    internalCalls += res.callsUsed || 0;
    if (!res.ok) {
      throw new Error(res.error || "pilot_execute failed");
    }
    return res.result;
  };

  try {
    await mcp.init(`Bench-CodeMode-${app}`);
    const initRes = await execCode(`
      const ctx = pilot.createContext({ name: ${JSON.stringify(`codemode-${app}`)}, headless: false });
      const tab = pilot.openTab({ contextId: ctx.contextId, url: ${JSON.stringify(url)} });
      return { contextId: ctx.contextId, tabId: tab.id };
    `);
    ctxId = initRes.contextId;
    tabId = initRes.tabId;

    const deadline = Date.now() + durationSec * 1000;
    while (Date.now() < deadline) {
      const remainingMs = Math.max(200, deadline - Date.now());
      const chunkMs = Math.min(remainingMs, 10000);
      const chunkScript =
        app === "canvas"
          ? `
            const stopAt = Date.now() + ${chunkMs};
            const lats = [];
            let cyc = 0;
            while (Date.now() < stopAt && cyc < 180) {
              const t0 = Date.now();
              const pos = pilot.evaluate({
                contextId: ${JSON.stringify(ctxId)},
                tabId: ${tabId},
                expression: ${JSON.stringify(CANVAS_SCAN_EXPR)}
              });
              if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
                pilot.click({
                  contextId: ${JSON.stringify(ctxId)},
                  tabId: ${tabId},
                  x: pos.x,
                  y: pos.y,
                  via: "cdp"
                });
              }
              cyc += 1;
              lats.push(Date.now() - t0);
            }
            return { cyc, lats };
          `
          : `
            const stopAt = Date.now() + ${chunkMs};
            const lats = [];
            let cyc = 0;
            while (Date.now() < stopAt && cyc < 180) {
              const t0 = Date.now();
              const snap = pilot.snapshot({
                contextId: ${JSON.stringify(ctxId)},
                tabId: ${tabId},
                format: "json"
              });
              const nodes = (snap && snap.nodes) ? snap.nodes : [];
              let ref = null;
              for (let i = 0; i < nodes.length; i++) {
                const n = nodes[i];
                if (n && n.ref && String(n.name || "").trim() === "HIT" && (!n.role || String(n.role).toLowerCase() === "button")) {
                  ref = n.ref;
                  break;
                }
              }
              if (ref) {
                pilot.click({
                  contextId: ${JSON.stringify(ctxId)},
                  tabId: ${tabId},
                  selector: ref,
                  via: "cdp"
                });
              }
              cyc += 1;
              lats.push(Date.now() - t0);
            }
            return { cyc, lats };
          `;
      try {
        const chunkRes = await execCode(chunkScript, 25000);
        cycles += chunkRes.cyc || 0;
        if (Array.isArray(chunkRes.lats)) {
          for (const v of chunkRes.lats) latencies.push(v);
        }
      } catch (err) {
        errors.push(String(err.message || err).slice(0, 160));
      }
    }

    const hudExpr = app === "canvas" ? CANVAS_HUD_EXPR : HTML_HUD_EXPR;
    hud = await execCode(`
      return pilot.evaluate({
        contextId: ${JSON.stringify(ctxId)},
        tabId: ${tabId},
        expression: ${JSON.stringify(hudExpr)}
      });
    `);
  } finally {
    if (ctxId) {
      try {
        await execCode(`
          try { pilot.closeContext({ contextId: ${JSON.stringify(ctxId)} }); } catch (_) {}
          return true;
        `);
      } catch {
        // ignore
      }
    }
    mcp.close();
  }

  return summarizeRun({
    app,
    mode: "mcp-codemode",
    durationSec,
    hud,
    cycles,
    latencies,
    errors,
    calls: `${roundTrips} MCP (${internalCalls} SDK)`,
    subprocesses: 1,
  });
}

export function formatMarkdownReport({ version, durationSec, results }) {
  const lines = [
    `# Agent Pilot ${durationSec}s Benchmark — CLI vs MCP Classic vs MCP Code Mode`,
    "",
    `- **Agent Pilot Version:** \`${version}\` (min enforced: \`${MIN_AGENT_PILOT_VERSION}\`)`,
    `- **Browser UI Mode:** Visible UI (\`headless: false\`)`,
    `- **Duration per Run:** \`${durationSec}s\``,
    `- **Workloads:**`,
    `  1. \`canvas\`: Moving \`#ff3b30\` target inside \`<canvas 800x500>\`, private closure state, pixel-scan locate + \`click --via cdp\`, random respawn + escalating speed (\`45 -> 420 px/s\`).`,
    `  2. \`html-obfuscated\`: 15 moving \`<button>\` elements (14 decoys + 1 \`HIT\`) with randomized \`id\`/\`class\` hashes rotated & DOM-shuffled on every hit, located via \`snapshot\` \`@ref\` + \`click --via cdp\`, escalating speed (\`40 -> 380 px/s\`).`,
    "",
    "| App | Mode | Hits | Misses | Accuracy | Hits/s | Final Speed (px/s) | Cycles | Avg (ms) | P50 (ms) | P95 (ms) | Calls / Subprocesses | Errors |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|",
  ];
  for (const r of results) {
    lines.push(
      `| \`${r.app}\` | \`${r.mode}\` | ${r.hits} | ${r.misses} | ${r.accuracyPct}% | ${r.hitsPerSec} | ${r.finalSpeed} | ${r.cycles} | ${r.avgMs} | ${r.p50Ms} | ${r.p95Ms} | ${r.calls} / ${r.subprocesses} proc | ${r.errors} |`,
    );
  }
  lines.push("", "## Raw JSON", "", "```json", JSON.stringify(results, null, 2), "```", "");
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  let durationSec = 30;
  let reportPath = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--duration" && args[i + 1]) {
      durationSec = Math.max(1, Number(args[++i]));
    } else if (args[i] === "--report" && args[i + 1]) {
      reportPath = args[++i];
    }
  }

  const version = await checkLocalAgentPilotVersion();
  console.log(`Agent Pilot verified: ${version} (minimum ${MIN_AGENT_PILOT_VERSION})`);

  const srv = await startBenchmarkServer({ durationSec });
  console.log(`Benchmark server listening on ${srv.baseUrl}`);

  const results = [];
  try {
    for (const app of ["canvas", "html-obfuscated"]) {
      const url = `${srv.baseUrl}/${app}`;
      for (const [label, runner] of [
        ["cli", runCliBench],
        ["mcp-classic", runMcpClassicBench],
        ["mcp-codemode", runMcpCodeModeBench],
      ]) {
        console.log(`\n▶ Running ${app} [${label}] for ${durationSec}s (headless: false)...`);
        const res = await runner({ app, url, durationSec });
        results.push(res);
        console.log(
          `  Done: hits=${res.hits}, misses=${res.misses}, acc=${res.accuracyPct}%, speed=${res.finalSpeed}px/s, avg=${res.avgMs}ms, errors=${res.errors}`,
        );
      }
    }
  } finally {
    await srv.close();
  }

  const md = formatMarkdownReport({ version, durationSec, results });
  console.log("\n" + md);

  if (reportPath) {
    const absOut = path.resolve(process.cwd(), reportPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, md, "utf8");
    console.log(`Saved report to ${reportPath}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
