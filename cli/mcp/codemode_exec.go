// codemode_exec.go executes agent-supplied JavaScript inside a fresh Pure-Go
// Sobek sandbox wired directly to the in-process Agent Pilot MCP dispatcher.

package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
	"github.com/grafana/sobek"
)

const codeModeMaxCallStackSize = 128

var (
	errCodeModeTimeout = errors.New("code mode execution timed out")
	codeModeRunsMu     sync.Mutex
	activeCodeModeRuns = make(map[string]int)
	codeModeRunSeq     atomic.Uint64
)

type codeModeToolRunner func(name string, args map[string]interface{}) (string, bool)
type codeModeContextToolRunner func(ctx context.Context, name string, args map[string]interface{}) (string, bool)
type codeModeValueContextToolRunner func(ctx context.Context, name string, args map[string]interface{}) (val interface{}, isRawText bool, isErr bool)

type codeModeFailedCall struct {
	Method string `json:"method"`
	Tool   string `json:"tool"`
	Error  string `json:"error"`
}

func executePilotCode(args map[string]interface{}) (string, bool) {
	return runCodeModeScriptWithValueContext(context.Background(), args, executeToolCallValueContext)
}

func parseOptionalBoundedInt(args map[string]interface{}, key string, def, minVal, maxVal int) (int, error) {
	raw, exists := args[key]
	if !exists || raw == nil {
		return def, nil
	}
	var val int
	switch v := raw.(type) {
	case int:
		val = v
	case int64:
		val = int(v)
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) || math.Trunc(v) != v {
			return 0, fmt.Errorf("parameter %q must be an integer", key)
		}
		val = int(v)
	default:
		return 0, fmt.Errorf("parameter %q must be an integer", key)
	}
	if val < minVal {
		return 0, fmt.Errorf("parameter %q must be >= %d (got %d)", key, minVal, val)
	}
	if val > maxVal {
		val = maxVal
	}
	return val, nil
}

func runCodeModeScript(parentCtx context.Context, args map[string]interface{}, runner codeModeToolRunner) (string, bool) {
	return runCodeModeScriptWithContext(parentCtx, args, func(_ context.Context, name string, a map[string]interface{}) (string, bool) {
		return runner(name, a)
	})
}

func runCodeModeScriptWithContext(parentCtx context.Context, args map[string]interface{}, runner codeModeContextToolRunner) (string, bool) {
	return runCodeModeScriptWithValueContext(parentCtx, args, func(ctx context.Context, name string, a map[string]interface{}) (interface{}, bool, bool) {
		resText, isErr := runner(ctx, name, a)
		if isErr {
			return resText, true, true
		}
		var parsed interface{}
		if json.Unmarshal([]byte(resText), &parsed) == nil {
			return parsed, false, false
		}
		return resText, true, false
	})
}

func runCodeModeScriptWithValueContext(parentCtx context.Context, args map[string]interface{}, runner codeModeValueContextToolRunner) (string, bool) {
	start := time.Now()
	code, ok := args["code"].(string)
	if !ok || strings.TrimSpace(code) == "" {
		return `Error: missing required parameter "code" for tool "pilot_execute"`, true
	}
	if len(code) > config.MaxCodeModeScriptBytes {
		return fmt.Sprintf("Error: script exceeds maximum size (%d bytes > %d bytes)", len(code), config.MaxCodeModeScriptBytes), true
	}

	timeoutMs, err := parseOptionalBoundedInt(args, "timeoutMs", config.CodeModeDefaultTimeoutMs, config.CodeModeMinTimeoutMs, config.CodeModeMaxTimeoutMs)
	if err != nil {
		return fmt.Sprintf("Error: %v", err), true
	}
	maxCalls, err := parseOptionalBoundedInt(args, "maxCalls", config.CodeModeDefaultMaxCalls, 1, config.CodeModeMaxCalls)
	if err != nil {
		return fmt.Sprintf("Error: %v", err), true
	}

	ctx, cancel := context.WithTimeout(parentCtx, time.Duration(timeoutMs)*time.Millisecond)
	defer cancel()

	scopeAgentName := firstNonEmptyString(args, "agentName", "groupName")
	scopeAgentColor := firstNonEmptyString(args, "agentColor", "groupColor")
	sessionDefaultName := mcpSessionName()
	baseSessionID := mcpBaseAgentID()

	scopeKey := baseSessionID
	if scopeAgentName != "" {
		scopeKey = deriveScopedAgentID(baseSessionID, scopeAgentName, sessionDefaultName)
	}
	var ephemeralRunAgentID string
	codeModeRunsMu.Lock()
	activeCodeModeRuns[scopeKey]++
	if activeCodeModeRuns[scopeKey] > 1 && scopeAgentName == "" && baseSessionID != "" {
		ephemeralRunAgentID = fmt.Sprintf("%s:run_%d", baseSessionID, codeModeRunSeq.Add(1))
	}
	codeModeRunsMu.Unlock()
	defer func() {
		codeModeRunsMu.Lock()
		if activeCodeModeRuns[scopeKey] <= 1 {
			delete(activeCodeModeRuns, scopeKey)
		} else {
			activeCodeModeRuns[scopeKey]--
		}
		codeModeRunsMu.Unlock()
	}()

	vm := sobek.New()
	vm.SetMaxCallStackSize(codeModeMaxCallStackSize)

	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			vm.Interrupt(errCodeModeTimeout)
		case <-done:
		}
	}()

	var (
		logs              []string
		logBytes          int
		logsTruncated     bool
		callsUsed         int
		lastTabID         int
		openedTabs        = make(map[int]struct{})
		openedTabContexts = make(map[int]string)
		openedContexts    = make(map[string]struct{})
		lastFailedCall    *codeModeFailedCall
	)

	appendLog := func(level string, values []sobek.Value) {
		if logsTruncated {
			return
		}
		parts := make([]string, 0, len(values))
		for _, val := range values {
			parts = append(parts, formatJSLogValue(val))
		}
		line := strings.Join(parts, " ")
		if level != "log" {
			line = "[" + level + "] " + line
		}
		if len(logs) >= config.CodeModeMaxLogEntries || logBytes+len(line) > config.CodeModeMaxLogBytes {
			logs = append(logs, "... [logs truncated]")
			logsTruncated = true
			return
		}
		logs = append(logs, line)
		logBytes += len(line)
	}

	consoleObj := vm.NewObject()
	_ = consoleObj.Set("log", func(call sobek.FunctionCall) sobek.Value {
		appendLog("log", call.Arguments)
		return sobek.Undefined()
	})
	_ = consoleObj.Set("warn", func(call sobek.FunctionCall) sobek.Value {
		appendLog("warn", call.Arguments)
		return sobek.Undefined()
	})
	_ = consoleObj.Set("error", func(call sobek.FunctionCall) sobek.Value {
		appendLog("error", call.Arguments)
		return sobek.Undefined()
	})
	_ = vm.Set("console", consoleObj)

	invokeTool := func(entry *codeModeEntry, rawArg sobek.Value) sobek.Value {
		if ctx.Err() != nil {
			panic(vm.NewGoError(errCodeModeTimeout))
		}
		if callsUsed >= maxCalls {
			panic(vm.NewGoError(fmt.Errorf("maxCalls limit exceeded (%d calls)", maxCalls)))
		}
		argMap, convErr := jsValueToArgMap(rawArg)
		if convErr != nil {
			panic(vm.NewTypeError("%s(%s): %v", entry.MethodName, entry.ToolName, convErr))
		}
		// Latch agentName/agentColor from opening/navigation calls so subsequent
		// calls in the same script inherit the worker's identity automatically.
		switch entry.ToolName {
		case "browser_open_tab", "browser_create_context", "browser_navigate", "browser_run_actions":
			if scopeAgentName == "" {
				if n := firstNonEmptyString(argMap, "agentName", "groupName"); n != "" {
					scopeAgentName = n
				}
			}
			if scopeAgentColor == "" {
				if c := firstNonEmptyString(argMap, "agentColor", "groupColor"); c != "" {
					scopeAgentColor = c
				}
			}
		}
		if scopeAgentName != "" && firstNonEmptyString(argMap, "agentName", "groupName") == "" {
			argMap["agentName"] = scopeAgentName
		}
		if scopeAgentColor != "" && firstNonEmptyString(argMap, "agentColor", "groupColor") == "" {
			argMap["agentColor"] = scopeAgentColor
		}
		if ephemeralRunAgentID != "" && scopeAgentName == "" && firstNonEmptyString(argMap, "agentId") == "" {
			argMap["agentId"] = ephemeralRunAgentID
		}
		if valErr := validateUnderlyingToolArguments(entry.ToolName, argMap); valErr != nil {
			lastFailedCall = &codeModeFailedCall{
				Method: entry.MethodName,
				Tool:   entry.ToolName,
				Error:  valErr.Error(),
			}
			panic(vm.NewGoError(valErr))
		}

		callsUsed++
		resVal, isRawText, isErr := runner(ctx, entry.ToolName, argMap)
		if ctx.Err() != nil {
			panic(vm.NewGoError(errCodeModeTimeout))
		}
		if isErr {
			errText := fmt.Sprintf("%v", resVal)
			if !isRawText {
				if encoded, mErr := json.MarshalIndent(resVal, "", "  "); mErr == nil {
					errText = string(encoded)
				}
			}
			lastFailedCall = &codeModeFailedCall{
				Method: entry.MethodName,
				Tool:   entry.ToolName,
				Error:  errText,
			}
			panic(vm.NewGoError(errors.New(errText)))
		}

		if isRawText {
			trackCodeModeResources(entry.ToolName, argMap, nil, openedTabs, openedTabContexts, openedContexts, &lastTabID)
			return vm.ToValue(resVal)
		}
		trackCodeModeResources(entry.ToolName, argMap, resVal, openedTabs, openedTabContexts, openedContexts, &lastTabID)
		return vm.ToValue(resVal)
	}

	cat := codeModeCatalog()
	pilotObj := vm.NewObject()
	for i := range cat.entries {
		entry := &cat.entries[i]
		_ = pilotObj.Set(entry.MethodName, func(call sobek.FunctionCall) sobek.Value {
			var firstArg sobek.Value
			if len(call.Arguments) > 0 {
				firstArg = call.Arguments[0]
			}
			return invokeTool(entry, firstArg)
		})
	}
	allMethods := cat.sortedMethods

	_ = pilotObj.Set("call", func(call sobek.FunctionCall) sobek.Value {
		if len(call.Arguments) == 0 || sobek.IsUndefined(call.Arguments[0]) || sobek.IsNull(call.Arguments[0]) {
			panic(vm.NewTypeError("pilot.call(name, params?) requires a method or tool name"))
		}
		targetName := strings.TrimSpace(call.Arguments[0].String())
		entry := cat.resolveEntry(targetName)
		if entry == nil {
			panic(vm.NewGoError(fmt.Errorf("unknown pilot method or tool: %s", targetName)))
		}
		var secondArg sobek.Value
		if len(call.Arguments) > 1 {
			secondArg = call.Arguments[1]
		}
		return invokeTool(entry, secondArg)
	})

	_ = pilotObj.Set("methods", func(call sobek.FunctionCall) sobek.Value {
		return vm.ToValue(allMethods)
	})

	_ = pilotObj.Set("sleep", func(call sobek.FunctionCall) sobek.Value {
		if len(call.Arguments) == 0 || sobek.IsUndefined(call.Arguments[0]) || sobek.IsNull(call.Arguments[0]) {
			panic(vm.NewTypeError("pilot.sleep(ms) requires a non-negative number"))
		}
		ms := call.Arguments[0].ToFloat()
		if math.IsNaN(ms) || math.IsInf(ms, 0) || ms < 0 {
			panic(vm.NewTypeError("pilot.sleep(ms) requires a non-negative finite number"))
		}
		const maxSafeMs = float64(math.MaxInt64 / int64(time.Millisecond))
		var waitDur time.Duration
		if ms >= maxSafeMs {
			waitDur = time.Duration(math.MaxInt64)
		} else {
			waitDur = time.Duration(ms * float64(time.Millisecond))
		}
		timer := time.NewTimer(waitDur)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			panic(vm.NewGoError(errCodeModeTimeout))
		case <-timer.C:
			if ctx.Err() != nil {
				panic(vm.NewGoError(errCodeModeTimeout))
			}
		}
		return sobek.Undefined()
	})
	_ = vm.Set("pilot", pilotObj)

	wrapped := "(async () => {\n" + code + "\n})()"
	val, runErr := vm.RunScript("pilot_execute.js", wrapped)

	var (
		okResult bool
		result   interface{}
		errMsg   string
	)
	if runErr != nil {
		errMsg = formatSobekError(runErr, ctx.Err())
	} else if promise, isPromise := exportPromise(val); isPromise {
		switch promise.State() {
		case sobek.PromiseStateFulfilled:
			okResult = true
			result = normalizeJSONValue(promise.Result().Export())
		case sobek.PromiseStateRejected:
			errMsg = formatRejectedPromiseReason(promise.Result(), ctx.Err())
		case sobek.PromiseStatePending:
			errMsg = "script returned a pending Promise; external async timers and unresolved Promises are not supported in Code Mode"
		}
	} else {
		okResult = true
		result = normalizeJSONValue(val.Export())
	}

	unclosed := make([]int, 0, len(openedTabs))
	for id := range openedTabs {
		unclosed = append(unclosed, id)
	}
	sort.Ints(unclosed)

	unclosedCtx := make([]string, 0, len(openedContexts))
	for id := range openedContexts {
		unclosedCtx = append(unclosedCtx, id)
	}
	sort.Strings(unclosedCtx)

	envelope := map[string]interface{}{
		"ok":             okResult,
		"callsUsed":      callsUsed,
		"durationMs":     time.Since(start).Milliseconds(),
		"unclosedTabIds": unclosed,
		"lastTabId":      lastTabID,
	}
	if len(unclosedCtx) > 0 {
		envelope["unclosedContextIds"] = unclosedCtx
	}
	if okResult {
		envelope["result"] = result
	} else {
		envelope["error"] = errMsg
		if lastFailedCall != nil {
			envelope["failedCall"] = map[string]interface{}{
				"method": lastFailedCall.Method,
				"tool":   lastFailedCall.Tool,
				"error":  lastFailedCall.Error,
			}
		}
	}
	if len(logs) > 0 {
		logItems := make([]interface{}, len(logs))
		for i, line := range logs {
			logItems[i] = line
		}
		envelope["logs"] = logItems
	}

	sanitized := bridge.SanitizeData(envelope, bridge.IsSecretFilterEnabled())
	encoded, mErr := json.MarshalIndent(sanitized, "", "  ")
	if mErr != nil {
		return fmt.Sprintf("Error: failed to encode code mode result: %v", mErr), true
	}
	if len(encoded) > config.CodeModeMaxOutputBytes {
		largest := summarizeLargestJSONFields(result, 5)
		hint := ""
		if len(largest) > 0 {
			top := largest
			if len(top) > 3 {
				top = top[:3]
			}
			parts := make([]string, 0, len(top))
			for _, item := range top {
				parts = append(parts, fmt.Sprintf("%s (%dB)", item["field"], item["bytes"]))
			}
			hint = "; largest fields: " + strings.Join(parts, ", ")
		}
		overflow := map[string]interface{}{
			"ok":             false,
			"error":          fmt.Sprintf("code mode output exceeded max size (%d bytes > %d bytes); filter or summarize results inside JavaScript before returning%s", len(encoded), config.CodeModeMaxOutputBytes, hint),
			"callsUsed":      callsUsed,
			"durationMs":     time.Since(start).Milliseconds(),
			"unclosedTabIds": unclosed,
			"lastTabId":      lastTabID,
		}
		if len(largest) > 0 {
			overflow["largestFields"] = largest
		}
		if len(unclosedCtx) > 0 {
			overflow["unclosedContextIds"] = unclosedCtx
		}
		ovBytes, _ := json.MarshalIndent(overflow, "", "  ")
		return string(ovBytes), true
	}
	return string(encoded), !okResult
}

func jsValueToArgMap(val sobek.Value) (map[string]interface{}, error) {
	if val == nil || sobek.IsUndefined(val) || sobek.IsNull(val) {
		return map[string]interface{}{}, nil
	}
	exported := val.Export()
	if exported == nil {
		return map[string]interface{}{}, nil
	}
	m, ok := exported.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("expected params object, got %T", exported)
	}
	return m, nil
}

func exportPromise(val sobek.Value) (*sobek.Promise, bool) {
	if val == nil || sobek.IsUndefined(val) || sobek.IsNull(val) {
		return nil, false
	}
	p, ok := val.Export().(*sobek.Promise)
	return p, ok
}

func formatJSLogValue(val sobek.Value) string {
	if val == nil || sobek.IsUndefined(val) {
		return "undefined"
	}
	if sobek.IsNull(val) {
		return "null"
	}
	exported := val.Export()
	if s, ok := exported.(string); ok {
		return s
	}
	if b, err := json.Marshal(exported); err == nil {
		return string(b)
	}
	return val.String()
}

func appendSyncPilotHint(msg string) string {
	if strings.Contains(msg, "has no member 'catch'") ||
		strings.Contains(msg, "has no member 'then'") ||
		strings.Contains(msg, "has no member 'finally'") {
		return msg + " (Hint: pilot.* methods are synchronous and return plain values, not Promises — use try/catch instead of .catch()/.then())"
	}
	return msg
}

func summarizeLargestJSONFields(val interface{}, topN int) []map[string]interface{} {
	if topN <= 0 || val == nil {
		return nil
	}
	switch v := val.(type) {
	case map[string]interface{}:
		type fieldSize struct {
			name  string
			bytes int
		}
		sizes := make([]fieldSize, 0, len(v))
		for k, fv := range v {
			b, err := json.Marshal(fv)
			if err != nil {
				continue
			}
			sizes = append(sizes, fieldSize{name: k, bytes: len(b)})
		}
		sort.Slice(sizes, func(i, j int) bool {
			if sizes[i].bytes != sizes[j].bytes {
				return sizes[i].bytes > sizes[j].bytes
			}
			return sizes[i].name < sizes[j].name
		})
		if len(sizes) > topN {
			sizes = sizes[:topN]
		}
		out := make([]map[string]interface{}, 0, len(sizes))
		for _, s := range sizes {
			out = append(out, map[string]interface{}{
				"field": s.name,
				"bytes": s.bytes,
			})
		}
		return out
	case []interface{}:
		b, err := json.Marshal(v)
		if err != nil {
			return nil
		}
		return []map[string]interface{}{
			{
				"field": "(root array)",
				"items": len(v),
				"bytes": len(b),
			},
		}
	default:
		return nil
	}
}

func formatSobekError(err error, ctxErr error) string {
	if ctxErr != nil || errors.Is(err, errCodeModeTimeout) {
		return errCodeModeTimeout.Error()
	}
	var interrupted *sobek.InterruptedError
	if errors.As(err, &interrupted) {
		return appendSyncPilotHint(fmt.Sprintf("execution interrupted: %v", interrupted.Value()))
	}
	return appendSyncPilotHint(err.Error())
}

func formatRejectedPromiseReason(reason sobek.Value, ctxErr error) string {
	if ctxErr != nil {
		return errCodeModeTimeout.Error()
	}
	if reason == nil || sobek.IsUndefined(reason) || sobek.IsNull(reason) {
		return "script rejected with empty error"
	}
	if obj, ok := reason.(*sobek.Object); ok {
		if msgVal := obj.Get("message"); msgVal != nil && !sobek.IsUndefined(msgVal) {
			msg := msgVal.String()
			if stackVal := obj.Get("stack"); stackVal != nil && !sobek.IsUndefined(stackVal) {
				if stack := strings.TrimSpace(stackVal.String()); stack != "" && !strings.Contains(stack, msg) {
					return appendSyncPilotHint(msg + "\n" + stack)
				}
			}
			return appendSyncPilotHint(msg)
		}
	}
	return appendSyncPilotHint(formatJSLogValue(reason))
}

func normalizeJSONValue(val interface{}) interface{} {
	if val == nil {
		return nil
	}
	b, err := json.Marshal(val)
	if err != nil {
		return fmt.Sprintf("%v", val)
	}
	var normalized interface{}
	if err := json.Unmarshal(b, &normalized); err != nil {
		return fmt.Sprintf("%v", val)
	}
	return normalized
}

func trackCodeModeResources(toolName string, args map[string]interface{}, parsed interface{}, opened map[int]struct{}, openedTabContexts map[int]string, openedContexts map[string]struct{}, lastTabID *int) {
	switch toolName {
	case "browser_create_context":
		if resMap, ok := parsed.(map[string]interface{}); ok {
			if ctxID := firstNonEmptyString(resMap, "contextId"); ctxID != "" {
				openedContexts[ctxID] = struct{}{}
			}
		}
	case "browser_close_context":
		ctxID := firstNonEmptyString(args, "contextId")
		if ctxID == "" {
			if resMap, ok := parsed.(map[string]interface{}); ok {
				ctxID = firstNonEmptyString(resMap, "contextId")
			}
		}
		if ctxID != "" {
			delete(openedContexts, ctxID)
			// Closing a context closes all isolated tabs belonging to it.
			for tid, tCtx := range openedTabContexts {
				if tCtx == ctxID {
					delete(openedTabContexts, tid)
					delete(opened, tid)
					if *lastTabID == tid {
						*lastTabID = 0
					}
				}
			}
		}
	case "browser_open_tab":
		if resMap, ok := parsed.(map[string]interface{}); ok {
			tid := extractAnyInt(resMap["id"])
			if tid == 0 {
				tid = extractAnyInt(resMap["tabId"])
			}
			ctxID := firstNonEmptyString(resMap, "contextId")
			if tid != 0 {
				opened[tid] = struct{}{}
				*lastTabID = tid
				if ctxID != "" {
					openedTabContexts[tid] = ctxID
				}
			}
			if ctxID != "" && firstNonEmptyString(args, "isolatedContext") != "" {
				openedContexts[ctxID] = struct{}{}
			}
		}
	case "browser_close_tab":
		cid := extractAnyInt(args["tabId"])
		if resMap, ok := parsed.(map[string]interface{}); ok {
			if rc := extractAnyInt(resMap["closedTabId"]); rc != 0 {
				cid = rc
			} else if rt := extractAnyInt(resMap["tabId"]); rt != 0 {
				cid = rt
			}
		}
		if cid != 0 {
			delete(opened, cid)
			delete(openedTabContexts, cid)
			if *lastTabID == cid {
				*lastTabID = 0
			}
		}
	case "browser_run_actions":
		resMap, ok := parsed.(map[string]interface{})
		if !ok {
			return
		}
		steps, ok := resMap["results"].([]interface{})
		if !ok {
			return
		}
		for _, rawStep := range steps {
			stepMap, ok := rawStep.(map[string]interface{})
			if !ok {
				continue
			}
			stepAction, _ := stepMap["action"].(string)
			if stepAction == "" {
				stepAction, _ = stepMap["type"].(string)
			}
			stepAction = strings.ToLower(strings.TrimSpace(stepAction))
			if tid := extractAnyInt(stepMap["tabId"]); tid != 0 {
				*lastTabID = tid
				if stepAction == "open" || stepAction == "open_tab" {
					opened[tid] = struct{}{}
				}
			}
			if cid := extractAnyInt(stepMap["closedTabId"]); cid != 0 {
				delete(opened, cid)
				if *lastTabID == cid {
					*lastTabID = 0
				}
			}
		}
	}
}
