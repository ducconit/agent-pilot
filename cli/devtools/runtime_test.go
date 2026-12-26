package devtools

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFindCachedUnpackedRuntimeSelectsNewestReadyDir(t *testing.T) {
	cacheRoot := t.TempDir()
	runtimeParent := filepath.Join(cacheRoot, "agent-pilot", "runtime")

	olderDir := filepath.Join(runtimeParent, "aaaa1111")
	newerDir := filepath.Join(runtimeParent, "bbbb2222")
	incompleteDir := filepath.Join(runtimeParent, "cccc3333")

	for _, dir := range []string{olderDir, newerDir, incompleteDir} {
		if err := os.MkdirAll(filepath.Join(dir, "devtools"), 0700); err != nil {
			t.Fatalf("mkdir %s: %v", dir, err)
		}
		if err := os.WriteFile(filepath.Join(dir, runtimeNodeBinaryName()), []byte("node"), 0700); err != nil {
			t.Fatalf("write node: %v", err)
		}
		if err := os.WriteFile(filepath.Join(dir, "devtools", "runner.mjs"), []byte("export {}"), 0600); err != nil {
			t.Fatalf("write runner.mjs: %v", err)
		}
	}

	readyOld := filepath.Join(olderDir, ".ready")
	readyNew := filepath.Join(newerDir, ".ready")
	if err := os.WriteFile(readyOld, []byte("ok"), 0600); err != nil {
		t.Fatalf("write old .ready: %v", err)
	}
	if err := os.WriteFile(readyNew, []byte("ok"), 0600); err != nil {
		t.Fatalf("write new .ready: %v", err)
	}

	past := time.Now().Add(-10 * time.Minute)
	if err := os.Chtimes(readyOld, past, past); err != nil {
		t.Fatalf("chtimes old .ready: %v", err)
	}

	selected := findCachedUnpackedRuntime(cacheRoot)
	if selected != newerDir {
		t.Fatalf("expected newest cached runtime %q, got %q", newerDir, selected)
	}
}

func TestFindWorkspaceRuntimeFromSeedsWalksUpToCheckoutRoot(t *testing.T) {
	repoRoot := t.TempDir()
	if err := os.MkdirAll(filepath.Join(repoRoot, "devtools"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(repoRoot, "node_modules", "lighthouse"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(repoRoot, "cli", "cmd", "agent-pilot"), 0755); err != nil {
		t.Fatal(err)
	}
	runnerFile := filepath.Join(repoRoot, "devtools", "runner.mjs")
	if err := os.WriteFile(runnerFile, []byte("// runner"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repoRoot, "node_modules", "lighthouse", "package.json"), []byte(`{"version":"13.5.0"}`), 0644); err != nil {
		t.Fatal(err)
	}

	nodeBin, resolvedRunner := findWorkspaceRuntimeFromSeeds("/usr/bin/node", []string{filepath.Join(repoRoot, "cli", "cmd", "agent-pilot")})
	if nodeBin != "/usr/bin/node" {
		t.Fatalf("expected nodeBin /usr/bin/node, got %q", nodeBin)
	}
	if resolvedRunner != runnerFile {
		t.Fatalf("expected runner %q, got %q", runnerFile, resolvedRunner)
	}
}

func TestUnpackRuntimeErrorIncludesVersionAndRemediation(t *testing.T) {
	_, err := unpackRuntime()
	if err == nil {
		// When runtime.zip is embedded during release/packaged builds, unpackRuntime succeeds.
		return
	}
	msg := err.Error()
	if !strings.Contains(msg, "npm ci && npm run build:cli") || !strings.Contains(msg, "agent-pilot service restart") {
		t.Fatalf("expected actionable build + restart guidance in error, got: %s", msg)
	}
}

func startFakeNodeHost(t *testing.T, script string) *Host {
	t.Helper()
	nodeBin := resolveNodeExecutable()
	if nodeBin == "" {
		t.Skip("node binary not available")
	}
	scriptPath := filepath.Join(t.TempDir(), "fake_runner.mjs")
	if err := os.WriteFile(scriptPath, []byte(script), 0600); err != nil {
		t.Fatalf("write fake runner: %v", err)
	}
	h := NewHost(nil)
	cmd := exec.Command(nodeBin, scriptPath)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatalf("start fake node runner: %v", err)
	}
	done := make(chan struct{})
	procCtx, procCancel := context.WithCancel(context.Background())
	eventCh := make(chan map[string]interface{}, hostEventQueueSize)
	h.cmd, h.stdin, h.done = cmd, stdin, done
	h.procCtx, h.procCancel, h.eventCh = procCtx, procCancel, eventCh
	go h.drainEvents(procCtx, stdin, eventCh)
	go h.read(cmd, stdout, stdin, done, procCtx, procCancel)
	t.Cleanup(func() {
		h.abort()
	})
	return h
}

func TestHostCallWithContextCancelKeepsHealthyProcessAlive(t *testing.T) {
	script := `
import readline from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const active = new Map();
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.kind === "ping") { send({ kind: "pong", id: msg.id }); return; }
  if (msg.kind === "cancel") {
    const t = active.get(msg.id);
    if (t) { clearTimeout(t); active.delete(msg.id); }
    send({ id: msg.id, error: "canceled" });
    return;
  }
  if (msg.method === "slow") {
    const t = setTimeout(() => send({ id: msg.id, result: { pid: process.pid } }), 10000);
    active.set(msg.id, t);
    return;
  }
  send({ id: msg.id, result: { pid: process.pid, ok: true } });
});
`
	h := startFakeNodeHost(t, script)
	res1, err := h.CallWithContext(context.Background(), "fast", nil, 2*time.Second)
	if err != nil {
		t.Fatalf("initial fast call failed: %v", err)
	}
	pid1 := res1.(map[string]interface{})["pid"].(float64)

	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err := h.CallWithContext(ctx, "slow", nil, 5*time.Second); err == nil || !strings.Contains(err.Error(), "canceled") {
		t.Fatalf("expected canceled error, got: %v", err)
	}

	res2, err := h.CallWithContext(context.Background(), "fast", nil, 2*time.Second)
	if err != nil {
		t.Fatalf("follow-up fast call failed: %v", err)
	}
	pid2 := res2.(map[string]interface{})["pid"].(float64)
	if pid1 != pid2 {
		t.Fatalf("expected shared node process to stay alive on healthy cancel (pid %v -> %v)", pid1, pid2)
	}
}

func TestHostCallWithContextAbortsWedgedProcessOnPingTimeout(t *testing.T) {
	script := `
import readline from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  // Deliberately ignore ping and slow calls to simulate a wedged event loop
  if (msg.kind === "ping" || msg.kind === "cancel" || msg.method === "wedged") return;
  send({ id: msg.id, result: { ok: true } });
});
`
	h := startFakeNodeHost(t, script)
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()
	if _, err := h.CallWithContext(ctx, "wedged", nil, 5*time.Second); err == nil {
		t.Fatal("expected error for wedged call")
	}
	h.mu.Lock()
	stillRunning := h.cmd != nil
	h.mu.Unlock()
	if stillRunning {
		t.Fatal("expected wedged process ignoring ping to be aborted")
	}
}

func TestHostCallWithZeroTimeoutAndNonBlockingEvent(t *testing.T) {
	script := `
import readline from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.kind === "extensionEvent") return;
  if (msg.method === "delayed") {
    setTimeout(() => send({ id: msg.id, result: { ok: true } }), 50);
  }
});
`
	h := startFakeNodeHost(t, script)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if _, err := h.CallWithContext(ctx, "delayed", nil, 0); err != nil {
		t.Fatalf("expected timeout=0 to wait on ctx rather than fail immediately, got: %v", err)
	}

	// Overflow event channel without blocking.
	done := make(chan struct{})
	go func() {
		for i := 0; i < hostEventQueueSize*2; i++ {
			h.Event(map[string]interface{}{"seq": i})
		}
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(1 * time.Second):
		t.Fatal("Host.Event blocked under burst load")
	}
	h.Close()
	h.mu.Lock()
	closed := h.cmd == nil
	h.mu.Unlock()
	if !closed {
		t.Fatal("expected Host.Close to stop process")
	}
}
