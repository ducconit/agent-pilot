// client_cdp_commands.go implements the CDP-backed commands: dialog handling,
// emulation, viewport resizing, network inspection, performance tracing/metrics,
// heap snapshots and extension management. Most simply marshal the bridge result
// as indented JSON to stdout.

package cli

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
)

func ExecCdpStatus(tabID interface{}) error {
	params := map[string]interface{}{}
	if tabID != nil {
		params["tabId"] = tabID
	}
	res, err := bridge.DispatchCommand("cdp.status", params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	resMap, _ := res.(map[string]interface{})
	if isCLIJSONOutput() {
		return printCommandResult("json", "", res)
	}
	attached, _ := resMap["attached"].(bool)
	if attached {
		fmt.Printf("🟢 CDP attached (trusted input available) — tab %v\n", normalizeJSONNumbersForDisplay(resMap["tabId"]))
	} else {
		fmt.Printf("🔴 CDP NOT attached — %v\n   Hint: %v\n", resMap["error"], resMap["hint"])
	}
	return nil
}

func ExecHandleDialog(accept bool, promptText string, tabID interface{}) error {
	params := map[string]interface{}{
		"accept": accept,
	}
	if promptText != "" {
		params["promptText"] = promptText
	}
	if tabID != nil {
		params["tabId"] = tabID
	}
	res, err := bridge.DispatchCommand("page.handleDialog", params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	if isCLIJSONOutput() {
		return printCommandResult("json", "", res)
	}
	fmt.Printf("✅ Dialog handled (accept=%v): %v\n", accept, normalizeJSONNumbersForDisplay(res))
	return nil
}

func ExecEmulate(network, cpu, theme string, tabID interface{}, extra ...map[string]interface{}) error {
	params := map[string]interface{}{}
	if network != "" {
		params["networkConditions"] = network
	}
	if cpu != "" {
		params["cpuThrottlingRate"] = cpu
	}
	if theme != "" {
		params["colorScheme"] = theme
	}
	if tabID != nil {
		params["tabId"] = tabID
	}
	res, err := bridge.DispatchCommand("emulation.set", params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	return printCommandResult(commandOutputFormat(extra...), "✅ Emulation configured: %v\n", res)
}

func ExecResizePage(width, height int, tabID interface{}) error {
	params := map[string]interface{}{
		"width":  width,
		"height": height,
	}
	if tabID != nil {
		params["tabId"] = tabID
	}
	res, err := bridge.DispatchCommand("emulation.resize", params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	if isCLIJSONOutput() {
		return printCommandResult("json", "", res)
	}
	fmt.Printf("✅ Viewport resized to %dx%d: %v\n", width, height, normalizeJSONNumbersForDisplay(res))
	return nil
}

func dispatchAndPrintJSON(method string, params map[string]interface{}, tabID interface{}) error {
	if params == nil {
		params = map[string]interface{}{}
	}
	if tabID != nil {
		params["tabId"] = tabID
	}
	res, err := bridge.DispatchCommand(method, params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	jsonB, err := json.MarshalIndent(res, "", "  ")
	if err != nil {
		fmt.Printf("%v\n", res)
		return nil
	}
	fmt.Println(string(jsonB))
	return nil
}

func ExecListNetworkRequests(filterUrl, method, resType string, limit int, tabID interface{}, extra ...map[string]interface{}) error {
	params := map[string]interface{}{}
	if filterUrl != "" {
		params["filterUrl"] = filterUrl
	}
	if method != "" {
		params["method"] = method
	}
	if resType != "" {
		params["resourceType"] = resType
	}
	if limit > 0 {
		params["limit"] = limit
	}
	mergeExtraParams(params, extra...)
	return dispatchAndPrintJSON("network.listRequests", params, tabID)
}

func ExecGetNetworkResponseBody(requestId string, tabID interface{}) error {
	params := map[string]interface{}{
		"requestId": requestId,
	}
	return dispatchAndPrintJSON("network.getResponseBody", params, tabID)
}

func ExecCheck(tabID interface{}, currentNavOnly, excludeStatic bool, limit int) error {
	if limit <= 0 {
		limit = 25
	}
	params := map[string]interface{}{
		"type":             "errors",
		"detail":           "summary",
		"errorsOnly":       true,
		"excludeStatic":    excludeStatic,
		"includePreserved": !currentNavOnly,
		"limit":            limit,
	}
	return dispatchAndPrintJSON("devtools.getData", params, tabID)
}

func ExecListConsoleLogs(level string, limit int, clearLogs bool, tabID interface{}) error {
	normalizedLevel := strings.ToLower(strings.TrimSpace(level))
	params := map[string]interface{}{
		"type":    "console",
		"console": true,
		"network": false,
		"clear":   clearLogs,
	}
	if normalizedLevel == "error" || normalizedLevel == "errors" || normalizedLevel == "err" {
		normalizedLevel = "error"
		params["errorsOnly"] = true
	} else if normalizedLevel == "warn" || normalizedLevel == "warning" || normalizedLevel == "warnings" {
		normalizedLevel = "warning"
	}
	if limit > 0 {
		params["limit"] = limit
	}
	if tabID != nil {
		params["tabId"] = tabID
	}
	res, err := bridge.DispatchCommand("devtools.getData", params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	if normalizedLevel != "" {
		if resMap, ok := res.(map[string]interface{}); ok {
			if rawLogs, ok := resMap["console"].([]interface{}); ok {
				filtered := make([]interface{}, 0, len(rawLogs))
				for _, item := range rawLogs {
					entry, ok := item.(map[string]interface{})
					if !ok {
						continue
					}
					rawEntryLevel := entry["level"]
					if rawEntryLevel == nil || rawEntryLevel == "" {
						rawEntryLevel = entry["type"]
					}
					entryLevel := strings.ToLower(strings.TrimSpace(fmt.Sprintf("%v", rawEntryLevel)))
					if entryLevel == normalizedLevel ||
						(normalizedLevel == "error" && (entryLevel == "exception" || entryLevel == "assert")) ||
						(normalizedLevel == "warning" && entryLevel == "warn") ||
						(normalizedLevel == "warn" && entryLevel == "warning") {
						filtered = append(filtered, item)
					}
				}
				resMap["console"] = filtered
				resMap["levelFilter"] = normalizedLevel
				resMap["count"] = len(filtered)
			}
		}
	}
	jsonB, err := json.MarshalIndent(res, "", "  ")
	if err != nil {
		fmt.Printf("%v\n", res)
		return nil
	}
	fmt.Println(string(jsonB))
	return nil
}

func ExecPerformanceTrace(action, categories string, tabID interface{}) error {
	params := map[string]interface{}{
		"action": action,
	}
	if categories != "" {
		params["categories"] = categories
	}
	return dispatchAndPrintJSON("performance.trace", params, tabID)
}

func ExecPerformanceMetrics(tabID interface{}) error {
	return ExecPerformanceMetricsWithOptions(true, true, true, tabID)
}

func ExecPerformanceMetricsWithOptions(includeWebVitals, includeResources, includeDomHealth bool, tabID interface{}, extra ...map[string]interface{}) error {
	params := map[string]interface{}{
		"includeWebVitals": includeWebVitals,
		"includeResources": includeResources,
		"includeDomHealth": includeDomHealth,
	}
	mergeExtraParams(params, extra...)
	return dispatchAndPrintJSON("performance.metrics", params, tabID)
}

func ExecTakeHeapSnapshot(gc bool, tabID interface{}) error {
	action := "snapshot"
	if gc {
		action = "gc"
	}
	return ExecTakeHeapSnapshotWithOptionsAndPath(action, true, 0, "", tabID)
}

func ExecTakeHeapSnapshotWithOptions(action string, collectGarbage bool, maxConstructors int, tabID interface{}) error {
	return ExecTakeHeapSnapshotWithOptionsAndPath(action, collectGarbage, maxConstructors, "", tabID)
}

func ExecHeapCapability(tabID interface{}) error {
	return dispatchAndPrintJSON("memory.heapCapability", nil, tabID)
}

func ExecTakeHeapSnapshotWithOptionsAndPath(action string, collectGarbage bool, maxConstructors int, filePath string, tabID interface{}) error {
	normalized := strings.ToLower(strings.TrimSpace(action))
	if normalized == "gc" {
		return dispatchAndPrintJSON("memory.collectGarbage", nil, tabID)
	}
	if normalized == "" {
		normalized = "snapshot"
	}
	params := map[string]interface{}{
		"action":         normalized,
		"collectGarbage": collectGarbage,
	}
	if maxConstructors > 0 {
		params["maxConstructors"] = maxConstructors
	}
	if filePath != "" {
		params["filePath"] = filePath
	}
	return dispatchAndPrintJSON("memory.heapSnapshot", params, tabID)
}

func ExecManageExtensions(action, extensionID, extensionPath string, enabled *bool, tabID interface{}, enableInIncognito, confirmSelf bool) error {
	params := map[string]interface{}{
		"action": action,
	}
	if extensionID != "" {
		params["extensionId"] = extensionID
	}
	if enabled != nil {
		params["enabled"] = *enabled
	}
	if extensionPath != "" {
		params["path"] = extensionPath
	}
	if tabID != nil {
		params["tabId"] = tabID
	}
	if enableInIncognito {
		params["enableInIncognito"] = true
	}
	if confirmSelf {
		params["confirmSelf"] = true
	}
	return dispatchAndPrintJSON("extensions.manage", params, nil)
}

func ExecWebAuthn(params map[string]interface{}, tabID interface{}) error {
	return dispatchAndPrintJSON("webauthn.manage", params, tabID)
}
