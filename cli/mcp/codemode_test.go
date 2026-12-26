package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/ducconit/agent-pilot/cli/config"
)

func TestParseModeAndSetMode(t *testing.T) {
	t.Cleanup(func() { SetMode(ModeCode) })

	tests := []struct {
		name    string
		input   string
		want    Mode
		wantErr bool
	}{
		{name: "empty defaults to code", input: "", want: ModeCode},
		{name: "classic lowercase", input: "classic", want: ModeClassic},
		{name: "code lowercase", input: "code", want: ModeCode},
		{name: "code uppercase trimmed", input: "  CODE  ", want: ModeCode},
		{name: "invalid mode", input: "hybrid", wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ParseMode(tc.input)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error for %q, got nil", tc.input)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error for %q: %v", tc.input, err)
			}
			if got != tc.want {
				t.Fatalf("ParseMode(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}

	SetMode(ModeClassic)
	if CurrentMode() != ModeClassic {
		t.Fatalf("expected ModeClassic, got %q", CurrentMode())
	}
	SetMode(ModeCode)
	if CurrentMode() != ModeCode {
		t.Fatalf("expected ModeCode, got %q", CurrentMode())
	}
}

func TestExportMCPSchemasForModePrunesStaleFiles(t *testing.T) {
	tmpDir := t.TempDir()
	classicCount, err := ExportMCPSchemasForMode(tmpDir, ModeClassic)
	if err != nil {
		t.Fatalf("classic export failed: %v", err)
	}
	if classicCount != len(mcpTools) {
		t.Fatalf("classic export count=%d, want %d", classicCount, len(mcpTools))
	}
	codeCount, err := ExportMCPSchemasForMode(tmpDir, ModeCode)
	if err != nil {
		t.Fatalf("code export failed: %v", err)
	}
	if codeCount != 2 {
		t.Fatalf("code export count=%d, want 2", codeCount)
	}
	entries, err := os.ReadDir(tmpDir)
	if err != nil {
		t.Fatalf("readdir failed: %v", err)
	}
	if len(entries) != 2 {
		t.Fatalf("expected 2 schema files after pruning, got %d", len(entries))
	}
	if _, err := os.Stat(filepath.Join(tmpDir, "browser_open_tab.json")); !os.IsNotExist(err) {
		t.Fatalf("expected stale browser_open_tab.json to be pruned")
	}
	for _, want := range []string{"pilot_search.json", "pilot_execute.json"} {
		if _, err := os.Stat(filepath.Join(tmpDir, want)); err != nil {
			t.Fatalf("expected %s to exist: %v", want, err)
		}
	}
}

func TestCodeModeCatalogCoverageAndUniqueness(t *testing.T) {
	cat := codeModeCatalog()
	if len(cat.entries) != len(mcpTools) {
		t.Fatalf("catalog entry count %d != mcpTools count %d", len(cat.entries), len(mcpTools))
	}

	validIdent := regexp.MustCompile(`^[a-zA-Z_$][a-zA-Z0-9_$]*$`)
	seenMethods := make(map[string]string, len(cat.entries))
	for _, entry := range cat.entries {
		if !validIdent.MatchString(entry.MethodName) {
			t.Errorf("tool %q produced invalid JS identifier %q", entry.ToolName, entry.MethodName)
		}
		if prev, dup := seenMethods[entry.MethodName]; dup {
			t.Errorf("method name collision %q between %q and %q", entry.MethodName, prev, entry.ToolName)
		}
		seenMethods[entry.MethodName] = entry.ToolName
		if entry.Category == "" {
			t.Errorf("tool %q has empty category", entry.ToolName)
		}
		if entry.Signature == "" || entry.DetailedDoc == "" {
			t.Errorf("tool %q missing signature or detailed doc", entry.ToolName)
		}
	}

	// Spot-check key mappings.
	cases := map[string]string{
		"browser_open_tab":                "openTab",
		"browser_list_3p_developer_tools": "list3pDeveloperTools",
		"browser_get_devtools_data":       "getDevtoolsData",
		"browser_recorder_measure":        "recorderMeasure",
	}
	for toolName, wantMethod := range cases {
		if got := toolNameToMethodName(toolName); got != wantMethod {
			t.Errorf("toolNameToMethodName(%q) = %q, want %q", toolName, got, wantMethod)
		}
	}
}

func TestCodeModeToolsListFootprint(t *testing.T) {
	t.Cleanup(func() { SetMode(ModeCode) })

	listTools := func(mode Mode) ([]byte, int) {
		SetMode(mode)
		req := JSONRPCRequest{JSONRPC: "2.0", ID: float64(1), Method: "tools/list"}
		raw := captureStdout(t, func() { handleMCPRequest(&req) })
		var resp struct {
			Result struct {
				Tools []ToolInfo `json:"tools"`
			} `json:"result"`
		}
		if err := json.Unmarshal([]byte(strings.TrimSpace(raw)), &resp); err != nil {
			t.Fatalf("invalid tools/list JSON in mode %s: %v", mode, err)
		}
		toolsJSON, err := json.Marshal(resp.Result.Tools)
		if err != nil {
			t.Fatalf("marshal tools failed: %v", err)
		}
		return toolsJSON, len(resp.Result.Tools)
	}

	classicBytes, classicCount := listTools(ModeClassic)
	codeBytes, codeCount := listTools(ModeCode)

	if classicCount != 68 {
		t.Fatalf("classic mode tools count = %d, want 68", classicCount)
	}
	if codeCount != 2 {
		t.Fatalf("code mode tools count = %d, want 2", codeCount)
	}
	if len(codeBytes) >= 8*1024 {
		t.Fatalf("code mode tools/list too large: %d bytes (want < 8192)", len(codeBytes))
	}
	reduction := 1.0 - float64(len(codeBytes))/float64(len(classicBytes))
	if reduction < 0.90 {
		t.Fatalf("expected >90%% schema reduction, got %.1f%% (classic=%d, code=%d)", reduction*100, len(classicBytes), len(codeBytes))
	}
	t.Logf("tools/list minified bytes: classic=%d (%d tools) vs code=%d (%d tools), reduction=%.1f%%",
		len(classicBytes), classicCount, len(codeBytes), codeCount, reduction*100)

	// In code mode, direct calls to classic tools must be rejected.
	SetMode(ModeCode)
	req := JSONRPCRequest{
		JSONRPC: "2.0",
		ID:      float64(2),
		Method:  "tools/call",
		Params: map[string]interface{}{
			"name":      "browser_open_tab",
			"arguments": map[string]interface{}{"url": "http://127.0.0.1:3000"},
		},
	}
	out := captureStdout(t, func() { handleMCPRequest(&req) })
	if !strings.Contains(out, `"isError":true`) || !strings.Contains(out, "unknown tool: browser_open_tab") {
		t.Fatalf("expected classic tool call to be rejected in code mode, got: %s", out)
	}
}

func TestPilotSearch(t *testing.T) {
	tests := []struct {
		name    string
		args    map[string]interface{}
		wantSub []string
		wantErr bool
	}{
		{
			name:    "empty returns category index",
			args:    map[string]interface{}{},
			wantSub: []string{"Agent Pilot SDK (68 methods", "tabs (", "recorder (", "openTab", "pilot.call"},
		},
		{
			name:    "keyword query matches network",
			args:    map[string]interface{}{"query": "network"},
			wantSub: []string{"listNetworkRequests", "getNetworkRequest"},
		},
		{
			name:    "category filter recorder",
			args:    map[string]interface{}{"category": "recorder"},
			wantSub: []string{"recorderStart", "recorderMeasure", "recorderExport"},
		},
		{
			name:    "exact names lookup camelCase and browser_",
			args:    map[string]interface{}{"names": []interface{}{"openTab", "browser_snapshot"}},
			wantSub: []string{"pilot.openTab(params: {", "url: string;", "pilot.snapshot(params?: {"},
		},
		{
			name:    "unknown category returns error",
			args:    map[string]interface{}{"category": "nonexistent"},
			wantSub: []string{"Unknown category"},
			wantErr: true,
		},
		{
			name:    "unknown exact name returns error",
			args:    map[string]interface{}{"names": []interface{}{"doesNotExist"}},
			wantSub: []string{"Not found: doesNotExist"},
			wantErr: true,
		},
		{
			name:    "no matches returns helpful message",
			args:    map[string]interface{}{"query": "zzznomatchzzz"},
			wantSub: []string{"No SDK methods matched"},
		},
		{
			name:    "limit caps displayed entries",
			args:    map[string]interface{}{"query": "tab", "limit": float64(2)},
			wantSub: []string{"showing 2"},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			out, isErr := executePilotSearch(tc.args)
			if isErr != tc.wantErr {
				t.Fatalf("isErr = %v, want %v; output:\n%s", isErr, tc.wantErr, out)
			}
			for _, sub := range tc.wantSub {
				if !strings.Contains(out, sub) {
					t.Errorf("expected output to contain %q, got:\n%s", sub, out)
				}
			}
		})
	}
}

func decodeCodeModeEnvelope(t *testing.T, raw string) map[string]interface{} {
	t.Helper()
	var env map[string]interface{}
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatalf("invalid code mode JSON %q: %v", raw, err)
	}
	return env
}

func TestPilotExecute(t *testing.T) {
	mockRunner := func(name string, args map[string]interface{}) (string, bool) {
		switch name {
		case "browser_open_tab":
			return `{"id": 42, "url": "` + fmt.Sprint(args["url"]) + `"}`, false
		case "browser_navigate":
			if u, _ := args["url"].(string); strings.Contains(u, "fail") {
				return `Error: navigation failed`, true
			}
			return `{"id": 42, "url": "` + fmt.Sprint(args["url"]) + `"}`, false
		case "browser_snapshot":
			return "button @1 Submit\ninput @2 Email", false
		case "browser_get_devtools_data":
			return `{"consoleErrors": ["TypeError: boom"], "failedRequests": [{"status": 500, "url": "/api/orders"}]}`, false
		case "browser_list_tabs":
			return `[{"id": 42, "url": "http://127.0.0.1:3000"}]`, false
		case "browser_close_tab":
			return fmt.Sprintf(`{"closedTabId": %v}`, args["tabId"]), false
		case "browser_evaluate":
			return `{"api_key": "sk-proj-1234567890abcdefghijklmnop", "password": "super-secret-password"}`, false
		case "browser_get_element":
			return `{"html": "` + strings.Repeat("a", config.CodeModeMaxOutputBytes+100) + `"}`, false
		default:
			return fmt.Sprintf(`Error: unexpected mock call %s`, name), true
		}
	}

	tests := []struct {
		name      string
		args      map[string]interface{}
		wantErr   bool
		wantCheck func(t *testing.T, raw string, env map[string]interface{})
	}{
		{
			name: "sync loop and filter workflow closes tab",
			args: map[string]interface{}{
				"code": `
					const tab = pilot.openTab({ url: "http://127.0.0.1:3000" });
					const results = [];
					try {
						for (const route of ["/ok", "/orders"]) {
							pilot.navigate({ tabId: tab.id, url: "http://127.0.0.1:3000" + route });
							const d = pilot.getDevtoolsData({ tabId: tab.id, errorsOnly: true });
							results.push({ route, errCount: d.consoleErrors.length, status: d.failedRequests[0].status });
						}
						const snap = pilot.snapshot({ tabId: tab.id });
						console.log("checked", results.length);
						return { results, hasSubmit: snap.includes("Submit") };
					} finally {
						pilot.closeTab({ tabId: tab.id });
					}
				`,
			},
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if env["ok"] != true {
					t.Fatalf("expected ok=true, got %v", env)
				}
				if got := int(env["callsUsed"].(float64)); got != 7 {
					t.Fatalf("callsUsed = %d, want 7", got)
				}
				if unclosed, _ := env["unclosedTabIds"].([]interface{}); len(unclosed) != 0 {
					t.Fatalf("expected no unclosed tabs, got %v", unclosed)
				}
				logs, _ := env["logs"].([]interface{})
				if len(logs) != 1 || logs[0] != "checked 2" {
					t.Fatalf("unexpected logs: %v", logs)
				}
				res := env["result"].(map[string]interface{})
				if res["hasSubmit"] != true {
					t.Fatalf("expected hasSubmit=true, got %v", res)
				}
			},
		},
		{
			name: "await syntax works seamlessly",
			args: map[string]interface{}{
				"code": `
					const tab = await pilot.openTab({ url: "http://127.0.0.1:3000" });
					const tabs = await pilot.call("browser_list_tabs");
					const hasOpen = pilot.methods().includes("openTab");
					await pilot.call("closeTab", { tabId: tab.id });
					return { count: tabs.length, hasOpen };
				`,
			},
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				res := env["result"].(map[string]interface{})
				if int(res["count"].(float64)) != 1 || res["hasOpen"] != true {
					t.Fatalf("unexpected result: %v", res)
				}
			},
		},
		{
			name: "try/catch handles bridge error",
			args: map[string]interface{}{
				"code": `
					const tab = pilot.openTab({ url: "http://127.0.0.1:3000" });
					let caught = "";
					try {
						pilot.navigate({ tabId: tab.id, url: "http://127.0.0.1:3000/fail" });
					} catch (e) {
						caught = String(e.message || e);
					} finally {
						pilot.closeTab({ tabId: tab.id });
					}
					return { caught };
				`,
			},
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				res := env["result"].(map[string]interface{})
				if !strings.Contains(fmt.Sprint(res["caught"]), "navigation failed") {
					t.Fatalf("expected caught error, got %v", res)
				}
			},
		},
		{
			name: "uncaught bridge error reports failedCall and unclosedTabIds",
			args: map[string]interface{}{
				"code": `
					const tab = pilot.openTab({ url: "http://127.0.0.1:3000" });
					pilot.navigate({ tabId: tab.id, url: "http://127.0.0.1:3000/fail" });
				`,
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if env["ok"] != false {
					t.Fatalf("expected ok=false, got %v", env)
				}
				fc, _ := env["failedCall"].(map[string]interface{})
				if fc == nil || fc["method"] != "navigate" || fc["tool"] != "browser_navigate" {
					t.Fatalf("expected failedCall for navigate, got %v", env["failedCall"])
				}
				unclosed, _ := env["unclosedTabIds"].([]interface{})
				if len(unclosed) != 1 || int(unclosed[0].(float64)) != 42 {
					t.Fatalf("expected unclosedTabIds=[42], got %v", unclosed)
				}
			},
		},
		{
			name: "sandbox hides host globals",
			args: map[string]interface{}{
				"code": `
					return {
						process: typeof process,
						require: typeof require,
						fetch: typeof fetch,
						fs: typeof fs,
						Buffer: typeof Buffer,
					};
				`,
			},
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				res := env["result"].(map[string]interface{})
				for _, k := range []string{"process", "require", "fetch", "fs", "Buffer"} {
					if res[k] != "undefined" {
						t.Errorf("expected global %s to be undefined, got %v", k, res[k])
					}
				}
			},
		},
		{
			name: "secrets are redacted in result and logs",
			args: map[string]interface{}{
				"code": `
					const secret = pilot.evaluate({ script: "1" });
					console.log("leaked:", secret.api_key);
					return secret;
				`,
			},
			wantCheck: func(t *testing.T, raw string, env map[string]interface{}) {
				if strings.Contains(raw, "sk-proj-1234567890abcdefghijklmnop") {
					t.Fatalf("API key was not redacted:\n%s", raw)
				}
				if strings.Contains(raw, "super-secret-password") {
					t.Fatalf("password was not redacted:\n%s", raw)
				}
				if env["_maskedCount"] == nil {
					t.Fatalf("expected _maskedCount metadata on redacted envelope: %v", env)
				}
			},
		},
		{
			name: "infinite loop interrupted by timeout",
			args: map[string]interface{}{
				"code":      `while (true) {}`,
				"timeoutMs": float64(150),
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if !strings.Contains(fmt.Sprint(env["error"]), "timed out") {
					t.Fatalf("expected timeout error, got %v", env["error"])
				}
			},
		},
		{
			name: "sleep interrupted by timeout",
			args: map[string]interface{}{
				"code":      `pilot.sleep(10000);`,
				"timeoutMs": float64(150),
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if !strings.Contains(fmt.Sprint(env["error"]), "timed out") {
					t.Fatalf("expected timeout error on sleep, got %v", env["error"])
				}
			},
		},
		{
			name: "stack overflow caught cleanly",
			args: map[string]interface{}{
				"code": `function boom() { return boom(); } boom();`,
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if env["ok"] != false || fmt.Sprint(env["error"]) == "" {
					t.Fatalf("expected stack overflow error, got %v", env)
				}
			},
		},
		{
			name: "maxCalls limit enforced",
			args: map[string]interface{}{
				"code": `
					for (let i = 0; i < 5; i++) {
						pilot.listTabs();
					}
				`,
				"maxCalls": float64(3),
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if !strings.Contains(fmt.Sprint(env["error"]), "maxCalls limit exceeded") {
					t.Fatalf("expected maxCalls error, got %v", env["error"])
				}
				if got := int(env["callsUsed"].(float64)); got != 3 {
					t.Fatalf("callsUsed = %d, want 3", got)
				}
			},
		},
		{
			name: "unresolved pending Promise rejected",
			args: map[string]interface{}{
				"code": `return new Promise(() => {});`,
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if !strings.Contains(fmt.Sprint(env["error"]), "pending Promise") {
					t.Fatalf("expected pending Promise error, got %v", env["error"])
				}
			},
		},
		{
			name: "output size cap enforced",
			args: map[string]interface{}{
				"code": `return pilot.getElement({ selector: "#big" });`,
			},
			wantErr: true,
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				if !strings.Contains(fmt.Sprint(env["error"]), "max size") {
					t.Fatalf("expected output max size error, got %v", env["error"])
				}
			},
		},
		{
			name: "log cap enforced",
			args: map[string]interface{}{
				"code": `
					for (let i = 0; i < 300; i++) console.log("line", i);
					return "done";
				`,
			},
			wantCheck: func(t *testing.T, _ string, env map[string]interface{}) {
				logs, _ := env["logs"].([]interface{})
				if len(logs) != config.CodeModeMaxLogEntries+1 {
					t.Fatalf("expected %d log entries incl truncation marker, got %d", config.CodeModeMaxLogEntries+1, len(logs))
				}
				if logs[len(logs)-1] != "... [logs truncated]" {
					t.Fatalf("expected truncation marker, got %v", logs[len(logs)-1])
				}
			},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			raw, isErr := runCodeModeScript(context.Background(), tc.args, mockRunner)
			if isErr != tc.wantErr {
				t.Fatalf("isErr = %v, want %v; raw:\n%s", isErr, tc.wantErr, raw)
			}
			env := decodeCodeModeEnvelope(t, raw)
			if tc.wantCheck != nil {
				tc.wantCheck(t, raw, env)
			}
		})
	}
}

func TestPilotExecuteValidationErrors(t *testing.T) {
	noop := func(name string, args map[string]interface{}) (string, bool) { return `{}`, false }
	cases := []struct {
		name    string
		args    map[string]interface{}
		wantSub string
	}{
		{name: "missing code", args: map[string]interface{}{}, wantSub: "missing required parameter"},
		{name: "blank code", args: map[string]interface{}{"code": "   "}, wantSub: "missing required parameter"},
		{name: "oversized script", args: map[string]interface{}{"code": strings.Repeat("a", config.MaxCodeModeScriptBytes+1)}, wantSub: "maximum size"},
		{name: "bad timeout type", args: map[string]interface{}{"code": "return 1;", "timeoutMs": "fast"}, wantSub: "must be an integer"},
		{name: "timeout too small", args: map[string]interface{}{"code": "return 1;", "timeoutMs": float64(5)}, wantSub: ">= 100"},
		{name: "maxCalls zero", args: map[string]interface{}{"code": "return 1;", "maxCalls": float64(0)}, wantSub: ">= 1"},
	}

	if got := config.CodeModeDefaultMaxCalls; got != 150 {
		t.Fatalf("CodeModeDefaultMaxCalls = %d, want 150", got)
	}
	if got := config.CodeModeMaxCalls; got != 500 {
		t.Fatalf("CodeModeMaxCalls = %d, want 500", got)
	}

	rawDefault, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
		"code": `for (let i = 0; i < 65; i++) pilot.listTabs(); return 65;`,
	}, noop)
	if isErr || !strings.Contains(rawDefault, `"callsUsed": 65`) {
		t.Fatalf("expected default maxCalls=150 to allow 65 calls, got isErr=%v raw=%s", isErr, rawDefault)
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			raw, isErr := runCodeModeScript(context.Background(), tc.args, noop)
			if !isErr || !strings.Contains(raw, tc.wantSub) {
				t.Fatalf("expected error containing %q, got isErr=%v raw=%q", tc.wantSub, isErr, raw)
			}
		})
	}
}

func TestCodeModeConcurrentMultiAgent(t *testing.T) {
	const workers = 6
	var totalCalls atomic.Int64

	mockRunner := func(name string, args map[string]interface{}) (string, bool) {
		totalCalls.Add(1)
		time.Sleep(5 * time.Millisecond)
		if name == "browser_open_tab" {
			return fmt.Sprintf(`{"id": %v}`, args["url"]), false
		}
		return fmt.Sprintf(`{"ok": true, "echo": %q}`, fmt.Sprint(args["url"])), false
	}

	var wg sync.WaitGroup
	errs := make(chan error, workers)
	for i := range workers {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			code := fmt.Sprintf(`
				globalThis.marker = %d;
				const a = pilot.openTab({ url: "%d" });
				const b = pilot.navigate({ tabId: a.id, url: "agent-%d" });
				return { marker: globalThis.marker, tabId: a.id, echo: b.echo };
			`, id, 100+id, id)
			raw, isErr := runCodeModeScript(context.Background(), map[string]interface{}{"code": code}, mockRunner)
			if isErr {
				errs <- fmt.Errorf("worker %d failed: %s", id, raw)
				return
			}
			env := decodeCodeModeEnvelope(t, raw)
			res := env["result"].(map[string]interface{})
			if int(res["marker"].(float64)) != id || int(res["tabId"].(float64)) != 100+id || res["echo"] != fmt.Sprintf("agent-%d", id) {
				errs <- fmt.Errorf("worker %d cross-talk detected: %v", id, res)
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Error(err)
	}
	if got := totalCalls.Load(); got != workers*2 {
		t.Fatalf("totalCalls = %d, want %d", got, workers*2)
	}
}

func TestCodeModeIdentityScopingAndEphemeralIsolation(t *testing.T) {
	t.Run("top-level agentName and agentColor propagate cleanly across concurrent runs", func(t *testing.T) {
		const workers = 4
		var mu sync.Mutex
		seen := make(map[string][]string)

		mockRunner := func(name string, args map[string]interface{}) (string, bool) {
			mu.Lock()
			key := fmt.Sprint(args["agentName"])
			seen[key] = append(seen[key], fmt.Sprint(args["agentColor"]))
			mu.Unlock()
			time.Sleep(5 * time.Millisecond)
			if name == "browser_open_tab" {
				return `{"id": 10}`, false
			}
			return `{"ok": true}`, false
		}

		colors := []string{"blue", "purple", "green", "red"}
		var wg sync.WaitGroup
		errs := make(chan error, workers)
		for i := range workers {
			wg.Add(1)
			go func(id int) {
				defer wg.Done()
				name := fmt.Sprintf("QA-Worker-%d", id)
				color := colors[id]
				raw, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
					"agentName":  name,
					"agentColor": color,
					"code":       `const t = pilot.openTab({ url: "https://example.test" }); pilot.navigate({ tabId: t.id, url: "https://example.test/next" }); pilot.closeTab({ tabId: t.id }); return true;`,
				}, mockRunner)
				if isErr {
					errs <- fmt.Errorf("worker %d failed: %s", id, raw)
				}
			}(i)
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			t.Error(err)
		}

		for i := range workers {
			name := fmt.Sprintf("QA-Worker-%d", i)
			got := seen[name]
			if len(got) != 3 {
				t.Fatalf("expected 3 calls for %s, got %v", name, got)
			}
			for _, c := range got {
				if c != colors[i] {
					t.Fatalf("color cross-talk for %s: got %q want %q", name, c, colors[i])
				}
			}
		}
	})

	t.Run("unnamed concurrent runs get distinct ephemeral agentIds while sequential runs omit override", func(t *testing.T) {
		// Sequential run: no ephemeral agentId injected
		var seqAgentID interface{}
		rawSeq, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `pilot.listTabs(); return true;`,
		}, func(name string, args map[string]interface{}) (string, bool) {
			seqAgentID = args["agentId"]
			return `[]`, false
		})
		if isErr {
			t.Fatalf("sequential run failed: %s", rawSeq)
		}
		if seqAgentID != nil {
			t.Fatalf("expected sequential unnamed run to leave agentId unset, got %#v", seqAgentID)
		}

		// Concurrent overlapping runs: second (or more) overlapping run receives ephemeral agentId
		entered := make(chan struct{}, 2)
		release := make(chan struct{})
		var mu sync.Mutex
		ids := make([]string, 0, 2)

		mockRunner := func(name string, args map[string]interface{}) (string, bool) {
			mu.Lock()
			ids = append(ids, fmt.Sprint(args["agentId"]))
			mu.Unlock()
			entered <- struct{}{}
			<-release
			return `[]`, false
		}

		var wg sync.WaitGroup
		wg.Add(2)
		for range 2 {
			go func() {
				defer wg.Done()
				_, _ = runCodeModeScript(context.Background(), map[string]interface{}{
					"code": `pilot.listTabs(); return true;`,
				}, mockRunner)
			}()
		}
		<-entered
		<-entered
		close(release)
		wg.Wait()

		if len(ids) != 2 {
			t.Fatalf("expected 2 ids, got %v", ids)
		}
		if ids[0] == ids[1] {
			t.Fatalf("expected overlapping unnamed runs to have distinct agentId scopes, got %v", ids)
		}
		if !strings.Contains(ids[0], ":run_") && !strings.Contains(ids[1], ":run_") {
			t.Fatalf("expected at least one overlapping unnamed run to receive :run_ ephemeral agentId, got %v", ids)
		}
	})

	t.Run("latches agentName and agentColor from openTab onto subsequent calls", func(t *testing.T) {
		var calls []map[string]interface{}
		raw, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `
				const t = pilot.openTab({ url: "https://example.test", agentName: "QA-Ops", agentColor: "blue" });
				pilot.navigate({ tabId: t.id, url: "https://example.test/a" });
				pilot.closeTab({ tabId: t.id });
				return true;
			`,
		}, func(name string, args map[string]interface{}) (string, bool) {
			cp := make(map[string]interface{}, len(args))
			for k, v := range args {
				cp[k] = v
			}
			calls = append(calls, cp)
			if name == "browser_open_tab" {
				return `{"id": 77}`, false
			}
			return `{"ok": true}`, false
		})
		if isErr {
			t.Fatalf("latched script failed: %s", raw)
		}
		if len(calls) != 3 {
			t.Fatalf("expected 3 calls, got %d", len(calls))
		}
		for i, c := range calls {
			if c["agentName"] != "QA-Ops" || c["agentColor"] != "blue" {
				t.Fatalf("call %d missing latched identity: %#v", i, c)
			}
		}
	})
}

func TestCodeModeDiagnosticsAndContextTracking(t *testing.T) {
	t.Run("overflow includes largestFields sorted descending", func(t *testing.T) {
		raw, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `return { tiny: "ok", big: "x".repeat(450000), huge: "y".repeat(600000) };`,
		}, func(name string, args map[string]interface{}) (string, bool) { return `{}`, false })
		if !isErr {
			t.Fatalf("expected overflow error")
		}
		env := decodeCodeModeEnvelope(t, raw)
		errStr, _ := env["error"].(string)
		if !strings.Contains(errStr, "largest fields:") || !strings.Contains(errStr, "huge") || !strings.Contains(errStr, "big") {
			t.Fatalf("expected overflow error to name top fields, got: %s", errStr)
		}
		fields, ok := env["largestFields"].([]interface{})
		if !ok || len(fields) < 3 {
			t.Fatalf("expected largestFields array, got: %#v", env["largestFields"])
		}
		first := fields[0].(map[string]interface{})
		second := fields[1].(map[string]interface{})
		if first["field"] != "huge" || second["field"] != "big" {
			t.Fatalf("expected [huge, big, ...], got: %#v", fields)
		}
	})

	t.Run("sync method .catch hint", func(t *testing.T) {
		raw, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `return pilot.openTab({ url: "https://example.test" }).catch(() => null);`,
		}, func(name string, args map[string]interface{}) (string, bool) { return `{"id": 1}`, false })
		if !isErr {
			t.Fatalf("expected error when calling .catch on sync result")
		}
		env := decodeCodeModeEnvelope(t, raw)
		errStr, _ := env["error"].(string)
		if !strings.Contains(errStr, "synchronous") || !strings.Contains(errStr, "try/catch") {
			t.Fatalf("expected sync try/catch hint, got: %s", errStr)
		}
	})

	t.Run("tracks unclosedContextIds and omits when closed", func(t *testing.T) {
		rawLeak, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `const c = pilot.createContext({ name: "leak", headless: true }); return c.contextId;`,
		}, func(name string, args map[string]interface{}) (string, bool) {
			return `{"contextId": "ctx-leak-1", "name": "leak"}`, false
		})
		if isErr {
			t.Fatalf("createContext leak test failed: %s", rawLeak)
		}
		envLeak := decodeCodeModeEnvelope(t, rawLeak)
		ctxs, ok := envLeak["unclosedContextIds"].([]interface{})
		if !ok || len(ctxs) != 1 || ctxs[0] != "ctx-leak-1" {
			t.Fatalf("expected unclosedContextIds=['ctx-leak-1'], got %#v", envLeak["unclosedContextIds"])
		}

		rawClean, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `const c = pilot.createContext({ name: "clean", headless: true }); pilot.closeContext({ contextId: c.contextId }); return true;`,
		}, func(name string, args map[string]interface{}) (string, bool) {
			if name == "browser_create_context" {
				return `{"contextId": "ctx-clean-1", "name": "clean"}`, false
			}
			return `{"success": true, "contextId": "ctx-clean-1"}`, false
		})
		if isErr {
			t.Fatalf("createContext clean test failed: %s", rawClean)
		}
		envClean := decodeCodeModeEnvelope(t, rawClean)
		if _, exists := envClean["unclosedContextIds"]; exists {
			t.Fatalf("expected unclosedContextIds omitted after close, got %#v", envClean["unclosedContextIds"])
		}
	})

	t.Run("tracks implicitly created isolatedContext and prunes child tabs on closeContext", func(t *testing.T) {
		rawImplicit, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `pilot.openTab({ isolatedContext: "iso-1", url: "https://example.test" }); return true;`,
		}, func(name string, args map[string]interface{}) (string, bool) {
			return `{"id": -100, "contextId": "ctx-iso-1"}`, false
		})
		if isErr {
			t.Fatalf("implicit isolatedContext test failed: %s", rawImplicit)
		}
		envImp := decodeCodeModeEnvelope(t, rawImplicit)
		ctxs, ok := envImp["unclosedContextIds"].([]interface{})
		if !ok || len(ctxs) != 1 || ctxs[0] != "ctx-iso-1" {
			t.Fatalf("expected unclosedContextIds=['ctx-iso-1'], got %#v", envImp["unclosedContextIds"])
		}

		rawPruned, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
			"code": `
				const c = pilot.createContext({ name: "p", headless: true });
				pilot.openTab({ contextId: c.contextId, url: "https://example.test" });
				pilot.closeContext({ contextId: c.contextId });
				return true;
			`,
		}, func(name string, args map[string]interface{}) (string, bool) {
			switch name {
			case "browser_create_context":
				return `{"contextId": "ctx-p-1", "name": "p"}`, false
			case "browser_open_tab":
				return `{"id": -200, "contextId": "ctx-p-1"}`, false
			default:
				return `{"success": true, "contextId": "ctx-p-1"}`, false
			}
		})
		if isErr {
			t.Fatalf("closeContext prune test failed: %s", rawPruned)
		}
		envPruned := decodeCodeModeEnvelope(t, rawPruned)
		if tabs, _ := envPruned["unclosedTabIds"].([]interface{}); len(tabs) != 0 {
			t.Fatalf("expected unclosedTabIds=[] after closeContext, got %#v", envPruned["unclosedTabIds"])
		}
		if _, exists := envPruned["unclosedContextIds"]; exists {
			t.Fatalf("expected unclosedContextIds omitted after closeContext, got %#v", envPruned["unclosedContextIds"])
		}
		if lastID, _ := envPruned["lastTabId"].(float64); lastID != 0 {
			t.Fatalf("expected lastTabId=0 after closeContext, got %#v", envPruned["lastTabId"])
		}
	})

	t.Run("pilot_search exposes diff and settle signatures from mcpTools", func(t *testing.T) {
		out, isErr := executePilotSearch(map[string]interface{}{
			"names": []interface{}{"browser_snapshot", "browser_click", "browser_wait_for"},
		})
		if isErr {
			t.Fatalf("pilot_search failed: %s", out)
		}
		for _, want := range []string{"diff?: boolean", "snapshotDiff?: boolean", "settle?: boolean", "quietMs?: integer", "settleTimeoutMs?: integer"} {
			if !strings.Contains(out, want) {
				t.Fatalf("expected pilot_search output to contain %q, got:\n%s", want, out)
			}
		}
	})

	t.Run("concurrent multi-subagent snapshot diff and settle pass distinct scopes", func(t *testing.T) {
		var (
			mu       sync.Mutex
			recorded = make([]map[string]interface{}, 0, 8)
			wg       sync.WaitGroup
		)
		workers := []string{"QA-Alpha", "QA-Beta", "QA-Gamma"}
		for _, w := range workers {
			wg.Add(1)
			go func(workerName string) {
				defer wg.Done()
				raw, isErr := runCodeModeScript(context.Background(), map[string]interface{}{
					"agentName": workerName,
					"code": `
						const s1 = pilot.snapshot({ tabId: 77, diff: true, settle: true });
						const c1 = pilot.click({ tabId: 77, selector: '@1', settle: true, snapshotDiff: true });
						return { s1, c1 };
					`,
				}, func(name string, args map[string]interface{}) (string, bool) {
					cp := make(map[string]interface{}, len(args)+1)
					for k, v := range args {
						cp[k] = v
					}
					cp["_tool"] = name
					mu.Lock()
					recorded = append(recorded, cp)
					mu.Unlock()
					return `{"mode":"delta","hasChanges":false}`, false
				})
				if isErr {
					t.Errorf("worker %s failed: %s", workerName, raw)
				}
			}(w)
		}
		wg.Wait()
		if len(recorded) != 6 {
			t.Fatalf("expected 6 recorded tool calls across 3 workers, got %d", len(recorded))
		}
		seenNames := map[string]int{}
		for _, call := range recorded {
			n, _ := call["agentName"].(string)
			seenNames[n]++
			if call["settle"] != true {
				t.Fatalf("expected settle=true forwarded on %#v", call)
			}
			if call["_tool"] == "browser_snapshot" && call["diff"] != true {
				t.Fatalf("expected diff=true on snapshot call: %#v", call)
			}
			if call["_tool"] == "browser_click" && call["snapshotDiff"] != true {
				t.Fatalf("expected snapshotDiff=true on click call: %#v", call)
			}
		}
		for _, w := range workers {
			if seenNames[w] != 2 {
				t.Fatalf("expected worker %s to have 2 scoped calls, got %#v", w, seenNames)
			}
		}
	})
}

func TestCodeModeTimeoutInterruptsHostCallAndClampsSleepOverflow(t *testing.T) {
	start := time.Now()
	raw, isErr := runCodeModeScriptWithContext(context.Background(), map[string]interface{}{
		"code":      `return pilot.waitFor({ text: "never" });`,
		"timeoutMs": 150,
	}, func(ctx context.Context, name string, args map[string]interface{}) (string, bool) {
		<-ctx.Done()
		return ctx.Err().Error(), true
	})
	elapsed := time.Since(start)
	if !isErr || !strings.Contains(raw, "timed out") {
		t.Fatalf("expected timeout error from slow host call, got isErr=%v raw=%s", isErr, raw)
	}
	if elapsed > 2*time.Second {
		t.Fatalf("expected timeoutMs to cancel host call promptly, took %v", elapsed)
	}

	// Huge sleep value must not overflow int64 Duration to negative and return immediately.
	startSleep := time.Now()
	rawSleep, isSleepErr := runCodeModeScript(context.Background(), map[string]interface{}{
		"code":      `pilot.sleep(1e15); return "should-not-complete";`,
		"timeoutMs": 120,
	}, func(name string, args map[string]interface{}) (string, bool) {
		return "{}", false
	})
	if !isSleepErr || !strings.Contains(rawSleep, "timed out") {
		t.Fatalf("expected huge pilot.sleep to time out cleanly, got isErr=%v raw=%s", isSleepErr, rawSleep)
	}
	if time.Since(startSleep) < 80*time.Millisecond {
		t.Fatalf("pilot.sleep overflowed negative and returned early in %v", time.Since(startSleep))
	}
}
