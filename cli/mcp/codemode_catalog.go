// codemode_catalog.go derives the Code Mode SDK catalog directly from the
// authoritative mcpTools registry so there is zero schema drift between Classic
// MCP and Code Mode.

package mcp

import (
	"fmt"
	"sort"
	"strings"
	"sync"
)

const (
	codeModeDefaultSearchLimit = 20
	codeModeDetailedThreshold  = 5
)

type codeModeEntry struct {
	ToolName    string
	MethodName  string
	Category    string
	Description string
	Required    []string
	ParamNames  []string
	Signature   string
	DetailedDoc string
	SearchText  string
}

type codeModeCatalogData struct {
	entries       []codeModeEntry
	sortedMethods []string
	byMethod      map[string]*codeModeEntry
	byTool        map[string]*codeModeEntry
	categoryList  []string
	byCategory    map[string][]*codeModeEntry
}

var (
	codeModeCatalogOnce sync.Once
	codeModeCatalogInst *codeModeCatalogData
)

func codeModeCatalog() *codeModeCatalogData {
	codeModeCatalogOnce.Do(func() {
		codeModeCatalogInst = buildCodeModeCatalog(mcpTools)
	})
	return codeModeCatalogInst
}

func toolNameToMethodName(toolName string) string {
	trimmed := strings.TrimPrefix(toolName, "browser_")
	parts := strings.Split(trimmed, "_")
	var b strings.Builder
	for _, part := range parts {
		if part == "" {
			continue
		}
		if b.Len() == 0 {
			b.WriteString(strings.ToLower(part))
			continue
		}
		b.WriteString(strings.ToUpper(part[:1]))
		b.WriteString(strings.ToLower(part[1:]))
	}
	return b.String()
}

func categorizeTool(toolName string) string {
	switch toolName {
	case "browser_open_tab", "browser_close_tab", "browser_list_tabs", "browser_navigate",
		"browser_create_context", "browser_list_contexts", "browser_close_context":
		return "tabs"
	case "browser_run_actions", "browser_click", "browser_type", "browser_scroll",
		"browser_fill_form", "browser_upload_file", "browser_hover", "browser_drag",
		"browser_press_key", "browser_wait_for", "browser_handle_dialog":
		return "interaction"
	case "browser_snapshot", "browser_get_element", "browser_screenshot",
		"browser_evaluate", "browser_pick_color", "browser_accessibility_snapshot",
		"browser_get_css_styles", "browser_screencast_start", "browser_screencast_stop":
		return "observation"
	case "browser_list_network_requests", "browser_get_network_request":
		return "network"
	case "browser_performance_trace", "browser_performance_metrics",
		"browser_performance_analyze_insight", "browser_lighthouse_audit",
		"browser_lighthouse_analyze_audit":
		return "performance"
	case "browser_heap_capability", "browser_take_heapsnapshot", "browser_analyze_heapsnapshot":
		return "memory"
	case "browser_emulate", "browser_resize_page":
		return "emulation"
	case "browser_manage_extensions":
		return "extensions"
	case "browser_list_instances", "browser_select_instance", "browser_set_busy",
		"browser_start_session", "browser_end_session":
		return "session"
	case "browser_get_pending_feedback", "browser_wait_for_feedback":
		return "feedback"
	case "browser_list_3p_developer_tools", "browser_execute_3p_developer_tool",
		"browser_list_webmcp_tools", "browser_execute_webmcp_tool",
		"browser_get_os_app_state", "browser_install_pwa", "browser_launch_pwa",
		"browser_uninstall_pwa", "browser_webauthn":
		return "protocols"
	default:
		if strings.HasPrefix(toolName, "browser_recorder_") {
			return "recorder"
		}
		return "devtools"
	}
}

func extractRequiredList(schema map[string]interface{}) []string {
	var out []string
	switch r := schema["required"].(type) {
	case []string:
		out = append(out, r...)
	case []interface{}:
		for _, item := range r {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
	}
	return out
}

func schemaTypeHint(prop map[string]interface{}) string {
	if enumVals, ok := prop["enum"].([]string); ok && len(enumVals) > 0 {
		quoted := make([]string, 0, len(enumVals))
		for _, v := range enumVals {
			quoted = append(quoted, fmt.Sprintf("%q", v))
		}
		return strings.Join(quoted, " | ")
	}
	if enumVals, ok := prop["enum"].([]interface{}); ok && len(enumVals) > 0 {
		quoted := make([]string, 0, len(enumVals))
		for _, v := range enumVals {
			quoted = append(quoted, fmt.Sprintf("%q", v))
		}
		return strings.Join(quoted, " | ")
	}
	typ, _ := prop["type"].(string)
	if typ == "array" {
		if items, ok := prop["items"].(map[string]interface{}); ok {
			if itemTyp, ok := items["type"].(string); ok && itemTyp != "" {
				return itemTyp + "[]"
			}
		}
		return "any[]"
	}
	if typ == "" {
		return "any"
	}
	return typ
}

func firstSentence(text string) string {
	cleaned := strings.Join(strings.Fields(strings.TrimSpace(text)), " ")
	if idx := strings.Index(cleaned, ". "); idx > 0 && idx < 160 {
		return cleaned[:idx+1]
	}
	if len(cleaned) > 160 {
		return cleaned[:157] + "..."
	}
	return cleaned
}

func buildEntrySignatureAndDoc(methodName, toolName, desc string, schema map[string]interface{}) (required, paramNames []string, signature, detailedDoc string) {
	required = extractRequiredList(schema)
	reqSet := make(map[string]bool, len(required))
	for _, r := range required {
		reqSet[r] = true
	}

	props, _ := schema["properties"].(map[string]interface{})
	paramNames = make([]string, 0, len(props))
	for name := range props {
		paramNames = append(paramNames, name)
	}
	sort.Slice(paramNames, func(i, j int) bool {
		ri, rj := reqSet[paramNames[i]], reqSet[paramNames[j]]
		if ri != rj {
			return ri
		}
		return paramNames[i] < paramNames[j]
	})

	if len(paramNames) == 0 {
		signature = fmt.Sprintf("pilot.%s(): any", methodName)
		detailedDoc = fmt.Sprintf("// %s (%s)\npilot.%s(): any\n  %s", methodName, toolName, methodName, desc)
		return required, paramNames, signature, detailedDoc
	}

	const maxSigParams = 6
	sigParts := make([]string, 0, min(len(paramNames), maxSigParams))
	for i, name := range paramNames {
		if i >= maxSigParams {
			sigParts = append(sigParts, fmt.Sprintf("...+%d more", len(paramNames)-maxSigParams))
			break
		}
		opt := "?"
		if reqSet[name] {
			opt = ""
		}
		propMap, _ := props[name].(map[string]interface{})
		sigParts = append(sigParts, fmt.Sprintf("%s%s: %s", name, opt, compactTypeHint(propMap)))
	}
	if len(required) == 0 {
		signature = fmt.Sprintf("pilot.%s(params?: { %s }): any", methodName, strings.Join(sigParts, ", "))
	} else {
		signature = fmt.Sprintf("pilot.%s(params: { %s }): any", methodName, strings.Join(sigParts, ", "))
	}

	var doc strings.Builder
	fmt.Fprintf(&doc, "// %s (mcp: %s)\n// %s\n", methodName, toolName, desc)
	if len(required) == 0 {
		fmt.Fprintf(&doc, "pilot.%s(params?: {\n", methodName)
	} else {
		fmt.Fprintf(&doc, "pilot.%s(params: {\n", methodName)
	}
	for _, name := range paramNames {
		opt := "?"
		if reqSet[name] {
			opt = ""
		}
		propMap, _ := props[name].(map[string]interface{})
		pDesc, _ := propMap["description"].(string)
		pDesc = strings.Join(strings.Fields(strings.TrimSpace(pDesc)), " ")
		if pDesc != "" {
			fmt.Fprintf(&doc, "  %s%s: %s; // %s\n", name, opt, schemaTypeHint(propMap), pDesc)
		} else {
			fmt.Fprintf(&doc, "  %s%s: %s;\n", name, opt, schemaTypeHint(propMap))
		}
	}
	doc.WriteString("}): any")
	detailedDoc = doc.String()
	return required, paramNames, signature, detailedDoc
}

func compactTypeHint(prop map[string]interface{}) string {
	hint := schemaTypeHint(prop)
	if len(hint) > 36 {
		if typ, ok := prop["type"].(string); ok && typ != "" {
			return typ
		}
		return "string"
	}
	return hint
}

func buildCodeModeCatalog(tools []ToolInfo) *codeModeCatalogData {
	data := &codeModeCatalogData{
		entries:    make([]codeModeEntry, 0, len(tools)),
		byMethod:   make(map[string]*codeModeEntry, len(tools)),
		byTool:     make(map[string]*codeModeEntry, len(tools)),
		byCategory: make(map[string][]*codeModeEntry),
	}
	for _, tool := range tools {
		methodName := toolNameToMethodName(tool.Name)
		category := categorizeTool(tool.Name)
		req, params, sig, doc := buildEntrySignatureAndDoc(methodName, tool.Name, tool.Description, tool.InputSchema)
		data.entries = append(data.entries, codeModeEntry{
			ToolName:    tool.Name,
			MethodName:  methodName,
			Category:    category,
			Description: tool.Description,
			Required:    req,
			ParamNames:  params,
			Signature:   sig,
			DetailedDoc: doc,
			SearchText:  strings.ToLower(methodName + " " + tool.Name + " " + category + " " + tool.Description + " " + strings.Join(params, " ")),
		})
	}
	data.sortedMethods = make([]string, 0, len(data.entries))
	for i := range data.entries {
		e := &data.entries[i]
		data.byMethod[e.MethodName] = e
		data.byTool[e.ToolName] = e
		data.byCategory[e.Category] = append(data.byCategory[e.Category], e)
		data.sortedMethods = append(data.sortedMethods, e.MethodName)
	}
	sort.Strings(data.sortedMethods)
	for cat := range data.byCategory {
		data.categoryList = append(data.categoryList, cat)
		sort.Slice(data.byCategory[cat], func(i, j int) bool {
			return data.byCategory[cat][i].MethodName < data.byCategory[cat][j].MethodName
		})
	}
	sort.Strings(data.categoryList)
	return data
}

func (c *codeModeCatalogData) resolveEntry(name string) *codeModeEntry {
	trimmed := strings.TrimSpace(name)
	if e, ok := c.byMethod[trimmed]; ok {
		return e
	}
	if e, ok := c.byTool[trimmed]; ok {
		return e
	}
	return nil
}

func executePilotSearch(args map[string]interface{}) (string, bool) {
	cat := codeModeCatalog()
	query, _ := args["query"].(string)
	query = strings.ToLower(strings.TrimSpace(query))
	category, _ := args["category"].(string)
	category = strings.ToLower(strings.TrimSpace(category))

	var names []string
	switch raw := args["names"].(type) {
	case []string:
		names = append(names, raw...)
	case []interface{}:
		for _, item := range raw {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				names = append(names, strings.TrimSpace(s))
			}
		}
	}

	limit := codeModeDefaultSearchLimit
	if rawLimit := extractPositiveInt(args["limit"]); rawLimit > 0 {
		limit = rawLimit
	}
	if limit > len(cat.entries) {
		limit = len(cat.entries)
	}

	// Exact name lookup returns full TypeScript-style parameter docs.
	if len(names) > 0 {
		var b strings.Builder
		var missing []string
		matched := 0
		for _, name := range names {
			entry := cat.resolveEntry(name)
			if entry == nil {
				missing = append(missing, name)
				continue
			}
			if matched > 0 {
				b.WriteString("\n\n")
			}
			b.WriteString(entry.DetailedDoc)
			matched++
		}
		if len(missing) > 0 {
			if b.Len() > 0 {
				b.WriteString("\n\n")
			}
			fmt.Fprintf(&b, "Not found: %s", strings.Join(missing, ", "))
		}
		return b.String(), matched == 0 && len(missing) > 0
	}

	// Empty search returns a compact index grouped by category.
	if query == "" && category == "" {
		var b strings.Builder
		fmt.Fprintf(&b, "Agent Pilot SDK (%d methods on `pilot.*`):\n", len(cat.entries))
		for _, catName := range cat.categoryList {
			items := cat.byCategory[catName]
			methodNames := make([]string, 0, len(items))
			for _, item := range items {
				methodNames = append(methodNames, item.MethodName)
			}
			fmt.Fprintf(&b, "- %s (%d): %s\n", catName, len(items), strings.Join(methodNames, ", "))
		}
		b.WriteString("\nBuilt-in helpers: pilot.call(name, params?), pilot.methods(), pilot.sleep(ms), console.log/warn/error.\n")
		b.WriteString("Call pilot_search({ names: [\"openTab\", \"snapshot\"] }) or pilot_search({ query: \"network\" }) for parameter details.")
		return b.String(), false
	}

	if category != "" {
		if _, exists := cat.byCategory[category]; !exists {
			return fmt.Sprintf("Unknown category %q. Available: %s", category, strings.Join(cat.categoryList, ", ")), true
		}
	}

	tokens := strings.Fields(query)
	var matches []*codeModeEntry
	for i := range cat.entries {
		e := &cat.entries[i]
		if category != "" && e.Category != category {
			continue
		}
		if len(tokens) > 0 {
			matchedAll := true
			for _, tok := range tokens {
				if !strings.Contains(e.SearchText, tok) {
					matchedAll = false
					break
				}
			}
			if !matchedAll {
				continue
			}
		}
		matches = append(matches, e)
	}

	if len(matches) == 0 {
		return fmt.Sprintf("No SDK methods matched query=%q category=%q. Call pilot_search({}) to list all categories.", query, category), false
	}

	totalMatches := len(matches)
	if len(matches) > limit {
		matches = matches[:limit]
	}

	var b strings.Builder
	if totalMatches <= codeModeDetailedThreshold {
		for i, e := range matches {
			if i > 0 {
				b.WriteString("\n\n")
			}
			b.WriteString(e.DetailedDoc)
		}
		return b.String(), false
	}

	fmt.Fprintf(&b, "Matched %d methods (showing %d):\n", totalMatches, len(matches))
	for _, e := range matches {
		fmt.Fprintf(&b, "- [%s] %s\n  %s\n", e.Category, e.Signature, firstSentence(e.Description))
	}
	b.WriteString("\nPass `names: [...]` to inspect full parameter documentation.")
	return b.String(), false
}
