// mcp_dispatch.go maps MCP tool calls onto bridge commands and formats the
// result envelope returned to the client (plain text + isError flag).

package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
	"github.com/ducconit/agent-pilot/cli/feedback"
)

type tabIdentity struct {
	agentID    string
	agentName  string
	agentColor string
	contextID  string
}

var (
	mcpSessionMu              sync.Mutex
	mcpSessionAgentID         = fmt.Sprintf("mcp_%d_%d", os.Getpid(), time.Now().UnixNano())
	mcpSessionAgentName       string
	mcpSessionLastTabID       int
	mcpSessionLastTabByAgent  = make(map[string]int)
	mcpSessionTabIdentity     = make(map[int]tabIdentity)
	mcpSessionContextIdentity = make(map[string]tabIdentity)
	mcpSessionInstanceID      string
)

// normalizeAgentScopeKey normalizes a display name into a stable scope key used
// to derive isolated per-subagent IDs. Empty / "default" / "agent pilot" return "".
func normalizeAgentScopeKey(name string) string {
	cleaned := strings.TrimSpace(name)
	if cleaned == "" {
		return ""
	}
	cleaned = strings.TrimSpace(strings.TrimPrefix(cleaned, "🤖"))
	cleaned = strings.Join(strings.Fields(cleaned), " ")
	lower := strings.ToLower(cleaned)
	if lower == "" || lower == "default" || lower == "agent pilot" {
		return ""
	}
	return lower
}

// deriveScopedAgentID appends a normalized subagent scope key to baseID when
// explicitName differs from the session default name, keeping single-agent
// sessions 100% backward-compatible.
func deriveScopedAgentID(baseID, explicitName, sessionDefaultName string) string {
	if baseID == "" {
		return ""
	}
	key := normalizeAgentScopeKey(explicitName)
	if key == "" || key == normalizeAgentScopeKey(sessionDefaultName) {
		return baseID
	}
	return baseID + ":" + key
}

// SetSessionAgentName records the logical display name reported by the MCP
// client (e.g. from initialize clientInfo.name) for Chrome Tab Group naming.
func SetSessionAgentName(name string) {
	cleaned := strings.TrimSpace(name)
	if cleaned == "" || strings.EqualFold(cleaned, "unknown") {
		return
	}
	mcpSessionMu.Lock()
	mcpSessionAgentName = cleaned
	mcpSessionMu.Unlock()
}

func mcpBaseAgentID() string {
	if configured := config.DefaultAgentID(); configured != "" {
		return configured
	}
	mcpSessionMu.Lock()
	defer mcpSessionMu.Unlock()
	return mcpSessionAgentID
}

const maxSessionCacheEntries = 1024

func pruneSessionMapLocked[K comparable, V any](m map[K]V) {
	if len(m) > maxSessionCacheEntries {
		clear(m)
	}
}

func mcpSessionName() string {
	if configured := config.DefaultAgentName(); configured != "" {
		return configured
	}
	mcpSessionMu.Lock()
	defer mcpSessionMu.Unlock()
	return mcpSessionAgentName
}

func mcpSessionInstance() string {
	mcpSessionMu.Lock()
	defer mcpSessionMu.Unlock()
	return mcpSessionInstanceID
}

func firstNonEmptyString(m map[string]interface{}, keys ...string) string {
	for _, k := range keys {
		if raw, ok := m[k].(string); ok {
			if trimmed := strings.TrimSpace(raw); trimmed != "" {
				return trimmed
			}
		}
	}
	return ""
}

func prepareSessionArgs(raw map[string]interface{}) map[string]interface{} {
	cloned := make(map[string]interface{}, len(raw)+4)
	for k, v := range raw {
		cloned[k] = v
	}

	sessionDefaultName := mcpSessionName()
	baseID := mcpBaseAgentID()
	explicitAgentID := firstNonEmptyString(cloned, "agentId")
	hasAgent := explicitAgentID != ""
	explicitName := firstNonEmptyString(cloned, "agentName", "groupName")
	hasName := explicitName != ""
	explicitColor := firstNonEmptyString(cloned, "agentColor", "groupColor")
	hasColor := explicitColor != ""
	_, hasHint := cloned["agentLastTabId"]

	explicitTabID := extractAnyInt(cloned["tabId"])
	explicitContextID := firstNonEmptyString(cloned, "contextId")

	mcpSessionMu.Lock()
	baseAgentID := baseID
	instanceID := mcpSessionInstanceID
	pruneSessionMapLocked(mcpSessionLastTabByAgent)
	pruneSessionMapLocked(mcpSessionTabIdentity)
	pruneSessionMapLocked(mcpSessionContextIdentity)

	// Preserve tab/context affinity when callers pass only tabId or contextId
	// after creating it under a distinct subagent identity. Fall back to
	// contextId when both are provided but the tabId isn't tracked yet.
	foundAffinity := false
	if explicitTabID != 0 {
		if id, ok := mcpSessionTabIdentity[explicitTabID]; ok {
			foundAffinity = true
			if !hasAgent && id.agentID != "" {
				cloned["agentId"] = id.agentID
				hasAgent = true
			}
			if !hasName && id.agentName != "" {
				cloned["agentName"] = id.agentName
				hasName = true
			}
			if !hasColor && id.agentColor != "" {
				cloned["agentColor"] = id.agentColor
				hasColor = true
			}
		}
	}
	if !foundAffinity && explicitContextID != "" {
		if id, ok := mcpSessionContextIdentity[explicitContextID]; ok {
			if !hasAgent && id.agentID != "" {
				cloned["agentId"] = id.agentID
				hasAgent = true
			}
			if !hasName && id.agentName != "" {
				cloned["agentName"] = id.agentName
				hasName = true
			}
			if !hasColor && id.agentColor != "" {
				cloned["agentColor"] = id.agentColor
				hasColor = true
			}
		}
	}

	if !hasAgent && baseAgentID != "" {
		if hasName {
			cloned["agentId"] = deriveScopedAgentID(baseAgentID, explicitName, sessionDefaultName)
		} else {
			cloned["agentId"] = baseAgentID
		}
	}
	if !hasName && sessionDefaultName != "" {
		cloned["agentName"] = sessionDefaultName
	}

	effectiveAgentID, _ := cloned["agentId"].(string)
	lastTabID := mcpSessionLastTabByAgent[effectiveAgentID]
	if lastTabID == 0 && effectiveAgentID == baseAgentID {
		lastTabID = mcpSessionLastTabID
	}
	mcpSessionMu.Unlock()

	if !hasHint && lastTabID != 0 {
		cloned["agentLastTabId"] = lastTabID
	}
	if _, hasInst := cloned["instanceId"]; !hasInst && instanceID != "" {
		cloned["instanceId"] = instanceID
	}
	return cloned
}

func extractAnyInt(val interface{}) int {
	switch v := val.(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	case string:
		if parsed, err := strconv.Atoi(strings.TrimSpace(v)); err == nil {
			return parsed
		}
	}
	return 0
}

func extractPositiveInt(val interface{}) int {
	if v := extractAnyInt(val); v > 0 {
		return v
	}
	return 0
}

func identityFromArgs(args map[string]interface{}) tabIdentity {
	if args == nil {
		return tabIdentity{}
	}
	return tabIdentity{
		agentID:    firstNonEmptyString(args, "agentId"),
		agentName:  firstNonEmptyString(args, "agentName", "groupName"),
		agentColor: firstNonEmptyString(args, "agentColor", "groupColor"),
	}
}

func recordSessionOpenedTab(res interface{}) {
	recordSessionOpenedTabWithArgs(res, nil)
}

func recordSessionOpenedTabWithArgs(res interface{}, args map[string]interface{}) {
	resMap, ok := res.(map[string]interface{})
	if !ok {
		return
	}
	tabID := extractAnyInt(resMap["id"])
	if tabID == 0 {
		tabID = extractAnyInt(resMap["tabId"])
	}
	if tabID == 0 {
		return
	}
	id := identityFromArgs(args)
	ctxID := firstNonEmptyString(resMap, "contextId")
	if ctxID == "" && args != nil {
		ctxID = firstNonEmptyString(args, "contextId")
	}
	mcpSessionMu.Lock()
	if id.agentID != "" {
		mcpSessionLastTabByAgent[id.agentID] = tabID
	}
	if id.agentID == "" || id.agentID == mcpSessionAgentID {
		mcpSessionLastTabID = tabID
	}
	if id.agentID != "" || id.agentName != "" || id.agentColor != "" {
		id.contextID = ctxID
		mcpSessionTabIdentity[tabID] = id
		if ctxID != "" {
			if _, exists := mcpSessionContextIdentity[ctxID]; !exists {
				mcpSessionContextIdentity[ctxID] = tabIdentity{
					agentID:    id.agentID,
					agentName:  id.agentName,
					agentColor: id.agentColor,
				}
			}
		}
	}
	mcpSessionMu.Unlock()
}

func recordSessionClosedTab(res interface{}, requestedTab interface{}) {
	recordSessionClosedTabWithArgs(res, requestedTab, nil)
}

func recordSessionClosedTabWithArgs(res interface{}, requestedTab interface{}, args map[string]interface{}) {
	closedID := extractAnyInt(requestedTab)
	if resMap, ok := res.(map[string]interface{}); ok {
		if cid := extractAnyInt(resMap["closedTabId"]); cid != 0 {
			closedID = cid
		} else if tid := extractAnyInt(resMap["tabId"]); tid != 0 {
			closedID = tid
		}
	}
	mcpSessionMu.Lock()
	if closedID != 0 {
		delete(mcpSessionTabIdentity, closedID)
		for aid, tid := range mcpSessionLastTabByAgent {
			if tid == closedID {
				delete(mcpSessionLastTabByAgent, aid)
			}
		}
		if mcpSessionLastTabID == closedID {
			mcpSessionLastTabID = 0
		}
	} else {
		agentID := firstNonEmptyString(args, "agentId")
		if agentID != "" {
			delete(mcpSessionLastTabByAgent, agentID)
		}
		if agentID == "" || agentID == mcpSessionAgentID {
			mcpSessionLastTabID = 0
		}
	}
	mcpSessionMu.Unlock()
}

func recordSessionCreatedContext(res interface{}, args map[string]interface{}) {
	resMap, ok := res.(map[string]interface{})
	if !ok {
		return
	}
	ctxID := firstNonEmptyString(resMap, "contextId")
	if ctxID == "" {
		return
	}
	id := identityFromArgs(args)
	if id.agentID == "" && id.agentName == "" && id.agentColor == "" {
		return
	}
	mcpSessionMu.Lock()
	mcpSessionContextIdentity[ctxID] = id
	mcpSessionMu.Unlock()
}

func recordSessionClosedContext(res interface{}, args map[string]interface{}) {
	ctxID := firstNonEmptyString(args, "contextId")
	if ctxID == "" {
		if resMap, ok := res.(map[string]interface{}); ok {
			ctxID = firstNonEmptyString(resMap, "contextId")
		}
	}
	if ctxID == "" {
		return
	}
	mcpSessionMu.Lock()
	delete(mcpSessionContextIdentity, ctxID)
	for tid, id := range mcpSessionTabIdentity {
		if id.contextID != ctxID {
			continue
		}
		delete(mcpSessionTabIdentity, tid)
		for aid, lastTid := range mcpSessionLastTabByAgent {
			if lastTid == tid {
				delete(mcpSessionLastTabByAgent, aid)
			}
		}
		if mcpSessionLastTabID == tid {
			mcpSessionLastTabID = 0
		}
	}
	mcpSessionMu.Unlock()
}

func recordSessionBatchOutcome(res interface{}) {
	recordSessionBatchOutcomeWithArgs(res, nil)
}

func recordSessionBatchOutcomeWithArgs(res interface{}, args map[string]interface{}) {
	resMap, ok := res.(map[string]interface{})
	if !ok {
		return
	}
	steps, ok := resMap["results"].([]interface{})
	if !ok {
		return
	}
	id := identityFromArgs(args)
	mcpSessionMu.Lock()
	defer mcpSessionMu.Unlock()
	for _, rawStep := range steps {
		stepMap, ok := rawStep.(map[string]interface{})
		if !ok {
			continue
		}
		if tid := extractAnyInt(stepMap["tabId"]); tid != 0 {
			if id.agentID != "" {
				mcpSessionLastTabByAgent[id.agentID] = tid
			}
			if id.agentID == "" || id.agentID == mcpSessionAgentID {
				mcpSessionLastTabID = tid
			}
			if id.agentID != "" || id.agentName != "" || id.agentColor != "" {
				mcpSessionTabIdentity[tid] = id
			}
		}
		if closedID := extractAnyInt(stepMap["closedTabId"]); closedID != 0 {
			delete(mcpSessionTabIdentity, closedID)
			for aid, tid := range mcpSessionLastTabByAgent {
				if tid == closedID {
					delete(mcpSessionLastTabByAgent, aid)
				}
			}
			if mcpSessionLastTabID == closedID {
				mcpSessionLastTabID = 0
			}
		}
	}
}

// mcpToolBridgeMap maps 1-to-1 pass-through MCP tool names onto their
// corresponding bridge command names (Table-Driven Command Registry).
var mcpToolBridgeMap = map[string]string{
	"browser_get_css_styles":              "css.getStyles",
	"browser_lighthouse_audit":            "lighthouse.audit",
	"browser_lighthouse_analyze_audit":    "lighthouse.analyze",
	"browser_performance_analyze_insight": "performance.analyzeInsight",
	"browser_screencast_start":            "screencast.record",
	"browser_screencast_stop":             "screencast.record",
	"browser_create_context":              "contexts.create",
	"browser_list_contexts":               "contexts.list",
	"browser_close_context":               "contexts.close",
	"browser_service_workers":             "workers.debug",
	"browser_accessibility_snapshot":      "accessibility.snapshot",
	"browser_devtools_status":             "devtools.runtime",
	"browser_heap_capability":             "memory.heapCapability",
	"browser_analyze_heapsnapshot":        "memory.analyzeSnapshot",
	"browser_list_3p_developer_tools":     "developerTools.list",
	"browser_execute_3p_developer_tool":   "developerTools.execute",
	"browser_list_webmcp_tools":           "webmcp.list",
	"browser_execute_webmcp_tool":         "webmcp.execute",
	"browser_get_os_app_state":            "pwa.getOsAppState",
	"browser_install_pwa":                 "pwa.install",
	"browser_launch_pwa":                  "pwa.launch",
	"browser_uninstall_pwa":               "pwa.uninstall",
	"browser_webauthn":                    "webauthn.manage",
	"browser_list_tabs":                   "tabs.listAll",
	"browser_click":                       "page.click",
	"browser_type":                        "page.type",
	"browser_scroll":                      "page.scroll",
	"browser_fill_form":                   "page.fillForm",
	"browser_get_element":                 "page.getElement",
	"browser_get_devtools_data":           "devtools.getData",
	"browser_pick_color":                  "page.pickColor",
	"browser_list_instances":              "instances.list",
	"browser_set_busy":                    "page.setBusy",
	"browser_start_session":               "session.start",
	"browser_evaluate":                    "page.evaluate",
	"browser_handle_dialog":               "page.handleDialog",
	"browser_hover":                       "page.hover",
	"browser_drag":                        "page.drag",
	"browser_press_key":                   "page.pressKey",
	"browser_wait_for":                    "page.waitFor",
	"browser_emulate":                     "emulation.set",
	"browser_resize_page":                 "emulation.resize",
	"browser_list_network_requests":       "network.listRequests",
	"browser_get_network_request":         "network.getResponseBody",
	"browser_performance_trace":           "performance.trace",
	"browser_performance_metrics":         "performance.metrics",
	"browser_manage_extensions":           "extensions.manage",
	"browser_recorder_start":              "flow.record",
	"browser_recorder_stop":               "flow.record",
	"browser_recorder_state":              "flow.state",
	"browser_recorder_replay":             "flow.replay",
	"browser_recorder_export":             "flow.export",
	"browser_recorder_import":             "flow.import",
	"browser_recorder_edit":               "flow.edit",
	"browser_recorder_clear":              "flow.clear",
}

func executeToolCall(name string, rawArgs map[string]interface{}) (string, bool) {
	return executeToolCallContext(context.Background(), name, rawArgs)
}

func executeToolCallContext(ctx context.Context, name string, rawArgs map[string]interface{}) (string, bool) {
	val, isRawText, isErr := executeToolCallValueContext(ctx, name, rawArgs)
	if isErr {
		if str, ok := val.(string); ok {
			return str, true
		}
		return formatRecorderToolResultValue(val, true)
	}
	if isRawText {
		if str, ok := val.(string); ok {
			return str, false
		}
	}
	return formatToolResult(val, nil)
}

func formatRecorderToolResultValue(val interface{}, isErr bool) (string, bool) {
	encoded, marshalErr := json.MarshalIndent(val, "", "  ")
	if marshalErr != nil {
		return fmt.Sprintf("Error: could not encode recorder result: %v", marshalErr), true
	}
	return string(encoded), isErr
}

// executeToolCallValueContext runs an MCP tool and returns native Go values
// so Code Mode avoids redundant json.MarshalIndent -> json.Unmarshal churn on
// every pilot.* call.
func executeToolCallValueContext(ctx context.Context, name string, rawArgs map[string]interface{}) (interface{}, bool, bool) {
	if ctx == nil {
		ctx = context.Background()
	}
	dispatch := func(method string, params map[string]interface{}, port int) (interface{}, error) {
		return bridge.DispatchCommandContext(ctx, method, params, port)
	}
	args := prepareSessionArgs(rawArgs)
	port := BridgePort()
	if name == "browser_recorder_measure" {
		if !bridge.ValidRecorderMeasureTabID(args["tabId"]) {
			return `Error: browser_recorder_measure requires a positive integer tabId`, true, true
		}
		measureResult, measureErr := bridge.RunRecorderMeasure(args["tabId"], args, port, dispatch)
		success, hasSuccess := measureResult["success"].(bool)
		isErr := measureErr != nil || !hasSuccess || !success
		return measureResult, false, isErr
	}
	if name == "browser_screencast_start" {
		args["action"] = "start"
	}
	if name == "browser_screencast_stop" {
		args["action"] = "stop"
	}
	if name == "browser_recorder_start" {
		args["enabled"] = true
	}
	if name == "browser_recorder_stop" {
		args["enabled"] = false
	}

	if bridgeMethod, ok := mcpToolBridgeMap[name]; ok {
		if name == "browser_evaluate" {
			if err := bridge.EnrichEvaluateArgs(args); err != nil {
				return fmt.Sprintf("Error: %v", err), true, true
			}
			expr, _ := args["expression"].(string)
			script, _ := args["script"].(string)
			code, _ := args["code"].(string)
			if strings.TrimSpace(expr) == "" && strings.TrimSpace(script) == "" && strings.TrimSpace(code) == "" {
				return `Error: missing required parameter "expression" or "script" for tool "browser_evaluate"`, true, true
			}
		}
		res, err := dispatch(bridgeMethod, args, port)
		if name == "browser_evaluate" && err == nil {
			res, err = bridge.ProcessEvaluateResult(res, args)
		}
		if err == nil {
			switch name {
			case "browser_create_context":
				recordSessionCreatedContext(res, args)
			case "browser_close_context":
				recordSessionClosedContext(res, args)
			}
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		if strings.HasPrefix(name, "browser_recorder_") && bridge.RecorderResultFailure(res) != nil {
			return res, false, true
		}
		return res, false, false
	}

	switch name {
	case "browser_run_actions":
		if err := bridge.EnrichBatchUploadArgs(args); err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		res, err := dispatch("batch.run", args, port)
		if err == nil {
			recordSessionBatchOutcomeWithArgs(res, args)
			res, err = bridge.ProcessBatchScreenshots(res)
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_open_tab":
		res, err := dispatch("tabs.create", args, port)
		if err == nil {
			recordSessionOpenedTabWithArgs(res, args)
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_close_tab":
		res, err := dispatch("tabs.remove", args, port)
		if err == nil {
			recordSessionClosedTabWithArgs(res, args["tabId"], args)
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_navigate":
		navAction, _ := args["action"].(string)
		navAction = strings.ToLower(strings.TrimSpace(navAction))
		urlStr, _ := args["url"].(string)
		if (navAction == "" || navAction == "url") && strings.TrimSpace(urlStr) == "" {
			return `Error: missing required parameter "url" for tool "browser_navigate" when action is "url"`, true, true
		}
		res, err := dispatch("tabs.update", args, port)
		if err == nil {
			recordSessionOpenedTabWithArgs(res, args)
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_select_instance":
		res, err := dispatch("instances.select", args, port)
		if err == nil {
			if instID, ok := args["instanceId"].(string); ok && instID != "" {
				mcpSessionMu.Lock()
				mcpSessionInstanceID = instID
				mcpSessionMu.Unlock()
			}
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_end_session":
		res, err := dispatch("session.end", args, port)
		if err == nil {
			if closeTab, _ := args["closeTab"].(bool); closeTab {
				recordSessionClosedTabWithArgs(res, args["tabId"], args)
			}
		}
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_upload_file":
		if err := bridge.EnrichUploadArgs(args); err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		res, err := dispatch("page.uploadFile", args, port)
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_snapshot":
		res, err := dispatch("page.snapshot", args, port)
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		if str, ok := res.(string); ok {
			return str, true, false
		}
		return res, false, false

	case "browser_screenshot":
		res, err := dispatch("page.screenshot", args, port)
		return processScreenshotResultValue(res, err, args)

	case "browser_get_pending_feedback":
		limit := config.DefaultFeedbackListLimit
		if l := extractPositiveInt(args["limit"]); l > 0 {
			limit = l
		}
		sid, _ := args["sessionId"].(string)
		clear, _ := args["clear"].(bool)
		res, err := feedback.GetPendingFeedback(limit, sid, clear)
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_wait_for_feedback":
		timeout := config.DefaultFeedbackTimeoutSec
		if t := extractPositiveInt(args["timeout"]); t > 0 {
			timeout = t
		}
		res, err := bridge.DispatchFeedbackWaitContext(ctx, timeout, args["tabId"], port)
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	case "browser_take_heapsnapshot":
		method := "memory.heapSnapshot"
		action, _ := args["action"].(string)
		action = strings.ToLower(strings.TrimSpace(action))
		if action == "gc" {
			method = "memory.collectGarbage"
		}
		res, err := dispatch(method, args, port)
		if err != nil {
			return fmt.Sprintf("Error: %v", err), true, true
		}
		return res, false, false

	default:
		return fmt.Sprintf("Unknown tool: %s", name), true, true
	}
}

func formatRecorderMeasureResult(result map[string]interface{}, err error) (string, bool) {
	encoded, marshalErr := json.MarshalIndent(result, "", "  ")
	if marshalErr != nil {
		return fmt.Sprintf("Error: could not encode recorder measure result: %v", marshalErr), true
	}
	success, hasSuccess := result["success"].(bool)
	return string(encoded), err != nil || !hasSuccess || !success
}

func formatRecorderToolResult(result interface{}, err error) (string, bool) {
	if err != nil {
		return formatToolResult(result, err)
	}
	if bridge.RecorderResultFailure(result) == nil {
		return formatToolResult(result, nil)
	}
	encoded, marshalErr := json.MarshalIndent(result, "", "  ")
	if marshalErr != nil {
		return fmt.Sprintf("Error: could not encode recorder result: %v", marshalErr), true
	}
	return string(encoded), true
}

func formatToolResult(res interface{}, err error) (string, bool) {
	if err != nil {
		return fmt.Sprintf("Error: %v", err), true
	}
	bytes, mErr := json.MarshalIndent(res, "", "  ")
	if mErr != nil {
		return fmt.Sprintf("%v", res), false
	}
	return string(bytes), false
}

func processScreenshotResultValue(res interface{}, err error, args map[string]interface{}) (interface{}, bool, bool) {
	if err != nil {
		return fmt.Sprintf("Error: %v", err), true, true
	}

	resMap, ok := res.(map[string]interface{})
	if !ok {
		return res, false, false
	}

	dataURL, _ := resMap["dataUrl"].(string)
	if dataURL == "" {
		return res, false, false
	}

	includeBase64 := false
	if b, ok := args["base64"].(bool); ok {
		includeBase64 = b
	} else if s, ok := args["base64"].(string); ok && strings.EqualFold(s, "true") {
		includeBase64 = true
	}

	pathParam, _ := args["path"].(string)
	if pathParam == "" {
		pathParam, _ = args["savePath"].(string)
	}
	if pathParam == "" {
		pathParam, _ = args["outputPath"].(string)
	}

	// When base64 is requested and no file path is specified, return inline dataUrl without writing to disk
	if includeBase64 && pathParam == "" {
		return res, false, false
	}

	overwrite := true
	if b, ok := args["overwrite"].(bool); ok {
		overwrite = b
	} else if s, ok := args["overwrite"].(string); ok && strings.EqualFold(strings.TrimSpace(s), "false") {
		overwrite = false
	}

	savedPath, byteCount, saveErr := bridge.SaveScreenshotDataURLWithOptions(dataURL, pathParam, overwrite)
	if saveErr != nil {
		return fmt.Sprintf("Error: %v", saveErr), true, true
	}

	absPath, absErr := filepath.Abs(savedPath)
	if absErr != nil {
		return fmt.Sprintf("Error: failed to resolve absolute path for %s: %v", savedPath, absErr), true, true
	}

	result := make(map[string]interface{}, len(resMap)+2)
	for k, v := range resMap {
		if k != "dataUrl" {
			result[k] = v
		}
	}
	result["path"] = absPath
	result["bytes"] = byteCount
	if includeBase64 {
		result["dataUrl"] = dataURL
	}

	return result, false, false
}

func processScreenshotResult(res interface{}, err error, args map[string]interface{}) (string, bool) {
	val, isRawText, isErr := processScreenshotResultValue(res, err, args)
	if isErr || isRawText {
		if str, ok := val.(string); ok {
			return str, isErr
		}
	}
	return formatToolResult(val, nil)
}
