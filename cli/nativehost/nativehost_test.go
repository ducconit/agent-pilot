package nativehost

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
)

func TestFrameRoundTripAndLimits(t *testing.T) {
	payload := []byte(`{"type":"HANDSHAKE","ok":true}`)
	var buf bytes.Buffer
	if err := WriteFrame(&buf, payload); err != nil {
		t.Fatalf("WriteFrame failed: %v", err)
	}
	got, err := ReadFrame(&buf, 1024)
	if err != nil {
		t.Fatalf("ReadFrame failed: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("got %q, want %q", got, payload)
	}

	if err := WriteFrame(&buf, nil); err == nil {
		t.Fatal("expected empty WriteFrame to fail")
	}
	oversized := bytes.Repeat([]byte("a"), chromeMaxHostToExtBytes+1)
	if err := WriteFrame(&buf, oversized); err == nil {
		t.Fatal("expected >1MiB WriteFrame to fail")
	}

	var badBuf bytes.Buffer
	_ = WriteFrame(&badBuf, []byte(`{"small":true}`))
	if _, err := ReadFrame(&badBuf, 4); err == nil {
		t.Fatal("expected ReadFrame exceeding limit to fail")
	}
}

func TestNativeTransportChunkingLargePayload(t *testing.T) {
	var buf bytes.Buffer
	tr := NewNativeTransport(&buf)
	tr.maxSize = 4096 // small chunk limit to force multiple AP_NATIVE_CHUNK frames

	largeText := strings.Repeat("snake-canvas-việt-nam-🚀-", 600)
	original, _ := json.Marshal(map[string]interface{}{
		"id":     42,
		"result": map[string]interface{}{"data": largeText},
	})
	if err := tr.WriteText(original, 0); err != nil {
		t.Fatalf("WriteText failed: %v", err)
	}

	var chunks []struct {
		Type    string `json:"type"`
		ChunkID string `json:"chunkId"`
		Index   int    `json:"index"`
		Total   int    `json:"total"`
		Data    string `json:"data"`
	}
	for {
		frame, err := ReadFrame(&buf, 8192)
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("ReadFrame chunk failed: %v", err)
		}
		if len(frame) > 4096 {
			t.Fatalf("chunk frame exceeded maxSize: %d > 4096", len(frame))
		}
		var ch struct {
			Type    string `json:"type"`
			ChunkID string `json:"chunkId"`
			Index   int    `json:"index"`
			Total   int    `json:"total"`
			Data    string `json:"data"`
		}
		if err := json.Unmarshal(frame, &ch); err != nil {
			t.Fatalf("invalid chunk JSON: %v", err)
		}
		if ch.Type != config.NativeChunkType {
			t.Fatalf("unexpected chunk type: %q", ch.Type)
		}
		chunks = append(chunks, ch)
	}
	if len(chunks) < 2 {
		t.Fatalf("expected >=2 chunks, got %d", len(chunks))
	}
	var joined strings.Builder
	for i, ch := range chunks {
		if ch.Index != i || ch.Total != len(chunks) {
			t.Fatalf("bad chunk header at %d: %+v", i, ch)
		}
		joined.WriteString(ch.Data)
	}
	decoded, err := base64.StdEncoding.DecodeString(joined.String())
	if err != nil {
		t.Fatalf("base64 decode failed: %v", err)
	}
	if !bytes.Equal(decoded, original) {
		t.Fatalf("reassembled payload mismatch: len=%d vs %d", len(decoded), len(original))
	}
}

func TestManifestKeyMatchesCanonicalExtensionID(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "extensions", "manifest.json"))
	if err != nil {
		t.Fatalf("failed to read manifest.json: %v", err)
	}
	var m struct {
		Key         string   `json:"key"`
		Permissions []string `json:"permissions"`
	}
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("invalid manifest.json: %v", err)
	}
	id, err := DeriveExtensionIDFromPublicKey(m.Key)
	if err != nil {
		t.Fatalf("DeriveExtensionIDFromPublicKey failed: %v", err)
	}
	if id != config.CanonicalExtensionID {
		t.Fatalf("manifest key derives %q, want config.CanonicalExtensionID %q", id, config.CanonicalExtensionID)
	}
	hasPerm := false
	for _, p := range m.Permissions {
		if p == "nativeMessaging" {
			hasPerm = true
			break
		}
	}
	if !hasPerm {
		t.Fatal("manifest.json missing nativeMessaging permission")
	}
}

func TestInstallUninstallStatusInIsolatedProfile(t *testing.T) {
	tmpDir := t.TempDir()
	fakeBin := filepath.Join(tmpDir, "agent-pilot")
	if err := os.WriteFile(fakeBin, []byte("#!/bin/sh\n"), 0755); err != nil {
		t.Fatal(err)
	}
	profileDir := filepath.Join(tmpDir, "chrome-profile")
	sockPath := filepath.Join(tmpDir, "bridge.sock")
	t.Setenv(config.SocketEnvVar, sockPath)

	extraID := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	report, err := Install(InstallOptions{
		BinaryPath:   fakeBin,
		ExtensionIDs: []string{extraID, "not-valid-id"},
		UserDataDir:  profileDir,
	})
	if err != nil {
		t.Fatalf("Install failed: %v", err)
	}
	if !report.Installed || len(report.ManifestPaths) != 1 {
		t.Fatalf("unexpected install status: %+v", report)
	}
	if report.BinaryPath != fakeBin {
		t.Fatalf("BinaryPath = %q, want %q", report.BinaryPath, fakeBin)
	}
	wantOrigins := []string{
		"chrome-extension://" + config.CanonicalExtensionID + "/",
		"chrome-extension://" + extraID + "/",
	}
	for _, w := range wantOrigins {
		found := false
		for _, got := range report.AllowedOrigins {
			if got == w {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("missing allowed origin %q in %v", w, report.AllowedOrigins)
		}
	}

	removed, err := Uninstall("", profileDir)
	if err != nil {
		t.Fatalf("Uninstall failed: %v", err)
	}
	if len(removed) != 1 {
		t.Fatalf("expected 1 removed manifest, got %v", removed)
	}
	after := Status("", profileDir)
	if after.Installed {
		t.Fatalf("expected Installed=false after uninstall, got %+v", after)
	}
}

func startFakeHost(t *testing.T, sockPath, extTag string) (cancel context.CancelFunc, done chan error, instanceIDCh chan string) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	done = make(chan error, 1)
	instanceIDCh = make(chan string, 1)

	go func() {
		done <- Run(ctx, inR, outW, "chrome-extension://"+config.CanonicalExtensionID+"/")
	}()

	// Fake extension loop: send HANDSHAKE and echo replies.
	go func() {
		defer inW.Close()
		hs, _ := json.Marshal(map[string]interface{}{
			"type": "HANDSHAKE",
			"details": map[string]interface{}{
				"browser":          "Google Chrome",
				"extensionVersion": "1.7.0",
				"tag":              extTag,
			},
		})
		if err := WriteFrame(inW, hs); err != nil {
			return
		}
		for {
			raw, err := ReadFrame(outR, config.NativeMaxReadBytes)
			if err != nil {
				return
			}
			var msg map[string]interface{}
			if json.Unmarshal(raw, &msg) != nil {
				continue
			}
			if msg["type"] == "HANDSHAKE_ACK" {
				if id, ok := msg["instanceId"].(string); ok {
					select {
					case instanceIDCh <- id:
					default:
					}
				}
				continue
			}
			if id, hasID := msg["id"]; hasID {
				reply, _ := json.Marshal(map[string]interface{}{
					"id": id,
					"result": map[string]interface{}{
						"pong":   true,
						"tag":    extTag,
						"method": msg["method"],
					},
				})
				if err := WriteFrame(inW, reply); err != nil {
					return
				}
			}
		}
	}()

	t.Cleanup(func() {
		cancel()
		_ = inW.Close()
		_ = outR.Close()
		_ = outW.Close()
	})
	return cancel, done, instanceIDCh
}

func waitForIPCClients(t *testing.T, sockPath string, want int) {
	t.Helper()
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		if h, err := bridge.FetchUnixBridgeHealth(sockPath); err == nil {
			if cnt, ok := h["clientCount"].(float64); ok && int(cnt) >= want {
				return
			}
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %d IPC client(s) on %s", want, sockPath)
}

func TestNativeHostMasterConcurrentClientsAndRelayFailover(t *testing.T) {
	sockPath := filepath.Join(t.TempDir(), "bridge.sock")
	t.Setenv(config.SocketEnvVar, sockPath)

	// Start Master host (#1).
	cancel1, done1, _ := startFakeHost(t, sockPath, "master-ext")
	waitForIPCClients(t, sockPath, 1)

	// Verify socket permissions are 0600 (user-private) on POSIX systems.
	fi, err := os.Stat(sockPath)
	if err != nil {
		t.Fatalf("stat socket failed: %v", err)
	}
	if runtime.GOOS != "windows" {
		if perm := fi.Mode().Perm(); perm != 0600 {
			t.Fatalf("socket mode = %o, want 0600", perm)
		}
	}

	// Verify 5 concurrent agent calls multiplex cleanly through the Master socket.
	var wg sync.WaitGroup
	errs := make(chan error, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			res, callErr := bridge.ForwardCommandToUnixServerContext(
				context.Background(),
				"native.echo",
				map[string]interface{}{"agentId": fmt.Sprintf("agent-%d", idx)},
				sockPath,
			)
			if callErr != nil {
				errs <- fmt.Errorf("agent-%d failed: %w", idx, callErr)
				return
			}
			m, _ := res.(map[string]interface{})
			if m == nil || m["pong"] != true || m["tag"] != "master-ext" {
				errs <- fmt.Errorf("agent-%d unexpected result: %#v", idx, res)
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}

	// Start secondary Chrome profile host (#2) -> enters Relay mode.
	cancel2, done2, _ := startFakeHost(t, sockPath, "relay-ext")
	defer cancel2()
	waitForIPCClients(t, sockPath, 2)

	// Kill Master (#1) -> Relay (#2) must automatically promote to Master on sockPath!
	cancel1()
	<-done1

	// Give relay host a brief moment to win promotion and re-register its extension.
	deadline := time.Now().Add(4 * time.Second)
	var promotedRes interface{}
	for time.Now().Before(deadline) {
		res, callErr := bridge.ForwardCommandToUnixServerContext(context.Background(), "native.echo", map[string]interface{}{}, sockPath)
		if callErr == nil {
			if m, ok := res.(map[string]interface{}); ok && m["tag"] == "relay-ext" {
				promotedRes = res
				break
			}
		}
		time.Sleep(40 * time.Millisecond)
	}
	if promotedRes == nil {
		t.Fatal("relay host did not promote to Master and serve requests after primary host exited")
	}

	cancel2()
	<-done2
}
