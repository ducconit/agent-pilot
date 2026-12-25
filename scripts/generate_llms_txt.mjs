#!/usr/bin/env node
/**
 * Generate standard llmstxt.org files (llms.txt, llms-full.txt, vi/llms.txt,
 * vi/llms-full.txt) and clean Markdown mirrors inside docs/.vitepress/dist/.
 *
 * Zero external dependencies. Runs automatically as part of `npm run docs:build`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DOCS_DIR = path.join(ROOT_DIR, "docs");
const DIST_DIR = path.join(DOCS_DIR, ".vitepress", "dist");
const SITE_URL = (process.env.LLMS_SITE_URL || "https://ducconit.github.io/agent-pilot").replace(/\/+$/, "");

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
const VERSION = `v${pkg.version}`;

const EN_SECTIONS = [
  {
    heading: "Getting Started & Setup",
    items: [
      { file: "USAGE_GUIDE.md", title: "Usage Guide & Installation", desc: "1-prompt AI agent auto-install (Linux, macOS, Windows), CLI & MCP Code Mode walkthrough." },
      { file: "ANTIGRAVITY_INTEGRATION.md", title: "AI Agent Integration (Skills, CLI & MCP)", desc: "Default Pure-Go MCP Code Mode (`agent-pilot mcp`), opt-in Classic Mode (`--mode classic`), and multi-agent configuration." },
      { file: "PROMPT_RECIPES.md", title: "Prompt Recipes", desc: "Ready-to-use natural language prompts for QA, screenshots, debugging, and automation." },
      { file: "BUNDLE_README.md", title: "OS Release Bundles", desc: "Platform-specific release archives with static Go binaries and 1-step installers." },
    ],
  },
  {
    heading: "Architecture, DevTools & Reference",
    items: [
      { file: "ARCHITECTURE.md", title: "System Architecture", desc: "Go bridge, MV3 extension, Pure-Go Sobek sandbox, secret redaction, and multi-agent isolation." },
      { file: "CDP_GUIDE.md", title: "CDP Protocol & Trusted Input", desc: "Chrome DevTools Protocol usage, background capture, canvas/WebGL input, and dialogs." },
      { file: "DEVTOOLS.md", title: "Advanced DevTools Features", desc: "Lighthouse audits, V8 heap snapshots, performance traces, and native MP4 screencast." },
      { file: "API_REFERENCE.md", title: "API & MCP Reference", desc: "Bridge REST/WebSocket RPC methods and the 68-tool SSOT registry (Code Mode & Classic)." },
      { file: "BENCHMARKS.md", title: "Performance Benchmarks", desc: "Real-world measurements comparing MCP Classic, Pure-Go MCP Code Mode, and standalone CLI." },
    ],
  },
  {
    heading: "Optional",
    items: [
      { file: "bundles/README.ubuntu.md", title: "Ubuntu / Linux Bundle Guide", desc: "Installation and systemd user service guide for linux-amd64." },
      { file: "bundles/README.macos.md", title: "macOS Bundle Guide", desc: "Quarantine removal, installation, and launchd service guide for darwin-arm64." },
      { file: "bundles/README.windows.md", title: "Windows Bundle Guide", desc: "PowerShell installation and Task Scheduler service guide for windows-amd64." },
      { file: "DEVELOPER_GUIDE.md", title: "Developer Guide", desc: "Repository layout, build commands, tests, and contribution workflow." },
      { file: "QA.md", title: "Questions & Answers", desc: "Frequently asked questions about Agent Pilot setup, safety, and capabilities." },
      { file: "TROUBLESHOOTING.md", title: "Troubleshooting", desc: "Common connection, CDP, extension reload, and MCP configuration fixes." },
      { file: "COMMUNITY_SUPPORT.md", title: "Community & Support", desc: "How to report bugs and request help." },
    ],
  },
];

const VI_SECTIONS = [
  {
    heading: "Bắt Đầu & Cài Đặt",
    items: [
      { file: "vi/USAGE_GUIDE.md", title: "Sổ Tay Sử Dụng & Cài Đặt", desc: "3 prompt tự cài đặt cho AI Agent (Linux, macOS, Windows), hướng dẫn CLI và MCP Code Mode." },
      { file: "vi/ANTIGRAVITY_INTEGRATION.md", title: "Tích Hợp AI Agent (Skills, CLI & MCP)", desc: "MCP Code Mode mặc định (`agent-pilot mcp`), Classic Mode (`--mode classic`) và cấu hình đa agent." },
      { file: "vi/PROMPT_RECIPES.md", title: "Mẫu Prompt Thực Chiến", desc: "Các prompt mẫu cho QA, chụp ảnh chú thích, debug và kiểm thử tự động." },
      { file: "vi/BUNDLE_README.md", title: "Gói Cài Đặt Theo OS", desc: "Cấu trúc gói phát hành tĩnh cho Linux, macOS và Windows." },
    ],
  },
  {
    heading: "Kiến Trúc, DevTools & Tham Chiếu",
    items: [
      { file: "vi/ARCHITECTURE.md", title: "Kiến Trúc Hệ Thống", desc: "Bridge Go, MV3 extension, sandbox thuần Go Sobek, che giấu secret và cô lập đa agent." },
      { file: "vi/CDP_GUIDE.md", title: "Hướng Dẫn CDP & Trusted Input", desc: "Sử dụng Chrome DevTools Protocol, chụp tab nền, input tin cậy cho canvas/iframe." },
      { file: "vi/DEVTOOLS.md", title: "DevTools Nâng Cao", desc: "Lighthouse audit, V8 heap snapshot, performance trace và quay video MP4 native." },
      { file: "vi/API_REFERENCE.md", title: "Tham Chiếu API & MCP", desc: "Danh sách RPC bridge và bộ 68 tool SSOT (Code Mode & Classic)." },
      { file: "vi/BENCHMARKS.md", title: "Đo Lường Hiệu Năng", desc: "Số liệu thực tế so sánh MCP Classic, MCP Code Mode thuần Go và CLI." },
    ],
  },
  {
    heading: "Optional",
    items: [
      { file: "vi/bundles/README.ubuntu.md", title: "Hướng Dẫn Ubuntu / Linux", desc: "Cài đặt và chạy nền bằng systemd user service cho linux-amd64." },
      { file: "vi/bundles/README.macos.md", title: "Hướng Dẫn macOS", desc: "Gỡ Gatekeeper quarantine và cấu hình launchd cho darwin-arm64." },
      { file: "vi/bundles/README.windows.md", title: "Hướng Dẫn Windows", desc: "Cài đặt PowerShell và Task Scheduler cho windows-amd64." },
      { file: "vi/DEVELOPER_GUIDE.md", title: "Hướng Dẫn Phát Triển", desc: "Cấu trúc repo, build, test và quy trình đóng góp." },
      { file: "vi/QA.md", title: "Hỏi Đáp (Q&A)", desc: "Giải đáp thắc mắc thường gặp khi cài đặt và vận hành Agent Pilot." },
      { file: "vi/TROUBLESHOOTING.md", title: "Xử Lý Sự Cố", desc: "Khắc phục lỗi kết nối bridge, CDP, reload extension và cấu hình MCP." },
      { file: "vi/COMMUNITY_SUPPORT.md", title: "Cộng Đồng & Hỗ Trợ", desc: "Cách báo lỗi và nhận hỗ trợ." },
    ],
  },
];

function cleanMarkdownForLLM(raw, siteUrl) {
  let text = raw.replace(/\r\n/g, "\n");
  // Strip leading YAML frontmatter.
  text = text.replace(/^---\n[\s\S]*?\n---\n+/, "");
  // Strip VitePress <script setup> blocks.
  text = text.replace(/<script\s+setup[^>]*>[\s\S]*?<\/script>\s*/gi, "");
  // Convert VitePress <a :href="withBase('/path')" ...>label</a> to Markdown links.
  text = text.replace(
    /<a\s+[^>]*:href="withBase\('([^']+)'\)"[^>]*>([\s\S]*?)<\/a>/gi,
    (_, rel, label) => `[${label.trim()}](${siteUrl}${rel.startsWith("/") ? rel : "/" + rel})`
  );
  // Strip embedded video showcase grids.
  text = text.replace(/<div\s+class="ap-feature-grid"[\s\S]*?<\/video>\s*<\/div>\s*<\/div>\s*/gi, "");
  text = text.replace(/<video[\s\S]*?<\/video>\s*/gi, "");
  // Convert VitePress container directives (::: warning Title) to clean blockquotes.
  text = text.replace(/^:::\s*(warning|info|tip|danger|note|caution)(?:\s+(.*))?$/gim, (_, kind, title) => {
    const label = (title || kind).trim().toUpperCase();
    return `> **${label}**`;
  });
  text = text.replace(/^:::\s*$/gm, "");
  // Trim trailing whitespace per line and collapse excessive blank lines.
  text = text.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return text + "\n";
}

function writeFileEnsureDir(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, "utf8");
}

function buildLocale({ localeLabel, fullTitle, summary, introLines, sections, outIndexFile, outFullFile, extraLinks }) {
  const indexLines = [
    `# ${fullTitle}`,
    "",
    `> ${summary}`,
    "",
    ...introLines,
    "",
  ];

  const fullParts = [
    `# ${fullTitle} — Full Documentation (${VERSION})`,
    "",
    `> ${summary}`,
    "",
  ];

  let emittedMirrors = 0;

  for (const section of sections) {
    indexLines.push(`## ${section.heading}`, "");
    for (const item of section.items) {
      const srcPath = path.join(DOCS_DIR, item.file);
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Missing docs source file referenced by llms.txt generator: ${item.file}`);
      }
      const cleaned = cleanMarkdownForLLM(fs.readFileSync(srcPath, "utf8"), SITE_URL);
      const mirrorPath = path.join(DIST_DIR, item.file);
      writeFileEnsureDir(mirrorPath, cleaned);
      emittedMirrors++;

      const url = `${SITE_URL}/${item.file}`;
      indexLines.push(`- [${item.title}](${url}): ${item.desc}`);

      fullParts.push(`---`, "", `Source: ${url}`, "", cleaned.trim(), "");
    }
    indexLines.push("");
  }

  if (extraLinks && extraLinks.length > 0) {
    indexLines.push(`## ${localeLabel === "vi" ? "Tài Nguyên Đầy Đủ & Ngôn Ngữ Khác" : "Full Documentation & Localization"}`, "");
    for (const link of extraLinks) {
      indexLines.push(`- [${link.title}](${link.url}): ${link.desc}`);
    }
    indexLines.push("");
  }

  const indexContent = indexLines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  const fullContent = fullParts.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";

  const indexOutPath = path.join(DIST_DIR, outIndexFile);
  const fullOutPath = path.join(DIST_DIR, outFullFile);
  writeFileEnsureDir(indexOutPath, indexContent);
  writeFileEnsureDir(fullOutPath, fullContent);

  return {
    emittedMirrors,
    indexBytes: Buffer.byteLength(indexContent),
    fullBytes: Buffer.byteLength(fullContent),
  };
}

if (!fs.existsSync(DIST_DIR)) {
  throw new Error(`VitePress dist directory not found at ${DIST_DIR}. Run 'vitepress build docs' first.`);
}

const en = buildLocale({
  localeLabel: "en",
  fullTitle: "Agent Pilot",
  summary:
    `Local browser automation bridge (${VERSION}) for AI agents over a single shared port (58765). ` +
    `Supports Skills + standalone Go CLI and stdio MCP — **Pure-Go MCP Code Mode (\`agent-pilot mcp\`) is the default** ` +
    `(2 sandboxed tools, 96.9% smaller schema, zero Node.js required; use \`--mode classic\` for 68 discrete tools).`,
  introLines: [
    "Key facts for AI agents:",
    "- Default MCP setup (Code Mode): `\"command\": \"agent-pilot\", \"args\": [\"mcp\"]` (use `\"--mode\", \"classic\"` or `AGENT_PILOT_MCP_MODE=classic` only for 68 discrete tools).",
    "- Code Mode exposes `pilot_search` and `pilot_execute` inside a Pure-Go Sobek JS sandbox (`timeoutMs` default `60000`, `maxCalls` default `150`, max `500`).",
    "- Single-IDE MCP users can skip the background service (`--no-service`) because `agent-pilot mcp` auto-starts an embedded bridge when port `58765` is free.",
    "- Multi-agent isolation uses per-agent Chrome Tab Groups (`🤖 <AgentName>`) and `tabOwners` persistence.",
    "- Repository: https://github.com/ducconit/agent-pilot | Releases: https://github.com/ducconit/agent-pilot/releases",
  ],
  sections: EN_SECTIONS,
  outIndexFile: "llms.txt",
  outFullFile: "llms-full.txt",
  extraLinks: [
    { title: "Full Documentation (English)", url: `${SITE_URL}/llms-full.txt`, desc: "Single concatenated Markdown file with all English docs." },
    { title: "Vietnamese Index (llms.txt)", url: `${SITE_URL}/vi/llms.txt`, desc: "Structured documentation index in Vietnamese." },
    { title: "Vietnamese Full Docs (llms-full.txt)", url: `${SITE_URL}/vi/llms-full.txt`, desc: "Single concatenated Markdown file with all Vietnamese docs." },
  ],
});

const vi = buildLocale({
  localeLabel: "vi",
  fullTitle: "Agent Pilot (Tiếng Việt)",
  summary:
    `Cầu nối điều khiển trình duyệt cục bộ (${VERSION}) cho AI Agent trên một cổng chung (58765). ` +
    `Hỗ trợ Skills + Go CLI độc lập và stdio MCP — **Pure-Go MCP Code Mode (\`agent-pilot mcp\`) là mặc định** ` +
    `(2 tool trong sandbox, giảm 96.9% schema, không cần Node.js; dùng \`--mode classic\` nếu cần 68 tool rời).`,
  introLines: [
    "Thông tin quan trọng cho AI Agent:",
    "- Cấu hình MCP mặc định (Code Mode): `\"command\": \"agent-pilot\", \"args\": [\"mcp\"]` (chỉ thêm `\"--mode\", \"classic\"` hoặc `AGENT_PILOT_MCP_MODE=classic` nếu cần 68 tool rời).",
    "- Code Mode chỉ expose `pilot_search` và `pilot_execute` trong sandbox Pure-Go Sobek (`timeoutMs` mặc định `60000`, `maxCalls` mặc định `150`, tối đa `500`).",
    "- Người dùng chỉ chạy 1 IDE MCP có thể cài kèm `--no-service` vì `agent-pilot mcp` tự mở Embedded Bridge khi cổng `58765` trống.",
    "- Cô lập đa agent qua Chrome Tab Group riêng (`🤖 <AgentName>`) và `tabOwners`.",
    "- Repository: https://github.com/ducconit/agent-pilot | Releases: https://github.com/ducconit/agent-pilot/releases",
  ],
  sections: VI_SECTIONS,
  outIndexFile: "vi/llms.txt",
  outFullFile: "vi/llms-full.txt",
  extraLinks: [
    { title: "Toàn Bộ Tài Liệu (Tiếng Việt)", url: `${SITE_URL}/vi/llms-full.txt`, desc: "Một file Markdown duy nhất gộp toàn bộ tài liệu tiếng Việt." },
    { title: "English Index (llms.txt)", url: `${SITE_URL}/llms.txt`, desc: "Mục lục tài liệu chuẩn tiếng Anh." },
    { title: "English Full Docs (llms-full.txt)", url: `${SITE_URL}/llms-full.txt`, desc: "Một file Markdown duy nhất gộp toàn bộ tài liệu tiếng Anh." },
  ],
});

console.log(
  `✓ Generated llms.txt assets (${en.emittedMirrors + vi.emittedMirrors} clean .md mirrors): ` +
  `llms.txt (${en.indexBytes} B), llms-full.txt (${en.fullBytes} B), ` +
  `vi/llms.txt (${vi.indexBytes} B), vi/llms-full.txt (${vi.fullBytes} B)`
);
