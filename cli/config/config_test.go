package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDefaultBridgePortEnvOverride(t *testing.T) {
	_ = SetBridgePortOverride(0)
	t.Cleanup(func() { _ = SetBridgePortOverride(0) })
	tests := []struct {
		name string
		env  string
		want int
	}{
		{"unset", "", DefaultPort},
		{"valid override", "60001", 60001},
		{"whitespace tolerated", "  60002  ", 60002},
		{"non-numeric ignored", "abc", DefaultPort},
		{"zero ignored", "0", DefaultPort},
		{"out of range ignored", "70000", DefaultPort},
		{"negative ignored", "-1", DefaultPort},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("AGENT_PILOT_PORT", tt.env)
			if got := DefaultBridgePort(); got != tt.want {
				t.Fatalf("DefaultBridgePort() with env %q = %d, want %d", tt.env, got, tt.want)
			}
		})
	}
}

func TestBridgePortOverrideTakesPrecedenceAndCanClear(t *testing.T) {
	t.Setenv("AGENT_PILOT_PORT", "60001")
	if err := SetBridgePortOverride(60002); err != nil {
		t.Fatalf("SetBridgePortOverride failed: %v", err)
	}
	if got := DefaultBridgePort(); got != 60002 {
		t.Fatalf("override = %d, want 60002", got)
	}
	if err := SetBridgePortOverride(0); err != nil {
		t.Fatalf("clearing override failed: %v", err)
	}
	if got := DefaultBridgePort(); got != 60001 {
		t.Fatalf("cleared override = %d, want environment port 60001", got)
	}
}

func TestBridgePortOverrideRejectsInvalidPort(t *testing.T) {
	for _, port := range []int{-1, 65536} {
		if err := SetBridgePortOverride(port); err == nil {
			t.Fatalf("expected port %d to be rejected", port)
		}
	}
}

func TestInstanceIDOverridePrecedenceAndClear(t *testing.T) {
	t.Setenv(InstanceIDEnvVar, "env-browser")
	SetInstanceIDOverride("")
	t.Cleanup(func() { SetInstanceIDOverride("") })

	if got := DefaultInstanceID(); got != "env-browser" {
		t.Fatalf("environment instance ID = %q, want env-browser", got)
	}
	SetInstanceIDOverride(" cli-browser ")
	if got := DefaultInstanceID(); got != "cli-browser" {
		t.Fatalf("override instance ID = %q, want cli-browser", got)
	}
	SetInstanceIDOverride("")
	if got := DefaultInstanceID(); got != "env-browser" {
		t.Fatalf("cleared instance ID = %q, want env-browser", got)
	}
}

func TestAgentIDOverridePrecedenceAndClear(t *testing.T) {
	t.Setenv(AgentIDEnvVar, "env-agent")
	SetAgentIDOverride("")
	t.Cleanup(func() { SetAgentIDOverride("") })

	if got := DefaultAgentID(); got != "env-agent" {
		t.Fatalf("environment agent ID = %q, want env-agent", got)
	}
	SetAgentIDOverride(" cli-agent ")
	if got := DefaultAgentID(); got != "cli-agent" {
		t.Fatalf("override agent ID = %q, want cli-agent", got)
	}
	SetAgentIDOverride("")
	if got := DefaultAgentID(); got != "env-agent" {
		t.Fatalf("cleared agent ID = %q, want env-agent", got)
	}
}

func TestAgentNameOverridePrecedenceAndClear(t *testing.T) {
	t.Setenv(AgentNameEnvVar, "Claude Code")
	SetAgentNameOverride("")
	t.Cleanup(func() { SetAgentNameOverride("") })

	if got := DefaultAgentName(); got != "Claude Code" {
		t.Fatalf("environment agent name = %q, want Claude Code", got)
	}
	SetAgentNameOverride(" Cursor ")
	if got := DefaultAgentName(); got != "Cursor" {
		t.Fatalf("override agent name = %q, want Cursor", got)
	}
	SetAgentNameOverride("")
	if got := DefaultAgentName(); got != "Claude Code" {
		t.Fatalf("cleared agent name = %q, want Claude Code", got)
	}
}

func TestDefaultBridgeSocketPath(t *testing.T) {
	shortHome := t.TempDir()
	longBase := filepath.Join(t.TempDir(), strings.Repeat("a", 40), strings.Repeat("b", 40), strings.Repeat("c", 20))

	tests := []struct {
		name      string
		home      string
		sockEnv   string
		transport string
		wantEmpty bool
		wantExact string
		wantHash  bool
	}{
		{"default home", shortHome, "", "", false, filepath.Join(shortHome, BridgeSocketFileName), false},
		{"explicit socket path", shortHome, "/tmp/custom-ap.sock", "", false, "/tmp/custom-ap.sock", false},
		{"disabled via socket off", shortHome, "off", "", true, "", false},
		{"disabled via socket tcp", shortHome, "tcp", "", true, "", false},
		{"disabled via socket ws", shortHome, "ws", "", true, "", false},
		{"disabled via socket none", shortHome, "none", "", true, "", false},
		{"disabled via socket false", shortHome, "false", "", true, "", false},
		{"disabled via transport ws", shortHome, "", "ws", true, "", false},
		{"disabled via transport tcp", shortHome, "", "tcp", true, "", false},
		{"long path hashes to temp dir", longBase, "", "", false, "", true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv(FeedbackHomeEnvVar, tt.home)
			t.Setenv(SocketEnvVar, tt.sockEnv)
			t.Setenv(TransportEnvVar, tt.transport)
			got := DefaultBridgeSocketPath()
			if tt.wantEmpty {
				if got != "" {
					t.Fatalf("got %q, want empty", got)
				}
				return
			}
			if tt.wantHash {
				if len(got) > 96 || !strings.HasPrefix(filepath.Base(got), "ap-") || !strings.HasSuffix(got, ".sock") {
					t.Fatalf("expected hashed socket path <=96 bytes, got %q (len=%d)", got, len(got))
				}
				if filepath.Dir(got) == filepath.Clean(os.TempDir()) && os.PathSeparator == '/' {
					t.Fatalf("expected hashed socket inside a user-private subdirectory, got world-writable dir: %q", got)
				}
				return
			}
			if tt.wantExact != "" && got != tt.wantExact {
				t.Fatalf("got %q, want %q", got, tt.wantExact)
			}
		})
	}
}

func TestShouldPreferIPC(t *testing.T) {
	shortHome := t.TempDir()
	_ = SetBridgePortOverride(0)
	t.Cleanup(func() { _ = SetBridgePortOverride(0) })

	tests := []struct {
		name      string
		sockEnv   string
		transport string
		override  int
		reqPort   int
		want      bool
	}{
		{"default port prefers ipc", "", "", 0, DefaultPort, true},
		{"zero port prefers ipc", "", "", 0, 0, true},
		{"custom requested port skips ipc", "", "", 0, 58766, false},
		{"custom port override skips ipc", "", "", 58777, 0, false},
		{"custom port override with default req skips ipc", "", "", 58777, DefaultPort, false},
		{"explicit socket overrides custom port", "/tmp/ap-test.sock", "", 58777, 58766, true},
		{"disabled via transport ws", "", "ws", 0, DefaultPort, false},
		{"disabled via socket off", "off", "", 0, DefaultPort, false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv(FeedbackHomeEnvVar, shortHome)
			t.Setenv(SocketEnvVar, tt.sockEnv)
			t.Setenv(TransportEnvVar, tt.transport)
			_ = SetBridgePortOverride(tt.override)
			if got := ShouldPreferIPC(tt.reqPort); got != tt.want {
				t.Fatalf("ShouldPreferIPC(%d) = %v, want %v", tt.reqPort, got, tt.want)
			}
		})
	}
}
