// Package devtools runs the private runtime embedded in release binaries, with
// graceful developer-build fallback to cached unpacked runtimes or a local
// source checkout.
package devtools

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ducconit/agent-pilot/cli/version"
)

//go:embed payload
var payload embed.FS

type ExtensionRequest func(string, map[string]interface{}) (interface{}, error)
type response struct {
	result interface{}
	err    error
}

const hostEventQueueSize = 256

type Host struct {
	mu          sync.Mutex
	writeMu     sync.Mutex
	cmd         *exec.Cmd
	stdin       io.WriteCloser
	done        chan struct{}
	procCtx     context.Context
	procCancel  context.CancelFunc
	eventCh     chan map[string]interface{}
	pending     map[int64]chan response
	pingPending map[int64]chan struct{}
	sequence    atomic.Int64
	extension   ExtensionRequest
}

func NewHost(extension ExtensionRequest) *Host {
	return &Host{
		extension:   extension,
		pending:     make(map[int64]chan response),
		pingPending: make(map[int64]chan struct{}),
	}
}

func runtimeNodeBinaryName() string {
	if runtime.GOOS == "windows" {
		return "node.exe"
	}
	return "node"
}

func isValidUnpackedRuntimeDir(dir string) bool {
	if dir == "" {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, ".ready")); err != nil {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, runtimeNodeBinaryName())); err != nil {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, "devtools", "runner.mjs")); err != nil {
		return false
	}
	return true
}

func findCachedUnpackedRuntime(cacheRoot string) string {
	if strings.TrimSpace(cacheRoot) == "" {
		return ""
	}
	runtimeParent := filepath.Join(cacheRoot, "agent-pilot", "runtime")
	entries, err := os.ReadDir(runtimeParent)
	if err != nil {
		return ""
	}
	var bestDir string
	var bestMod time.Time
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		candidate := filepath.Join(runtimeParent, entry.Name())
		if !isValidUnpackedRuntimeDir(candidate) {
			continue
		}
		info, statErr := os.Stat(filepath.Join(candidate, ".ready"))
		if statErr != nil {
			continue
		}
		if bestDir == "" || info.ModTime().After(bestMod) {
			bestDir = candidate
			bestMod = info.ModTime()
		}
	}
	return bestDir
}

func isValidWorkspaceRuntimeRoot(dir string) bool {
	if dir == "" {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, "devtools", "runner.mjs")); err != nil {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, "node_modules", "lighthouse", "package.json")); err != nil {
		return false
	}
	return true
}

func resolveNodeExecutable() string {
	if envNode := strings.TrimSpace(os.Getenv("AGENT_PILOT_BUILD_NODE_BINARY")); envNode != "" {
		if info, err := os.Stat(envNode); err == nil && !info.IsDir() {
			return envNode
		}
	}
	if path, err := exec.LookPath(runtimeNodeBinaryName()); err == nil {
		return path
	}
	return ""
}

func findWorkspaceRuntimeFromSeeds(nodeBin string, seeds []string) (string, string) {
	if strings.TrimSpace(nodeBin) == "" {
		return "", ""
	}
	seen := make(map[string]bool)
	for _, seed := range seeds {
		if strings.TrimSpace(seed) == "" {
			continue
		}
		curr := filepath.Clean(seed)
		for i := 0; i < 6 && curr != "" && curr != "." && !seen[curr]; i++ {
			seen[curr] = true
			if isValidWorkspaceRuntimeRoot(curr) {
				return nodeBin, filepath.Join(curr, "devtools", "runner.mjs")
			}
			parent := filepath.Dir(curr)
			if parent == curr {
				break
			}
			curr = parent
		}
	}
	return "", ""
}

func findWorkspaceRuntime() (string, string) {
	nodeBin := resolveNodeExecutable()
	if nodeBin == "" {
		return "", ""
	}
	var seeds []string
	if envRoot := strings.TrimSpace(os.Getenv("AGENT_PILOT_ROOT")); envRoot != "" {
		seeds = append(seeds, envRoot)
	}
	if execPath, err := os.Executable(); err == nil {
		if realExec, symErr := filepath.EvalSymlinks(execPath); symErr == nil {
			seeds = append(seeds, filepath.Dir(realExec))
		}
		seeds = append(seeds, filepath.Dir(execPath))
	}
	if wd, err := os.Getwd(); err == nil {
		seeds = append(seeds, wd)
	}
	return findWorkspaceRuntimeFromSeeds(nodeBin, seeds)
}

func resolveRuntimeExec() (string, string, error) {
	directory, err := unpackRuntime()
	if err == nil {
		return filepath.Join(directory, runtimeNodeBinaryName()), filepath.Join(directory, "devtools", "runner.mjs"), nil
	}
	if cache, cacheErr := os.UserCacheDir(); cacheErr == nil {
		if cachedDir := findCachedUnpackedRuntime(cache); cachedDir != "" {
			return filepath.Join(cachedDir, runtimeNodeBinaryName()), filepath.Join(cachedDir, "devtools", "runner.mjs"), nil
		}
	}
	if nodeBin, runnerPath := findWorkspaceRuntime(); nodeBin != "" && runnerPath != "" {
		return nodeBin, runnerPath, nil
	}
	return "", "", err
}

func unpackRuntime() (string, error) {
	archive, err := payload.ReadFile("payload/runtime.zip")
	if err != nil {
		return "", fmt.Errorf("this developer build (%s) has no embedded DevTools runtime; build with 'npm ci && npm run build:cli' (and run 'agent-pilot service restart' if a background bridge server is active)", version.Full())
	}
	sum := sha256.Sum256(archive)
	cache, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	destination := filepath.Join(cache, "agent-pilot", "runtime", hex.EncodeToString(sum[:16]))
	if _, err := os.Stat(filepath.Join(destination, ".ready")); err == nil {
		return destination, nil
	}
	if err := os.MkdirAll(filepath.Dir(destination), 0700); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(filepath.Dir(destination), ".extract-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	reader, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		return "", err
	}
	for _, entry := range reader.File {
		name := filepath.FromSlash(entry.Name)
		if !filepath.IsLocal(name) || entry.Mode()&os.ModeSymlink != 0 {
			return "", fmt.Errorf("invalid runtime entry: %s", entry.Name)
		}
		target := filepath.Join(stage, name)
		if entry.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0700); err != nil {
				return "", err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return "", err
		}
		input, err := entry.Open()
		if err != nil {
			return "", err
		}
		mode := os.FileMode(0600)
		if entry.Mode()&0111 != 0 {
			mode = 0700
		}
		output, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
		if err != nil {
			input.Close()
			return "", err
		}
		_, copyErr := io.Copy(output, input)
		input.Close()
		closeErr := output.Close()
		if copyErr != nil {
			return "", copyErr
		}
		if closeErr != nil {
			return "", closeErr
		}
	}
	if err := os.WriteFile(filepath.Join(stage, ".ready"), []byte("ok"), 0600); err != nil {
		return "", err
	}
	if err := os.Rename(stage, destination); err != nil {
		if _, statErr := os.Stat(filepath.Join(destination, ".ready")); statErr != nil {
			return "", err
		}
	}
	return destination, nil
}

func (h *Host) start() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.cmd != nil {
		return nil
	}
	nodeBin, runnerPath, err := resolveRuntimeExec()
	if err != nil {
		return err
	}
	cmd := exec.Command(nodeBin, runnerPath)
	// Do not let a caller's Node preload options change our private runtime.
	for _, variable := range os.Environ() {
		if !strings.HasPrefix(variable, "NODE_OPTIONS=") && !strings.HasPrefix(variable, "NODE_PATH=") {
			cmd.Env = append(cmd.Env, variable)
		}
	}
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		stdin.Close()
		return err
	}
	if err := cmd.Start(); err != nil {
		stdin.Close()
		return err
	}
	done := make(chan struct{})
	procCtx, procCancel := context.WithCancel(context.Background())
	eventCh := make(chan map[string]interface{}, hostEventQueueSize)
	h.cmd, h.stdin, h.done = cmd, stdin, done
	h.procCtx, h.procCancel, h.eventCh = procCtx, procCancel, eventCh
	go h.drainEvents(procCtx, stdin, eventCh)
	go h.read(cmd, stdout, stdin, done, procCtx, procCancel)
	return nil
}

func (h *Host) drainEvents(ctx context.Context, targetStdin io.WriteCloser, ch <-chan map[string]interface{}) {
	for {
		select {
		case <-ctx.Done():
			return
		case message := <-ch:
			if err := h.writeTo(targetStdin, map[string]interface{}{"kind": "extensionEvent", "event": message}); err != nil {
				return
			}
		}
	}
}

func (h *Host) writeTo(targetStdin io.WriteCloser, value interface{}) error {
	h.writeMu.Lock()
	defer h.writeMu.Unlock()
	h.mu.Lock()
	active := h.stdin == targetStdin && targetStdin != nil
	h.mu.Unlock()
	if !active {
		return fmt.Errorf("DevTools runtime is not running")
	}
	return json.NewEncoder(targetStdin).Encode(value)
}

func (h *Host) write(value interface{}) error {
	h.mu.Lock()
	input := h.stdin
	h.mu.Unlock()
	if input == nil {
		return fmt.Errorf("DevTools runtime is not running")
	}
	return h.writeTo(input, value)
}

func (h *Host) read(cmd *exec.Cmd, stdout io.Reader, targetStdin io.WriteCloser, done chan struct{}, procCtx context.Context, procCancel context.CancelFunc) {
	if procCtx == nil {
		procCtx = context.Background()
	}
	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 65536), 64*1024*1024)
	for scanner.Scan() {
		var message struct {
			ID     int64                  `json:"id"`
			Kind   string                 `json:"kind"`
			Method string                 `json:"method"`
			Params map[string]interface{} `json:"params"`
			Result interface{}            `json:"result"`
			Error  string                 `json:"error"`
		}
		if json.Unmarshal(scanner.Bytes(), &message) != nil {
			continue
		}
		if message.Kind == "pong" {
			h.mu.Lock()
			if ch := h.pingPending[message.ID]; ch != nil {
				delete(h.pingPending, message.ID)
				close(ch)
			}
			h.mu.Unlock()
			continue
		}
		if message.Kind == "extensionRequest" {
			go func(id int64, method string, params map[string]interface{}) {
				if procCtx.Err() != nil {
					return
				}
				var result interface{}
				var err error
				if h.extension == nil {
					err = fmt.Errorf("extension bridge handler not configured")
				} else {
					result, err = h.extension(method, params)
				}
				if procCtx.Err() != nil {
					return
				}
				reply := map[string]interface{}{"kind": "extensionResponse", "id": id, "result": result}
				if err != nil {
					reply["error"] = err.Error()
				}
				_ = h.writeTo(targetStdin, reply)
			}(message.ID, message.Method, message.Params)
			continue
		}
		h.mu.Lock()
		channel := h.pending[message.ID]
		delete(h.pending, message.ID)
		h.mu.Unlock()
		if channel != nil {
			var err error
			if message.Error != "" {
				err = fmt.Errorf("%s", message.Error)
			}
			channel <- response{message.Result, err}
		}
	}
	scanErr := scanner.Err()
	if scanErr != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	if procCancel != nil {
		procCancel()
	}
	err := cmd.Wait()
	if scanErr != nil {
		err = fmt.Errorf("DevTools runtime read error: %w", scanErr)
	} else if err == nil {
		err = fmt.Errorf("DevTools runtime closed")
	}
	h.mu.Lock()
	if h.cmd == cmd {
		h.cmd, h.stdin = nil, nil
		h.done = nil
		h.procCtx, h.procCancel, h.eventCh = nil, nil, nil
		for id, channel := range h.pending {
			channel <- response{nil, err}
			delete(h.pending, id)
		}
		for id, ch := range h.pingPending {
			close(ch)
			delete(h.pingPending, id)
		}
	}
	h.mu.Unlock()
	close(done)
}

const hostPingTimeout = 1500 * time.Millisecond

func (h *Host) ping(timeout time.Duration) bool {
	if timeout <= 0 {
		timeout = hostPingTimeout
	}
	id := h.sequence.Add(1)
	ch := make(chan struct{})
	h.mu.Lock()
	if h.cmd == nil {
		h.mu.Unlock()
		return false
	}
	h.pingPending[id] = ch
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		delete(h.pingPending, id)
		h.mu.Unlock()
	}()
	if err := h.write(map[string]interface{}{"kind": "ping", "id": id}); err != nil {
		return false
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-ch:
		h.mu.Lock()
		alive := h.cmd != nil
		h.mu.Unlock()
		return alive
	case <-timer.C:
		return false
	}
}

// abort stops a wedged private runtime and waits until its reader has released
// all pending calls. Without this, a timed-out Lighthouse command leaves the
// line-oriented runner alive with a serialized queue, so later AX/DevTools
// calls appear to hang even though Chrome itself is healthy.
func (h *Host) abort() {
	h.mu.Lock()
	cmd, input, done, cancel := h.cmd, h.stdin, h.done, h.procCancel
	h.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	if input != nil {
		_ = input.Close()
	}
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	if done != nil {
		select {
		case <-done:
		case <-time.After(2 * time.Second):
		}
	}
}

func (h *Host) Call(method string, params map[string]interface{}, timeout time.Duration) (interface{}, error) {
	return h.CallWithContext(context.Background(), method, params, timeout)
}

func (h *Host) CallWithContext(ctx context.Context, method string, params map[string]interface{}, timeout time.Duration) (interface{}, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := h.start(); err != nil {
		return nil, err
	}
	id := h.sequence.Add(1)
	channel := make(chan response, 1)
	h.mu.Lock()
	h.pending[id] = channel
	h.mu.Unlock()
	defer func() { h.mu.Lock(); delete(h.pending, id); h.mu.Unlock() }()
	req := map[string]interface{}{"id": id, "method": method, "params": params}
	if timeout > 0 {
		req["timeoutMs"] = timeout.Milliseconds()
	}
	if err := h.write(req); err != nil {
		return nil, err
	}
	var timer *time.Timer
	var timerCh <-chan time.Time
	if timeout > 0 {
		timer = time.NewTimer(timeout)
		defer timer.Stop()
		timerCh = timer.C
	}
	select {
	case result := <-channel:
		return result.result, result.err
	case <-ctx.Done():
		_ = h.write(map[string]interface{}{"kind": "cancel", "id": id})
		if !h.ping(hostPingTimeout) {
			h.abort()
		}
		return nil, fmt.Errorf("DevTools command canceled (%s): %w", method, ctx.Err())
	case <-timerCh:
		_ = h.write(map[string]interface{}{"kind": "cancel", "id": id})
		if !h.ping(hostPingTimeout) {
			h.abort()
		}
		return nil, fmt.Errorf("DevTools command timed out: %s", method)
	}
}

func (h *Host) Event(message map[string]interface{}) {
	h.mu.Lock()
	ch := h.eventCh
	h.mu.Unlock()
	if ch == nil {
		return
	}
	select {
	case ch <- message:
	default:
	}
}

func (h *Host) Close() {
	h.mu.Lock()
	cmd, input, done, cancel := h.cmd, h.stdin, h.done, h.procCancel
	h.stdin = nil
	h.eventCh = nil
	h.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	if input != nil {
		h.writeMu.Lock()
		_ = input.Close()
		h.writeMu.Unlock()
	}
	if done != nil {
		select {
		case <-done:
		case <-time.After(500 * time.Millisecond):
			if cmd != nil && cmd.Process != nil {
				_ = cmd.Process.Kill()
			}
			select {
			case <-done:
			case <-time.After(1 * time.Second):
			}
		}
	}
}
