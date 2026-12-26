# 💡 AI Agent Prompt Recipes & Sample Prompts

Ready-to-paste prompts for **Google Antigravity**, **Claude Code**, **Cursor**, **Windsurf**, **Cline / Roo Code**, **OpenCode**, **Codex**, and **Aider**.

::: tip Prefer MCP Code Mode (Default)
Since `v1.6.0`, **Pure-Go MCP Code Mode** (`pilot_search` + `pilot_execute`) is the default over portless **Hybrid Native Messaging IPC**. The agent can combine opening tabs, waiting with `settle: true`, diffing with `snapshotDiff: true`, interacting with Shadow DOM / `<canvas>`, and capturing screenshots in **1 turn**.
:::

---

## ⚡ Short 1-Line Prompts (Zero-Preflight `SKILL.md`)

- *"Open `http://localhost:3000`, check console/network errors, and take a WebP screenshot"*
- *"Go to `http://localhost:3000/login`, fill `qa@test.com` / `123456`, submit, and report the diff"*
- *"Check desktop (1440×900) and mobile (375×812) responsiveness on `http://localhost:3000` for horizontal overflow"*
- *"Run Lighthouse and accessibility audit on `http://localhost:3000` and list failing checks"*

---

## 1. 🧪 Automated End-to-End Login & Dashboard Flow

```markdown
Use Agent Pilot (MCP Code Mode, agentName: "Auth-QA") to test http://localhost:3000:
1. Open the page in an isolated background tab with `settle: true`.
2. Take a baseline snapshot and fill email "demo@example.com" and password "Password123!".
3. Submit the form and wait for DOM settle using `snapshotDiff: true`.
4. Confirm the dashboard renders with zero console errors or HTTP 4xx/5xx requests.
5. Capture a borderless WebP screenshot annotated with `--title "Login Verified"`.
```

---

## 2. 🧩 Complex UI + HTML5 `<canvas>` Draw & Drag QA

```markdown
Open http://127.0.0.1:43123/complex-ui using MCP Code Mode (`agentName: "UI-Studio"`, `newTab: true`).
Complete all 6 tasks in 1–2 `pilot_execute` calls:
1. Multi-step Modal Wizard: open modal, fill project name, advance step, select priority "High", confirm checkbox, submit.
2. Shadow DOM Widget: traverse `<pilot-widget>` shadowRoot, power ON, increment counter >= 2.
3. Nested Scrollable List: scroll inside `#nested-scroll` to `#scroll-item-28` and click `#btn-ack-28`.
4. Kanban Drag & Drop: drag `#kanban-card-ipc` into `#lane-done` with `pilot.drag`.
5. HTML5 Canvas Draw: select rose swatch `#swatch-rose`, drag across `#studio-canvas` to draw a visible stroke.
6. HTML5 Canvas Drag Token: compute viewport coordinates from `getBoundingClientRect()` and drag the token circle from `(130, 210)` to the drop zone center `(510, 200)` via CDP (`page.drag` scales timeout automatically `25s..120s`).
Capture a full-page Set-of-Marks screenshot (`-i`, callouts, banner) confirming 6/6 done.
```

---

## 3. 🤝 Parallel Multi-Agent Tab Groups (Concurrent Runs)

```markdown
Spawn 3 subagents in parallel against ONE shared Chrome browser via Native Messaging IPC:
- Agent 1 (`agentName: "Smoke-Auth"`): test login/logout in its own `🤖 Smoke-Auth` Tab Group.
- Agent 2 (`agentName: "Smoke-Checkout"`): test cart/checkout in its own `🤖 Smoke-Checkout` Tab Group.
- Agent 3 (`agentName: "Smoke-A11y"`): audit heading hierarchy and contrast in its own `🤖 Smoke-A11y` Tab Group.
Each subagent opens its own tab (`newTab: true`), never hijacks another agent's tab, and returns console errors, failed network requests, and a screenshot path.
```

---

## 4. 🔬 Isolated Context: Lighthouse, Accessibility & Heap Leak Audits

```markdown
Use an isolated DevTools context (negative tab ID — works even without the Chrome extension attached) to audit http://localhost:3000:
1. Create an isolated context (`contexts.create`).
2. Run Lighthouse covering Performance, Accessibility, Best Practices, and SEO (`limit: 10`).
3. Capture an Accessibility snapshot and report any buttons/inputs missing accessible names.
4. Capture a baseline V8 heap snapshot (`filePath: "/tmp/base.heapsnapshot"`, `setBaseline: true`), toggle the target view 5 times, capture `/tmp/after.heapsnapshot` with `compareBaseline: true`, and report top retained constructors or detached DOM nodes.
5. Close the isolated context when done.
```

---

## 5. 📸 Visual QA & Set-of-Marks Annotated Screenshots

```markdown
Audit http://localhost:3000/ at 375x812 (mobile), 768x1024 (tablet), and 1440x900 (desktop):
1. Check horizontal overflow using `scrollWidth > clientWidth` (avoid `innerWidth` under mobile emulation).
2. Capture a borderless Set-of-Marks screenshot (`-i --som-color cyan`) with `--step`, `--title`, `--desc`, and `--callout` pointing at any layout defects.
3. Propose the minimal CSS fix for each flagged element.
```

---

## 6. 🎭 Record Actions, Replay Flows & Export Playwright TypeScript

```markdown
Record the checkout journey on http://localhost:3000:
1. Start recording (`recorder start`), search for a product, add to cart, proceed to checkout, then stop (`recorder stop`).
2. Replay deterministically (`recorder replay` / `flow.replay`).
3. Export:
   - Chrome DevTools Recorder JSON via CLI: `agent-pilot recorder export > checkout.json`
   - Playwright TypeScript test via MCP: `browser_recorder_export` (or `pilot.recorderExport().playwright`) -> save to `./tests/checkout.spec.ts`.
```

---

## 7. 🎥 Workflow MP4 Video Capture (Zero FFmpeg)

```markdown
Record a short QA demo video on http://localhost:3000/pricing:
1. Start recording (`devtools video-start`, `fps: 15`, `showCursor: true` — opt-in cursor; defaults to `false`).
2. Toggle Monthly/Annual billing, scroll pricing tiers, and click Subscribe.
3. Stop recording (`devtools video-stop`) and report the saved MP4 path and duration.
```

---

## 8. 🎨 In-Page Feedback Studio Review

```markdown
Check pending human annotations from Feedback Studio on http://localhost:3000:
1. Wait for or list pending feedback (`browser_get_pending_feedback` / `browser_wait_for_feedback`).
2. For each pinned box/callout, read the attached screenshot crop, CSS selector, and framework source hint.
3. Fix the issue in source code, verify visually with a fresh annotated screenshot, and summarize changes.
```

---

## 💡 Best Practices

| Tip | Do | Don't |
| :--- | :--- | :--- |
| **Use Code Mode** | Bundle multi-step loops & `try/finally` in `pilot_execute` | Issue 15 sequential single-tool turns |
| **Wait smartly** | Use `settle: true` + `snapshotDiff: true` | Insert arbitrary `sleep(3000)` calls |
| **Parallel agents** | Give each agent a distinct `agentName` (`🤖 <AgentName>`) | Reuse the same tab across concurrent agents |
| **Visual proof** | Request WebP annotated screenshot (`-i`, `--callout`) | Assume UI state passed blindly |
| **Clean up** | Close temporary tabs & isolated contexts in `finally` | Leave dozens of idle tabs open |
