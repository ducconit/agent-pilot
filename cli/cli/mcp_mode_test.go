package cli

import (
	"strings"
	"testing"

	"github.com/ducconit/agent-pilot/cli/config"
	"github.com/ducconit/agent-pilot/cli/mcp"
)

func TestResolveMCPMode(t *testing.T) {
	tests := []struct {
		name    string
		envMode string
		args    []string
		want    mcp.Mode
		wantErr string
	}{
		{name: "default code", args: nil, want: mcp.ModeCode},
		{name: "explicit classic flag", args: []string{"--mode", "classic"}, want: mcp.ModeClassic},
		{name: "explicit code flag", args: []string{"--mode", "code"}, want: mcp.ModeCode},
		{name: "equals syntax classic", args: []string{"--mode=classic"}, want: mcp.ModeClassic},
		{name: "legacy single dash normalized", args: normalizeLegacyFlags([]string{"-mode", "classic"}), want: mcp.ModeClassic},
		{name: "env var classic", envMode: "classic", args: nil, want: mcp.ModeClassic},
		{name: "flag overrides env var", envMode: "classic", args: []string{"--mode", "code"}, want: mcp.ModeCode},
		{name: "invalid flag value", args: []string{"--mode", "turbo"}, wantErr: "Chế độ MCP không hợp lệ"},
		{name: "invalid env value", envMode: "turbo", args: nil, wantErr: "Chế độ MCP không hợp lệ"},
		{name: "unexpected positional arg", args: []string{"extra"}, wantErr: "Tham số không hợp lệ"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv(config.MCPModeEnvVar, tc.envMode)
			got, err := resolveMCPMode(tc.args)
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("expected error containing %q, got %v", tc.wantErr, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tc.want {
				t.Fatalf("resolveMCPMode(%v) = %q, want %q", tc.args, got, tc.want)
			}
		})
	}
}
