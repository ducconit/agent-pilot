// export.go exposes the MCP tool registry to other packages (the CLI counts the
// tools for its export-mcp summary) and writes the JSON schemas to disk.

package mcp

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Tools returns the full classic MCP tool registry (68 discrete tools).
func Tools() []ToolInfo {
	return mcpTools
}

// ToolsForMode returns the MCP tool schemas advertised in the requested mode.
func ToolsForMode(mode Mode) []ToolInfo {
	if mode == ModeClassic {
		return mcpTools
	}
	return codeModeTools
}

// ExportMCPSchemas writes all classic MCP tool schemas to JSON files in outDir.
func ExportMCPSchemas(outDir string) error {
	_, err := ExportMCPSchemasForMode(outDir, ModeClassic)
	return err
}

// ExportMCPSchemasForMode writes the schemas for the given MCP mode to outDir
// and prunes stale *.json schema files from other modes so local IDE MCP
// directories never keep leftover classic tools when exporting Code Mode.
func ExportMCPSchemasForMode(outDir string, mode Mode) (int, error) {
	if err := os.MkdirAll(outDir, 0755); err != nil {
		return 0, fmt.Errorf("failed to create directory %s: %w", outDir, err)
	}

	tools := ToolsForMode(mode)
	expected := make(map[string]struct{}, len(tools))
	for _, tool := range tools {
		expected[tool.Name+".json"] = struct{}{}
	}

	if entries, err := os.ReadDir(outDir); err == nil {
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
				continue
			}
			if _, keep := expected[entry.Name()]; !keep {
				if rmErr := os.Remove(filepath.Join(outDir, entry.Name())); rmErr != nil && !os.IsNotExist(rmErr) {
					return 0, fmt.Errorf("failed to remove stale schema file %s: %w", entry.Name(), rmErr)
				}
			}
		}
	}

	for _, tool := range tools {
		schema := map[string]interface{}{
			"name":        tool.Name,
			"description": tool.Description,
			"parameters":  tool.InputSchema,
			"inputSchema": tool.InputSchema,
		}
		data, err := json.MarshalIndent(schema, "", "  ")
		if err != nil {
			return 0, fmt.Errorf("failed to marshal tool %s: %w", tool.Name, err)
		}
		targetFile := filepath.Join(outDir, tool.Name+".json")
		if err := os.WriteFile(targetFile, append(data, '\n'), 0644); err != nil {
			return 0, fmt.Errorf("failed to write schema file %s: %w", targetFile, err)
		}
	}
	return len(tools), nil
}
