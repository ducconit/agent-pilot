package mcp

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/ducconit/agent-pilot/cli/config"
)

func captureStdout(t *testing.T, fn func()) string {
	t.Helper()
	oldStdout := os.Stdout
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatalf("failed to create pipe: %v", err)
	}
	os.Stdout = w
	done := make(chan string, 1)
	go func() {
		var buf bytes.Buffer
		_, _ = io.Copy(&buf, r)
		done <- buf.String()
	}()

	fn()

	_ = w.Close()
	os.Stdout = oldStdout
	return <-done
}

func TestValidateToolArguments(t *testing.T) {
	prev := CurrentMode()
	t.Cleanup(func() { SetMode(prev) })

	// Default Code Mode validates pilot_search / pilot_execute and hides Classic tools.
	SetMode(ModeCode)
	if err := validateToolArguments("pilot_execute", map[string]interface{}{}); err == nil {
		t.Fatalf("expected missing required 'code' error for pilot_execute")
	}
	if err := validateToolArguments("pilot_execute", map[string]interface{}{"code": "return 1;"}); err != nil {
		t.Fatalf("expected valid pilot_execute args to pass, got: %v", err)
	}
	if err := validateToolArguments("browser_open_tab", map[string]interface{}{"url": "https://example.com"}); err == nil {
		t.Fatalf("expected browser_open_tab to be hidden in Code Mode")
	}

	// Classic Mode validates all 68 discrete browser_* tools.
	SetMode(ModeClassic)
	if err := validateToolArguments("browser_open_tab", map[string]interface{}{}); err == nil {
		t.Fatalf("expected missing required parameter error for browser_open_tab")
	}

	if err := validateToolArguments("browser_open_tab", map[string]interface{}{"url": "https://example.com"}); err != nil {
		t.Fatalf("expected valid args to pass, got: %v", err)
	}

	if err := validateToolArguments("browser_type", map[string]interface{}{"selector": "#x"}); err == nil {
		t.Fatalf("expected missing 'text' to be rejected for browser_type")
	}

	if err := validateToolArguments("browser_type", map[string]interface{}{"text": "hello"}); err != nil {
		t.Fatalf("expected browser_type with only 'text' (no selector) to pass, got: %v", err)
	}

	if err := validateToolArguments("does_not_exist", map[string]interface{}{}); err == nil {
		t.Fatalf("expected unknown tool error")
	}
}

func TestReadMCPLine(t *testing.T) {
	reader := bufio.NewReaderSize(strings.NewReader("{\"a\":1}\nsecond line\n"), 64*1024)

	line, dropped, err := readMCPLine(reader)
	if err != nil || dropped || string(bytes.TrimSpace(line)) != "{\"a\":1}" {
		t.Fatalf("unexpected first line result: line=%q dropped=%v err=%v", line, dropped, err)
	}

	line, dropped, err = readMCPLine(reader)
	if err != nil || dropped || string(bytes.TrimSpace(line)) != "second line" {
		t.Fatalf("unexpected second line result: line=%q dropped=%v err=%v", line, dropped, err)
	}

	if _, _, err = readMCPLine(reader); err != io.EOF {
		t.Fatalf("expected io.EOF at end of input, got %v", err)
	}
}

func TestReadMCPLineOversizedDropped(t *testing.T) {
	huge := strings.Repeat("x", config.MaxMCPLineBytes+1024) + "\n" + "{\"ok\":true}\n"
	reader := bufio.NewReaderSize(strings.NewReader(huge), 64*1024)

	line, dropped, err := readMCPLine(reader)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !dropped || line != nil {
		t.Fatalf("expected oversized line to be dropped, got line=%d bytes dropped=%v", len(line), dropped)
	}

	line, dropped, err = readMCPLine(reader)
	if err != nil || dropped || string(bytes.TrimSpace(line)) != "{\"ok\":true}" {
		t.Fatalf("expected recovery after oversized line, got line=%q dropped=%v err=%v", line, dropped, err)
	}
}

func TestNotificationReceivesNoResponse(t *testing.T) {
	req := JSONRPCRequest{JSONRPC: "2.0", Method: "notifications/initialized", Params: map[string]interface{}{}}
	out := captureStdout(t, func() {
		handleMCPRequest(&req)
	})
	if out != "" {
		t.Fatalf("notifications must not receive a response, got: %q", out)
	}

	unknownNote := JSONRPCRequest{JSONRPC: "2.0", Method: "notifications/something_else"}
	out = captureStdout(t, func() {
		handleMCPRequest(&unknownNote)
	})
	if out != "" {
		t.Fatalf("unknown notifications must be ignored, got: %q", out)
	}
}

func TestUnknownMethodReturns32601(t *testing.T) {
	req := JSONRPCRequest{JSONRPC: "2.0", ID: float64(7), Method: "does/not/exist"}
	out := captureStdout(t, func() {
		handleMCPRequest(&req)
	})

	var resp map[string]interface{}
	if err := json.Unmarshal([]byte(strings.TrimSpace(out)), &resp); err != nil {
		t.Fatalf("invalid JSON-RPC response %q: %v", out, err)
	}
	errObj, _ := resp["error"].(map[string]interface{})
	if errObj == nil || errObj["code"].(float64) != -32601 {
		t.Fatalf("expected -32601 method not found response, got: %s", out)
	}
}

func TestToolsCallMissingRequiredIsError(t *testing.T) {
	SetMode(ModeClassic)
	t.Cleanup(func() { SetMode(ModeCode) })
	req := JSONRPCRequest{
		JSONRPC: "2.0",
		ID:      float64(11),
		Method:  "tools/call",
		Params: map[string]interface{}{
			"name":      "browser_open_tab",
			"arguments": map[string]interface{}{},
		},
	}
	out := captureStdout(t, func() {
		handleMCPRequest(&req)
	})

	var resp struct {
		Result struct {
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
			IsError bool `json:"isError"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(strings.TrimSpace(out)), &resp); err != nil {
		t.Fatalf("invalid response %q: %v", out, err)
	}
	if !resp.Result.IsError || len(resp.Result.Content) == 0 || !strings.Contains(resp.Result.Content[0].Text, "missing required parameter") {
		t.Fatalf("expected missing-parameter error result, got: %s", out)
	}
}

func TestToolsListDoesNotDispatch(t *testing.T) {
	SetMode(ModeCode)
	defaultReq := JSONRPCRequest{JSONRPC: "2.0", ID: float64(2), Method: "tools/list"}
	defaultOut := captureStdout(t, func() {
		handleMCPRequest(&defaultReq)
	})
	if !strings.Contains(defaultOut, "pilot_search") || !strings.Contains(defaultOut, "pilot_execute") {
		t.Fatalf("expected default Code Mode tools/list to return pilot_search and pilot_execute, got: %s", defaultOut)
	}

	SetMode(ModeClassic)
	t.Cleanup(func() { SetMode(ModeCode) })
	req := JSONRPCRequest{JSONRPC: "2.0", ID: float64(3), Method: "tools/list"}
	out := captureStdout(t, func() {
		handleMCPRequest(&req)
	})
	if !strings.Contains(out, "browser_run_actions") {
		t.Fatalf("expected classic tools/list to return the registry, got: %s", out)
	}
}

// TestMCPToolDispatchTargetsExist guards against the class of bug where an MCP
// tool dispatching to a method the extension does not implement (e.g. a stale
// "tabs.navigate" route) silently returns "Unknown method".
func TestMCPToolDispatchTargetsExist(t *testing.T) {
	// Methods served by the Go bridge itself instead of the extension
	bridgeLocal := map[string]bool{
		"devtools.runtime": true, "accessibility.snapshot": true, "screencast.record": true,
		"contexts.create": true, "contexts.list": true, "contexts.close": true,
		"lighthouse.audit": true, "lighthouse.analyze": true, "performance.analyzeInsight": true,
		"memory.analyzeSnapshot": true,
		"developerTools.list":    true, "developerTools.execute": true,
		"webmcp.list": true, "webmcp.execute": true,
		"pwa.getOsAppState": true, "pwa.install": true, "pwa.launch": true, "pwa.uninstall": true,
		"instances.list":   true,
		"instances.select": true,
	}

	// Extension handler keys: `"method": async (...)` in each handler module and
	// legacy aliases `"method": someHandlers[...]` in agent-handlers/index.js.
	handlerFiles, err := filepath.Glob(filepath.Join("..", "..", "extensions", "background", "agent-handlers", "*.js"))
	if err != nil || len(handlerFiles) == 0 {
		t.Skipf("extension handler modules not found (running outside the repo?): %v", err)
	}

	keyPattern := regexp.MustCompile(`"([a-zA-Z][a-zA-Z0-9.\-]*)"\s*:\s*(?:async\s*\(|[a-zA-Z]+Handlers\[)`)
	supported := map[string]bool{}
	for _, file := range handlerFiles {
		data, readErr := os.ReadFile(file)
		if readErr != nil {
			t.Fatalf("cannot read %s: %v", file, readErr)
		}
		for _, match := range keyPattern.FindAllStringSubmatch(string(data), -1) {
			supported[match[1]] = true
		}
	}
	if len(supported) == 0 {
		t.Fatal("no extension handler methods parsed; the handler registry format changed")
	}

	dispatchSource, err := os.ReadFile("dispatch.go")
	if err != nil {
		t.Fatalf("cannot read mcp_dispatch.go: %v", err)
	}
	targetPattern := regexp.MustCompile(`DispatchCommand\("([a-zA-Z][a-zA-Z0-9.\-]*)"`)
	targets := targetPattern.FindAllStringSubmatch(string(dispatchSource), -1)

	allMethods := make(map[string]bool)
	for _, m := range mcpToolBridgeMap {
		allMethods[m] = true
	}
	for _, match := range targets {
		allMethods[match[1]] = true
	}
	if len(allMethods) == 0 {
		t.Fatal("no dispatch targets found in mcp_dispatch.go")
	}

	for method := range allMethods {
		if supported[method] || bridgeLocal[method] {
			continue
		}
		t.Errorf("MCP tool dispatches to %q, but no extension handler implements it", method)
	}
}

func TestProcessScreenshotResult(t *testing.T) {
	sampleDataURL := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
	rawPayload := map[string]interface{}{
		"success":         true,
		"tabId":           float64(42),
		"isBackgroundTab": false,
		"dataUrl":         sampleDataURL,
	}

	t.Run("DefaultSavesToLocalFileWithoutDataURL", func(t *testing.T) {
		tmpDir := t.TempDir()
		prevWd, _ := os.Getwd()
		_ = os.Chdir(tmpDir)
		defer func() { _ = os.Chdir(prevWd) }()

		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{})
		if isErr {
			t.Fatalf("unexpected error: %s", resText)
		}

		var parsed map[string]interface{}
		if err := json.Unmarshal([]byte(resText), &parsed); err != nil {
			t.Fatalf("failed to parse json result: %v", err)
		}

		if _, hasDataURL := parsed["dataUrl"]; hasDataURL {
			t.Errorf("expected dataUrl to be omitted from default output")
		}

		filePath, ok := parsed["path"].(string)
		if !ok || filePath == "" {
			t.Fatalf("expected path to be returned, got %v", parsed["path"])
		}
		t.Cleanup(func() { _ = os.Remove(filePath) })

		expectedTempDir, _ := filepath.Abs(os.TempDir())
		if !strings.HasPrefix(filePath, expectedTempDir) {
			t.Errorf("expected default screenshot to be saved in OS temp dir %s, got %s", expectedTempDir, filePath)
		}

		if _, err := os.Stat(filePath); os.IsNotExist(err) {
			t.Errorf("expected screenshot file to exist at %s", filePath)
		}

		bytesCount, ok := parsed["bytes"].(float64)
		if !ok || bytesCount <= 0 {
			t.Errorf("expected positive bytes count, got %v", parsed["bytes"])
		}
	})

	t.Run("CustomOutputPathSpecified", func(t *testing.T) {
		tmpDir := t.TempDir()
		customPath := filepath.Join(tmpDir, "subfolder", "test_screen.png")

		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"path": customPath,
		})
		if isErr {
			t.Fatalf("unexpected error: %s", resText)
		}

		var parsed map[string]interface{}
		if err := json.Unmarshal([]byte(resText), &parsed); err != nil {
			t.Fatalf("failed to parse json result: %v", err)
		}

		if _, hasDataURL := parsed["dataUrl"]; hasDataURL {
			t.Errorf("expected dataUrl to be omitted")
		}

		if _, err := os.Stat(customPath); os.IsNotExist(err) {
			t.Errorf("expected file to be written to %s", customPath)
		}
	})

	t.Run("Base64FlagTrueReturnsDataURLWithoutDiskWrite", func(t *testing.T) {
		tmpDir := t.TempDir()
		prevWd, _ := os.Getwd()
		_ = os.Chdir(tmpDir)
		defer func() { _ = os.Chdir(prevWd) }()

		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"base64": true,
		})
		if isErr {
			t.Fatalf("unexpected error: %s", resText)
		}

		var parsed map[string]interface{}
		if err := json.Unmarshal([]byte(resText), &parsed); err != nil {
			t.Fatalf("failed to parse json result: %v", err)
		}

		dataURL, ok := parsed["dataUrl"].(string)
		if !ok || dataURL != sampleDataURL {
			t.Errorf("expected original dataUrl returned, got %v", parsed["dataUrl"])
		}

		if _, hasPath := parsed["path"]; hasPath {
			t.Errorf("expected no path when base64 is true and path was not specified")
		}

		entries, _ := os.ReadDir(tmpDir)
		if len(entries) > 0 {
			t.Errorf("expected no files written when base64: true and no path provided")
		}
	})

	t.Run("Base64TrueWithCustomPathWritesFileAndKeepsDataURL", func(t *testing.T) {
		tmpDir := t.TempDir()
		customPath := filepath.Join(tmpDir, "both.png")

		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"base64": true,
			"path":   customPath,
		})
		if isErr {
			t.Fatalf("unexpected error: %s", resText)
		}

		var parsed map[string]interface{}
		if err := json.Unmarshal([]byte(resText), &parsed); err != nil {
			t.Fatalf("failed to parse json result: %v", err)
		}

		if _, ok := parsed["dataUrl"].(string); !ok {
			t.Errorf("expected dataUrl to be present")
		}

		if _, err := os.Stat(customPath); os.IsNotExist(err) {
			t.Errorf("expected file to be written to %s", customPath)
		}
	})

	t.Run("InvalidDataURLFormatReturnsError", func(t *testing.T) {
		badPayload := map[string]interface{}{
			"dataUrl": "invalid-format-without-comma",
		}
		resText, isErr := processScreenshotResult(badPayload, nil, map[string]interface{}{})
		if !isErr || !strings.Contains(resText, "invalid screenshot dataUrl format") {
			t.Errorf("expected invalid format error, got %v (isErr: %v)", resText, isErr)
		}
	})

	t.Run("InvalidBase64PayloadReturnsError", func(t *testing.T) {
		badPayload := map[string]interface{}{
			"dataUrl": "data:image/png;base64,!!!NotBase64!!!",
		}
		resText, isErr := processScreenshotResult(badPayload, nil, map[string]interface{}{})
		if !isErr || !strings.Contains(resText, "failed to decode base64") {
			t.Errorf("expected decode error, got %v (isErr: %v)", resText, isErr)
		}
	})

	t.Run("UnsupportedFileExtensionReturnsError", func(t *testing.T) {
		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"path": "malicious_script.sh",
		})
		if !isErr || !strings.Contains(resText, "unsupported screenshot file extension") {
			t.Errorf("expected unsupported extension error, got %v (isErr: %v)", resText, isErr)
		}
	})

	t.Run("SensitivePathRejected", func(t *testing.T) {
		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"path": "/etc/malicious.png",
		})
		if !isErr || !strings.Contains(resText, "sensitive system path") {
			t.Errorf("expected sensitive path error, got %v (isErr: %v)", resText, isErr)
		}

		resSSH, isErrSSH := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"path": ".ssh/authorized_keys.png",
		})
		if !isErrSSH || !strings.Contains(resSSH, "sensitive user configuration") {
			t.Errorf("expected sensitive config error for .ssh, got %v", resSSH)
		}
	})

	t.Run("FileWriteFailurePropagated", func(t *testing.T) {
		tmpDir := t.TempDir()
		// Create a regular file where a directory is expected to cause MkdirAll failure
		blockerFile := filepath.Join(tmpDir, "blocker")
		if err := os.WriteFile(blockerFile, []byte("x"), 0644); err != nil {
			t.Fatalf("failed to create blocker: %v", err)
		}
		impossiblePath := filepath.Join(blockerFile, "sub", "shot.png")

		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"path": impossiblePath,
		})
		if !isErr || (!strings.Contains(resText, "failed to create directory") && !strings.Contains(resText, "failed to write screenshot")) {
			t.Errorf("expected write or mkdir error, got %v (isErr: %v)", resText, isErr)
		}
	})

	t.Run("SavePathAliasWritesFile", func(t *testing.T) {
		tmpDir := t.TempDir()
		customPath := filepath.Join(tmpDir, "save_path_alias.png")

		resText, isErr := processScreenshotResult(rawPayload, nil, map[string]interface{}{
			"savePath": customPath,
		})
		if isErr {
			t.Fatalf("unexpected error: %s", resText)
		}
		if _, err := os.Stat(customPath); os.IsNotExist(err) {
			t.Errorf("expected file to be written to %s via savePath alias", customPath)
		}
	})

	t.Run("BridgeErrorPropagated", func(t *testing.T) {
		bridgeErr := fmt.Errorf("simulated bridge connection failure")
		resText, isErr := processScreenshotResult(nil, bridgeErr, map[string]interface{}{})
		if !isErr || !strings.Contains(resText, "simulated bridge connection failure") {
			t.Errorf("expected bridge error propagation, got %v (isErr: %v)", resText, isErr)
		}
	})
}

func TestBrowserEvaluateValidation(t *testing.T) {
	prev := CurrentMode()
	SetMode(ModeClassic)
	t.Cleanup(func() { SetMode(prev) })

	// Missing both expression and script returns error
	resText, isErr := executeToolCall("browser_evaluate", map[string]interface{}{})
	if !isErr || !strings.Contains(resText, "missing required parameter") {
		t.Fatalf("expected missing expression/script error, got %q (isErr=%v)", resText, isErr)
	}

	// Schema validation passes with script alias
	if err := validateToolArguments("browser_evaluate", map[string]interface{}{"script": "document.title"}); err != nil {
		t.Fatalf("expected browser_evaluate with script alias to pass schema validation, got %v", err)
	}
}

func TestBrowserScreenshotSchema(t *testing.T) {
	var shotTool *ToolInfo
	for i := range mcpTools {
		if mcpTools[i].Name == "browser_screenshot" {
			shotTool = &mcpTools[i]
			break
		}
	}
	if shotTool == nil {
		t.Fatalf("browser_screenshot tool not found in mcpTools list")
	}

	props, ok := shotTool.InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_screenshot schema has no properties map")
	}

	expectedProps := []string{
		"mode", "selector", "clip", "x", "y", "width", "height", "tabId",
		"path", "savePath", "base64", "caption", "title", "description",
		"step", "captionPosition", "highlightSelector",
		"arrows", "callouts", "badges", "boxes", "circles", "icons", "redact", "spotlight",
		"showCursor", "cursorTarget",
		"waitMs", "sleepMs", "waitForSelector", "waitForText",
	}
	for _, prop := range expectedProps {
		if _, exists := props[prop]; !exists {
			t.Errorf("browser_screenshot schema missing expected property: %s", prop)
		}
	}

	var videoStart *ToolInfo
	for i := range mcpTools {
		if mcpTools[i].Name == "browser_screencast_start" {
			videoStart = &mcpTools[i]
			break
		}
	}
	if videoStart == nil {
		t.Fatalf("browser_screencast_start tool not found in mcpTools list")
	}
	videoProps, ok := videoStart.InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_screencast_start schema has no properties map")
	}
	if _, exists := videoProps["showCursor"]; !exists {
		t.Errorf("browser_screencast_start schema missing expected property: showCursor")
	}

	clipProp, ok := props["clip"].(map[string]interface{})
	if !ok || clipProp["type"] != "object" {
		t.Fatalf("browser_screenshot clip property must be an object")
	}
	clipProps, ok := clipProp["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_screenshot clip property missing properties map")
	}
	for _, coord := range []string{"x", "y", "width", "height"} {
		if _, exists := clipProps[coord]; !exists {
			t.Errorf("clip schema missing expected coordinate property: %s", coord)
		}
	}
}

func TestBrowserUploadAndAuthSchemas(t *testing.T) {
	toolMap := make(map[string]ToolInfo, len(mcpTools))
	for _, tool := range mcpTools {
		toolMap[tool.Name] = tool
	}

	uploadProps, ok := toolMap["browser_upload_file"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_upload_file missing properties")
	}
	if _, hasVia := uploadProps["via"]; !hasVia {
		t.Errorf("browser_upload_file schema missing 'via' property")
	}

	for _, toolName := range []string{"browser_open_tab", "browser_navigate"} {
		props, ok := toolMap[toolName].InputSchema["properties"].(map[string]interface{})
		if !ok {
			t.Fatalf("%s missing properties", toolName)
		}
		for _, authKey := range []string{"username", "password"} {
			if _, exists := props[authKey]; !exists {
				t.Errorf("%s schema missing %q property", toolName, authKey)
			}
		}
	}
}

func TestPerformanceAndHeapSnapshotSchemas(t *testing.T) {
	toolMap := make(map[string]ToolInfo, len(mcpTools))
	for _, tool := range mcpTools {
		toolMap[tool.Name] = tool
	}

	metricsProps, ok := toolMap["browser_performance_metrics"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_performance_metrics missing properties")
	}
	for _, key := range []string{"includeWebVitals", "includeResources", "includeDomHealth", "collectGarbage", "forceGC", "bringToFront", "timeoutMs", "tabId"} {
		if _, exists := metricsProps[key]; !exists {
			t.Errorf("browser_performance_metrics schema missing %q property", key)
		}
	}

	heapProps, ok := toolMap["browser_take_heapsnapshot"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_take_heapsnapshot missing properties")
	}
	for _, key := range []string{"action", "forceGC", "recordBaseline", "compareWithBaseline", "maxConstructors", "filePath", "tabId"} {
		if _, exists := heapProps[key]; !exists {
			t.Errorf("browser_take_heapsnapshot schema missing %q property", key)
		}
	}
	capabilityProps, ok := toolMap["browser_heap_capability"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_heap_capability missing properties")
	}
	if _, exists := capabilityProps["tabId"]; !exists {
		t.Errorf("browser_heap_capability schema missing %q property", "tabId")
	}
}

func TestMCPSessionStateTracking(t *testing.T) {
	mcpSessionMu.Lock()
	origTab := mcpSessionLastTabID
	origInst := mcpSessionInstanceID
	mcpSessionLastTabID = 0
	mcpSessionInstanceID = ""
	mcpSessionMu.Unlock()
	defer func() {
		mcpSessionMu.Lock()
		mcpSessionLastTabID = origTab
		mcpSessionInstanceID = origInst
		mcpSessionMu.Unlock()
	}()

	recordSessionOpenedTab(map[string]interface{}{"id": float64(305)})
	prepared := prepareSessionArgs(map[string]interface{}{"selector": "#btn"})
	if prepared["agentId"] == "" {
		t.Fatalf("expected agentId to be injected into MCP session args")
	}
	if prepared["agentLastTabId"] != 305 {
		t.Fatalf("expected agentLastTabId=305, got %v", prepared["agentLastTabId"])
	}

	recordSessionBatchOutcome(map[string]interface{}{
		"results": []interface{}{
			map[string]interface{}{"step": 1, "tabId": float64(410)},
		},
	})
	preparedAfterBatch := prepareSessionArgs(map[string]interface{}{})
	if preparedAfterBatch["agentLastTabId"] != 410 {
		t.Fatalf("expected batch open to update agentLastTabId=410, got %v", preparedAfterBatch["agentLastTabId"])
	}

	recordSessionClosedTab(map[string]interface{}{"closedTabId": float64(410)}, nil)
	preparedAfterClose := prepareSessionArgs(map[string]interface{}{})
	if _, hasHint := preparedAfterClose["agentLastTabId"]; hasHint {
		t.Fatalf("expected agentLastTabId to be cleared after closing tab 410, got %v", preparedAfterClose["agentLastTabId"])
	}
}

func TestRichNavigationEvaluateWebAuthnAndDevtoolsSchemas(t *testing.T) {
	toolMap := make(map[string]ToolInfo, len(mcpTools))
	for _, tool := range mcpTools {
		toolMap[tool.Name] = tool
	}

	navProps, ok := toolMap["browser_navigate"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_navigate missing properties")
	}
	for _, key := range []string{"url", "action", "ignoreCache", "initScript", "handleBeforeUnload", "includeSnapshot"} {
		if _, exists := navProps[key]; !exists {
			t.Errorf("browser_navigate schema missing %q property", key)
		}
	}

	evalProps, ok := toolMap["browser_evaluate"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_evaluate missing properties")
	}
	for _, key := range []string{"script", "sourcePath", "args", "filePath", "tabId"} {
		if _, exists := evalProps[key]; !exists {
			t.Errorf("browser_evaluate schema missing %q property", key)
		}
	}

	devtoolsProps, ok := toolMap["browser_get_devtools_data"].InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_get_devtools_data missing properties")
	}
	for _, key := range []string{"type", "msgid", "includePreserved", "navigationId", "clear", "tabId"} {
		if _, exists := devtoolsProps[key]; !exists {
			t.Errorf("browser_get_devtools_data schema missing %q property", key)
		}
	}

	webauthnTool, exists := toolMap["browser_webauthn"]
	if !exists {
		t.Fatalf("browser_webauthn tool missing from mcpTools")
	}
	webauthnProps, ok := webauthnTool.InputSchema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("browser_webauthn missing properties")
	}
	for _, key := range []string{"action", "protocol", "transport", "authenticatorId", "isUserVerified", "tabId"} {
		if _, exists := webauthnProps[key]; !exists {
			t.Errorf("browser_webauthn schema missing %q property", key)
		}
	}

	// Verify browser_navigate validation: action="url" without url fails before bridge call
	out, isErr := executeToolCall("browser_navigate", map[string]interface{}{"action": "url"})
	if !isErr || !strings.Contains(out, `missing required parameter "url"`) {
		t.Fatalf("expected missing url error for browser_navigate with action=url, got: isErr=%v, out=%s", isErr, out)
	}
}

func TestMCPSessionAgentNameAutoDetectionAndOverride(t *testing.T) {
	mcpSessionMu.Lock()
	origName := mcpSessionAgentName
	mcpSessionAgentName = ""
	mcpSessionMu.Unlock()
	t.Cleanup(func() {
		mcpSessionMu.Lock()
		mcpSessionAgentName = origName
		mcpSessionMu.Unlock()
	})

	// 1. Unnamed session leaves agentName unset (falls back to default tab group)
	pEmpty := prepareSessionArgs(map[string]interface{}{})
	if _, hasName := pEmpty["agentName"]; hasName {
		t.Fatalf("expected unnamed session to omit agentName, got: %#v", pEmpty["agentName"])
	}

	// 2. initialize captures clientInfo.name
	SetSessionAgentName("Cursor IDE")
	pAuto := prepareSessionArgs(map[string]interface{}{})
	if pAuto["agentName"] != "Cursor IDE" {
		t.Fatalf("expected auto-detected agentName='Cursor IDE', got: %#v", pAuto["agentName"])
	}

	// 3. Explicit per-call agentName overrides detected name
	pOverride := prepareSessionArgs(map[string]interface{}{"agentName": "Reviewer Bot"})
	if pOverride["agentName"] != "Reviewer Bot" {
		t.Fatalf("expected explicit agentName='Reviewer Bot', got: %#v", pOverride["agentName"])
	}
}

func TestMCPSessionScopedIdentityAndAffinity(t *testing.T) {
	mcpSessionMu.Lock()
	origName := mcpSessionAgentName
	origBase := mcpSessionAgentID
	origLast := mcpSessionLastTabID
	origByAgent := mcpSessionLastTabByAgent
	origTabID := mcpSessionTabIdentity
	origCtxID := mcpSessionContextIdentity
	mcpSessionAgentName = "Cursor IDE"
	mcpSessionAgentID = "mcp_test_base"
	mcpSessionLastTabID = 0
	mcpSessionLastTabByAgent = make(map[string]int)
	mcpSessionTabIdentity = make(map[int]tabIdentity)
	mcpSessionContextIdentity = make(map[string]tabIdentity)
	mcpSessionMu.Unlock()
	t.Cleanup(func() {
		mcpSessionMu.Lock()
		mcpSessionAgentName = origName
		mcpSessionAgentID = origBase
		mcpSessionLastTabID = origLast
		mcpSessionLastTabByAgent = origByAgent
		mcpSessionTabIdentity = origTabID
		mcpSessionContextIdentity = origCtxID
		mcpSessionMu.Unlock()
	})

	t.Run("normalize and deriveScopedAgentID", func(t *testing.T) {
		cases := []struct {
			name string
			raw  string
			def  string
			want string
		}{
			{name: "empty uses base", raw: "", def: "Cursor IDE", want: "mcp_test_base"},
			{name: "default uses base", raw: "default", def: "Cursor IDE", want: "mcp_test_base"},
			{name: "agent pilot uses base", raw: "🤖 Agent Pilot", def: "Cursor IDE", want: "mcp_test_base"},
			{name: "same as session default uses base", raw: "  cursor   ide ", def: "Cursor IDE", want: "mcp_test_base"},
			{name: "distinct subagent scopes id", raw: "🤖 QA-Ops", def: "Cursor IDE", want: "mcp_test_base:qa-ops"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				if got := deriveScopedAgentID("mcp_test_base", tc.raw, tc.def); got != tc.want {
					t.Fatalf("deriveScopedAgentID(%q, %q) = %q, want %q", tc.raw, tc.def, got, tc.want)
				}
			})
		}
	})

	t.Run("distinct agentNames isolate agentId and agentLastTabId", func(t *testing.T) {
		opsArgs := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Ops", "agentColor": "blue"})
		salesArgs := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Sales", "agentColor": "purple"})

		if opsArgs["agentId"] != "mcp_test_base:qa-ops" {
			t.Fatalf("expected ops agentId='mcp_test_base:qa-ops', got %#v", opsArgs["agentId"])
		}
		if salesArgs["agentId"] != "mcp_test_base:qa-sales" {
			t.Fatalf("expected sales agentId='mcp_test_base:qa-sales', got %#v", salesArgs["agentId"])
		}

		recordSessionOpenedTabWithArgs(map[string]interface{}{"id": float64(101)}, opsArgs)
		recordSessionOpenedTabWithArgs(map[string]interface{}{"id": float64(202)}, salesArgs)

		opsNext := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Ops"})
		salesNext := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Sales"})
		baseNext := prepareSessionArgs(map[string]interface{}{})

		if opsNext["agentLastTabId"] != 101 {
			t.Fatalf("expected ops agentLastTabId=101, got %#v", opsNext["agentLastTabId"])
		}
		if salesNext["agentLastTabId"] != 202 {
			t.Fatalf("expected sales agentLastTabId=202, got %#v", salesNext["agentLastTabId"])
		}
		if _, hasHint := baseNext["agentLastTabId"]; hasHint {
			t.Fatalf("expected base session to remain unpolluted, got agentLastTabId=%#v", baseNext["agentLastTabId"])
		}

		// Passing only tabId inherits full affinity (agentId, agentName, agentColor)
		byTab := prepareSessionArgs(map[string]interface{}{"tabId": float64(101)})
		if byTab["agentId"] != "mcp_test_base:qa-ops" || byTab["agentName"] != "QA-Ops" || byTab["agentColor"] != "blue" {
			t.Fatalf("expected tabId 101 to inherit QA-Ops affinity, got %#v", byTab)
		}

		// Closing tab clears identity and lastTabId
		recordSessionClosedTabWithArgs(map[string]interface{}{"closedTabId": float64(101)}, float64(101), byTab)
		afterClose := prepareSessionArgs(map[string]interface{}{"tabId": float64(101)})
		if afterClose["agentId"] != "mcp_test_base" || afterClose["agentName"] != "Cursor IDE" {
			t.Fatalf("expected closed tab identity to be removed, got %#v", afterClose)
		}
		opsAfterClose := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Ops"})
		if _, hasHint := opsAfterClose["agentLastTabId"]; hasHint {
			t.Fatalf("expected ops agentLastTabId cleared after close, got %#v", opsAfterClose["agentLastTabId"])
		}
	})

	t.Run("contextId affinity and cleanup", func(t *testing.T) {
		secArgs := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Security", "agentColor": "red"})
		recordSessionCreatedContext(map[string]interface{}{"contextId": "ctx-sec-1"}, secArgs)

		byCtx := prepareSessionArgs(map[string]interface{}{"contextId": "ctx-sec-1"})
		if byCtx["agentId"] != "mcp_test_base:qa-security" || byCtx["agentName"] != "QA-Security" || byCtx["agentColor"] != "red" {
			t.Fatalf("expected contextId affinity for QA-Security, got %#v", byCtx)
		}

		recordSessionOpenedTabWithArgs(map[string]interface{}{"id": float64(-555), "contextId": "ctx-sec-1"}, byCtx)
		byNegTab := prepareSessionArgs(map[string]interface{}{"tabId": float64(-555)})
		if byNegTab["agentId"] != "mcp_test_base:qa-security" || byNegTab["agentName"] != "QA-Security" {
			t.Fatalf("expected negative tabId affinity for QA-Security, got %#v", byNegTab)
		}

		// Unknown tabId paired with known contextId falls back to contextId affinity
		byCtxFallback := prepareSessionArgs(map[string]interface{}{"contextId": "ctx-sec-1", "tabId": float64(-999)})
		if byCtxFallback["agentId"] != "mcp_test_base:qa-security" || byCtxFallback["agentName"] != "QA-Security" || byCtxFallback["agentColor"] != "red" {
			t.Fatalf("expected contextId fallback affinity when tabId is unknown, got %#v", byCtxFallback)
		}

		// Closing context prunes child tab identities and per-agent lastTabId
		recordSessionClosedContext(map[string]interface{}{"contextId": "ctx-sec-1"}, byCtx)
		afterCtxClose := prepareSessionArgs(map[string]interface{}{"contextId": "ctx-sec-1"})
		if afterCtxClose["agentId"] != "mcp_test_base" {
			t.Fatalf("expected closed context identity to be removed, got %#v", afterCtxClose)
		}
		afterChildTab := prepareSessionArgs(map[string]interface{}{"tabId": float64(-555)})
		if afterChildTab["agentId"] != "mcp_test_base" {
			t.Fatalf("expected child tab -555 identity to be pruned on context close, got %#v", afterChildTab)
		}
		secAfterClose := prepareSessionArgs(map[string]interface{}{"agentName": "QA-Security"})
		if _, hasHint := secAfterClose["agentLastTabId"]; hasHint {
			t.Fatalf("expected QA-Security agentLastTabId pruned on context close, got %#v", secAfterClose["agentLastTabId"])
		}
	})
}

func TestProcessScreenshotResultOverwriteOption(t *testing.T) {
	tmpDir := t.TempDir()
	target := filepath.Join(tmpDir, "shot.png")
	if err := os.WriteFile(target, []byte("original"), 0600); err != nil {
		t.Fatalf("seed file failed: %v", err)
	}
	payload := map[string]interface{}{
		"dataUrl": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	}

	if res, isErr := processScreenshotResult(payload, nil, map[string]interface{}{"path": target, "overwrite": false}); !isErr || !strings.Contains(strings.ToLower(res), "exist") {
		t.Fatalf("expected overwrite=false to fail on existing file, got isErr=%v res=%s", isErr, res)
	}
	if res, isErr := processScreenshotResult(payload, nil, map[string]interface{}{"path": target}); isErr {
		t.Fatalf("expected default overwrite=true to replace existing file, got %s", res)
	}
}
