// codemode_tools.go defines the compact 2-tool surface advertised when the
// MCP server runs in Code Mode (`agent-pilot mcp --mode code`).

package mcp

var codeModeTools = []ToolInfo{
	{
		Name:        "pilot_search",
		Description: "Discover Agent Pilot JavaScript SDK methods available on `pilot.*` inside `pilot_execute`. Call with no arguments for a compact index grouped by category, or filter by `query`, `category`, or exact `names` to inspect TypeScript-style signatures and parameters.",
		InputSchema: map[string]interface{}{
			"type": "object",
			"properties": map[string]interface{}{
				"query": map[string]interface{}{
					"type":        "string",
					"description": "Case-insensitive keyword matched against method name, MCP tool name, category, description, and parameter names.",
				},
				"category": map[string]interface{}{
					"type":        "string",
					"description": "Optional category filter (tabs, interaction, observation, devtools, network, performance, memory, emulation, recorder, extensions, session, feedback, protocols).",
				},
				"names": map[string]interface{}{
					"type":        "array",
					"items":       map[string]interface{}{"type": "string"},
					"description": "Exact SDK method names (e.g. 'openTab') or MCP tool names (e.g. 'browser_open_tab') to return detailed parameter docs for.",
				},
				"limit": map[string]interface{}{
					"type":        "integer",
					"description": "Maximum number of matching entries to return (default: 20, max: 68).",
				},
			},
		},
	},
	{
		Name:        "pilot_execute",
		Description: "Run sandboxed JavaScript (Pure Go, no Node.js) with the `pilot` SDK and `console.log`/`warn`/`error`. Supports loops, conditionals, filtering, `try/catch`, top-level `return`, and both sync (`pilot.openTab(...)`) and `await` syntax (`pilot.*` methods are synchronous and return plain values, not Promises — use `try/catch`, not `.catch()`/`.then()`). No `fs`, `net`, `fetch`, `process`, or `require`. For fast, low-token interactive loops on dynamic SPAs, combine `settle: true` (event-driven DOM quiet window) with `diff: true` on `pilot.snapshot` or `snapshotDiff: true` on actions (`pilot.click`, `pilot.type`, etc.) — existing `@ref` handles stay sticky and only `+added/-removed/~changed` elements are returned. 1 agent/subagent = 1 dedicated Chrome Tab Group: for parallel subagents sharing one login, prefer Chrome Extension Tab Groups (pass a distinct `agentName` and optional `agentColor` on `pilot_execute` or `pilot.openTab`, NO `createContext`) so the user can watch every agent live in its own colored group and share cookies/reusable tabs without conflict. Use `pilot.createContext({ name })` ONLY when parallel workers need separate cookies/logins on the same domain (RBAC/multi-account; default `headless: false` keeps the window visible, pass `headless: true` only for hidden/CI runs) and always close contexts in `finally`. Keep tabs in background (DO NOT pass `active: true` unless asked or measuring Web Vitals). Keep your group's primary tab open when done so the next turn/session reuses it automatically (if the user closes it, `pilot.openTab` recreates it in the same group). Do NOT wrap your primary group tab in `finally { pilot.closeTab(...) }`; only close extra `newTab: true` tabs or isolated `contextId`s. For quick/temporary screenshots or videos, omit `path`/`filePath` (auto-saved to OS temp dir, cleared on reboot); pass an explicit path only for long-term artifacts. Use `pilot_search` first to confirm method signatures.",
		InputSchema: map[string]interface{}{
			"type": "object",
			"properties": map[string]interface{}{
				"code": map[string]interface{}{
					"type":        "string",
					"description": "JavaScript body executed inside `(async () => { <code> })()`. Example: `const tab = pilot.openTab({ url: 'http://127.0.0.1:3000', agentName: 'QA-App' }); const snap = pilot.snapshot({ tabId: tab.id }); return { tabId: tab.id, snap };` (reuses the group's tab in background; leave it open for reuse unless cleaning up extra `newTab: true` tabs or isolated contexts).",
				},
				"agentName": map[string]interface{}{
					"type":        "string",
					"description": "Optional subagent/worker display name scoped to this script run (creates/reuses an isolated '🤖 <agentName>' Chrome Tab Group and separate tab affinity for concurrent workers).",
				},
				"agentColor": map[string]interface{}{
					"type":        "string",
					"enum":        []string{"grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"},
					"description": "Optional Chrome Tab Group color paired with `agentName`.",
				},
				"timeoutMs": map[string]interface{}{
					"type":        "integer",
					"description": "Execution timeout in milliseconds (default: 60000, min: 100, max: 300000).",
				},
				"maxCalls": map[string]interface{}{
					"type":        "integer",
					"description": "Maximum number of `pilot.*` tool calls allowed in this script (default: 150, max: 500).",
				},
			},
			"required": []string{"code"},
		},
	},
}
