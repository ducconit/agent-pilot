// ipc.go implements the portless Unix domain socket bridge server and pooled
// HTTP-over-Unix-socket client used by Native Messaging and multi-session MCP/CLI.

package bridge

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ducconit/agent-pilot/cli/config"
)

// ErrIPCAlreadyRunning is returned by ServeUnixBridge when another live bridge
// process is already holding the exclusive lock on the target socket path.
var ErrIPCAlreadyRunning = errors.New("IPC bridge socket already running")

var activeBridgeSocket atomic.Value // stores string

func setActiveBridgeSocket(sockPath string) {
	activeBridgeSocket.Store(sockPath)
}

// ActiveBridgeSocket returns the Unix domain socket path owned by this process,
// or "" when running without an in-process IPC listener.
func ActiveBridgeSocket() string {
	if v := activeBridgeSocket.Load(); v != nil {
		if s, ok := v.(string); ok {
			return s
		}
	}
	return ""
}

// DialUnixSocket validates ownership/non-symlink status and dials a Unix domain
// socket with context support.
func DialUnixSocket(ctx context.Context, sockPath string) (net.Conn, error) {
	if err := validateUnixSocketPeer(sockPath); err != nil {
		return nil, err
	}
	var d net.Dialer
	return d.DialContext(ctx, "unix", sockPath)
}

// IPCBridgeReachable reports whether a live, user-owned bridge is accepting
// connections on the given Unix domain socket path.
func IPCBridgeReachable(sockPath string) bool {
	if sockPath == "" {
		return false
	}
	if err := validateUnixSocketPeer(sockPath); err != nil {
		return false
	}
	conn, err := net.DialTimeout("unix", sockPath, config.MasterProbeDialTimeout)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// ServeUnixBridge listens on sockPath (chmod 0600, parent dir 0700) and serves
// the standard bridge HTTP/WebSocket mux until ctx is canceled.
func ServeUnixBridge(ctx context.Context, sockPath string) error {
	return ServeUnixBridgeWithReady(ctx, sockPath, nil)
}

// ServeUnixBridgeWithReady behaves like ServeUnixBridge and sends nil on ready
// once the Unix listener is bound (or the startup error on failure). An
// exclusive OS lockfile guarantees atomic Master/Relay election with zero
// TOCTOU races or split-brain listeners.
func ServeUnixBridgeWithReady(ctx context.Context, sockPath string, ready chan<- error) error {
	if ctx == nil {
		ctx = context.Background()
	}
	notify := func(err error) {
		if ready != nil {
			select {
			case ready <- err:
			default:
			}
		}
	}
	if sockPath == "" {
		err := fmt.Errorf("empty IPC socket path")
		notify(err)
		return err
	}
	sockPath = filepath.Clean(sockPath)
	parentDir := filepath.Dir(sockPath)
	if err := os.MkdirAll(parentDir, 0700); err != nil {
		notify(err)
		return fmt.Errorf("failed to create IPC socket directory %s: %w", parentDir, err)
	}

	lockPath := sockPath + ".lock"
	lockFile, locked, lockErr := tryLockIPCFile(lockPath)
	if lockErr != nil {
		notify(lockErr)
		return fmt.Errorf("failed to acquire IPC lock %s: %w", lockPath, lockErr)
	}
	if !locked {
		notify(ErrIPCAlreadyRunning)
		return ErrIPCAlreadyRunning
	}
	defer unlockIPCFile(lockFile)

	// We hold the exclusive lock, so any pre-existing socket file is stale.
	if fi, statErr := os.Lstat(sockPath); statErr == nil {
		if fi.Mode()&os.ModeSymlink != 0 || fi.Mode()&os.ModeSocket == 0 {
			err := fmt.Errorf("refusing to remove non-socket file at %s", sockPath)
			notify(err)
			return err
		}
		if rmErr := os.Remove(sockPath); rmErr != nil && !errors.Is(rmErr, os.ErrNotExist) {
			notify(rmErr)
			return fmt.Errorf("failed to remove stale IPC socket %s: %w", sockPath, rmErr)
		}
	} else if !errors.Is(statErr, os.ErrNotExist) {
		notify(statErr)
		return fmt.Errorf("failed to stat IPC socket %s: %w", sockPath, statErr)
	}

	listener, err := net.Listen("unix", sockPath)
	if err != nil {
		notify(err)
		return fmt.Errorf("failed to listen on IPC socket %s: %w", sockPath, err)
	}
	if ul, ok := listener.(*net.UnixListener); ok {
		ul.SetUnlinkOnClose(false)
	}
	if chmodErr := os.Chmod(sockPath, 0600); chmodErr != nil {
		_ = listener.Close()
		_ = os.Remove(sockPath)
		notify(chmodErr)
		return fmt.Errorf("failed to chmod IPC socket %s: %w", sockPath, chmodErr)
	}
	boundFI, _ := os.Lstat(sockPath)

	setActiveBridgeSocket(sockPath)
	defer func() {
		setActiveBridgeSocket("")
		if boundFI != nil {
			if curFI, statErr := os.Lstat(sockPath); statErr == nil && os.SameFile(boundFI, curFI) {
				_ = os.Remove(sockPath)
			}
		} else {
			_ = os.Remove(sockPath)
		}
	}()

	server := &http.Server{
		Handler:           newBridgeMux(),
		BaseContext:       func(net.Listener) context.Context { return ctx },
		ReadHeaderTimeout: config.HTTPReadHeaderTimeout,
		ReadTimeout:       config.HTTPReadTimeout,
		WriteTimeout:      config.HTTPWriteTimeout,
		IdleTimeout:       config.HTTPIdleTimeout,
	}

	serveStopped := make(chan struct{})
	shutdownDone := make(chan struct{})
	go func() {
		defer close(shutdownDone)
		select {
		case <-ctx.Done():
			shutdownCtx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
			defer cancel()
			if err := server.Shutdown(shutdownCtx); err != nil {
				_ = server.Close()
			}
		case <-serveStopped:
			return
		}
	}()

	log.Printf("[AgentPilot Go] 🔌 Native IPC Bridge listening on unix://%s", sockPath)
	notify(nil)

	serveErr := server.Serve(listener)
	close(serveStopped)
	<-shutdownDone
	_ = listener.Close()

	if serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) && ctx.Err() == nil {
		return serveErr
	}
	return nil
}

var (
	unixClientMu    sync.Mutex
	unixClientCache = make(map[string]*http.Client)
)

func unixHTTPClient(sockPath string) *http.Client {
	clean := filepath.Clean(sockPath)
	unixClientMu.Lock()
	defer unixClientMu.Unlock()
	if c, ok := unixClientCache[clean]; ok {
		return c
	}
	if len(unixClientCache) >= 32 {
		for _, old := range unixClientCache {
			if tr, ok := old.Transport.(*http.Transport); ok {
				tr.CloseIdleConnections()
			}
		}
		clear(unixClientCache)
	}
	tr := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return DialUnixSocket(ctx, clean)
		},
		MaxIdleConns:        64,
		MaxIdleConnsPerHost: 64,
		IdleConnTimeout:     30 * time.Second,
		DisableCompression:  true,
	}
	c := &http.Client{Transport: tr}
	unixClientCache[clean] = c
	return c
}

// forwardCommandHTTP is the shared JSON-RPC POST /api relay helper used by both
// Unix IPC forwarding and localhost TCP forwarding.
func forwardCommandHTTP(parentCtx context.Context, client *http.Client, url, label, method string, params map[string]interface{}) (interface{}, error) {
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	payload := map[string]interface{}{
		"method": method,
		"params": params,
	}
	jsonBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	timeoutDuration := time.Duration(DeriveCommandTimeout(method, params, config.ForwardCommandTimeoutMs)) * time.Millisecond
	ctx, cancel := context.WithTimeout(parentCtx, timeoutDuration)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(jsonBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if key := config.BridgeAPIKey(); key != "" {
		req.Header.Set(config.APIKeyHeader, key)
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to contact Agent Pilot %s: %w", label, err)
	}
	defer func() {
		_, _ = io.CopyN(io.Discard, resp.Body, 64*1024)
		_ = resp.Body.Close()
	}()

	body, err := io.ReadAll(io.LimitReader(resp.Body, config.MaxForwardBody+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > config.MaxForwardBody {
		return nil, fmt.Errorf("bridge response exceeds maximum forwarded size (%d bytes)", config.MaxForwardBody)
	}

	var res map[string]interface{}
	if err := json.Unmarshal(body, &res); err != nil {
		return nil, fmt.Errorf("invalid response from bridge: %s", string(body))
	}
	if success, _ := res["success"].(bool); !success {
		errMsg, _ := res["error"].(string)
		if errMsg == "" {
			errMsg = "Bridge request failed"
		}
		return nil, fmt.Errorf("%s", errMsg)
	}
	return res["result"], nil
}

// fetchBridgeHealth is the shared GET /health probe helper used by both Unix
// IPC and localhost TCP metadata lookups.
func fetchBridgeHealth(client *http.Client, url string) (map[string]interface{}, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	if key := config.BridgeAPIKey(); key != "" {
		req.Header.Set(config.APIKeyHeader, key)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() {
		_, _ = io.CopyN(io.Discard, resp.Body, 64*1024)
		_ = resp.Body.Close()
	}()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("health endpoint returned HTTP %d", resp.StatusCode)
	}
	var health map[string]interface{}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&health); err != nil {
		return nil, err
	}
	return health, nil
}

// ForwardCommandToUnixServerContext relays a command over HTTP/Unix socket to
// the active Native IPC master bridge and unwraps its {success, result} envelope.
func ForwardCommandToUnixServerContext(parentCtx context.Context, method string, params map[string]interface{}, sockPath string) (interface{}, error) {
	return forwardCommandHTTP(parentCtx, unixHTTPClient(sockPath), "http://unix/api", "IPC bridge at "+sockPath, method, params)
}

// FetchUnixBridgeHealth queries GET /health on the given Unix domain socket.
func FetchUnixBridgeHealth(sockPath string) (map[string]interface{}, error) {
	return fetchBridgeHealth(unixHTTPClient(sockPath), "http://unix/health")
}
