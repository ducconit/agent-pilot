// host.go runs the Chrome Native Messaging host loop with automatic Master/Relay
// election over the shared Unix domain socket:
//   - The first Chrome profile binds bridge.sock as Master and serves all MCP/CLI
//     sessions + secondary Chrome profiles.
//   - Additional Chrome profiles connect to bridge.sock/ws as Relay clients and
//     automatically promote themselves to Master if the previous Master exits.

package nativehost

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
	"github.com/ducconit/agent-pilot/cli/version"
	"github.com/gorilla/websocket"
)

func resolveHostSocketPath() string {
	if sp := config.DefaultBridgeSocketPath(); sp != "" {
		return sp
	}
	// Even if AGENT_PILOT_TRANSPORT=ws was set in a shell, a Chrome-spawned
	// native host must still bind the canonical <=96-byte socket path.
	return config.CanonicalBridgeSocketPath()
}

func normalizeReadErr(err error) error {
	if err == nil || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, context.Canceled) {
		return nil
	}
	return err
}

// Run executes the native messaging host reading length-prefixed JSON frames
// from in and writing replies to out until Chrome closes stdin or ctx cancels.
func Run(ctx context.Context, in io.Reader, out io.Writer, callerOrigin string) error {
	if ctx == nil {
		ctx = context.Background()
	}
	sockPath := resolveHostSocketPath()
	transport := NewNativeTransport(out)
	defer transport.Close()

	// Single reader goroutine feeding frames into whichever role (Master or Relay)
	// is currently active so promoting from Relay->Master never loses stdin bytes.
	frames := make(chan []byte, 64)
	readErrCh := make(chan error, 1)
	go func() {
		defer close(frames)
		for {
			raw, err := ReadFrame(in, config.NativeMaxReadBytes)
			if err != nil {
				readErrCh <- err
				return
			}
			select {
			case frames <- raw:
			case <-ctx.Done():
				readErrCh <- ctx.Err()
				return
			}
		}
	}()

	var lastHandshake []byte
	relayBackoff := 100 * time.Millisecond
	const maxRelayBackoff = 2 * time.Second
	defer bridge.CloseDevtoolsHost()

	for {
		if ctx.Err() != nil || transport.IsClosed() {
			return nil
		}

		// Try to become Master on sockPath (atomic OS lockfile).
		masterCtx, cancelMaster := context.WithCancel(ctx)
		ready := make(chan error, 1)
		serveDone := make(chan error, 1)
		go func() {
			defer close(serveDone)
			serveDone <- bridge.ServeUnixBridgeWithReady(masterCtx, sockPath, ready)
		}()

		var readyErr error
		select {
		case readyErr = <-ready:
		case <-ctx.Done():
			cancelMaster()
			<-serveDone
			return nil
		}

		if readyErr == nil {
			err := runMasterLoop(ctx, cancelMaster, serveDone, transport, sockPath, callerOrigin, frames, readErrCh, &lastHandshake)
			cancelMaster()
			<-serveDone
			return err
		}

		cancelMaster()
		<-serveDone

		if !errors.Is(readyErr, bridge.ErrIPCAlreadyRunning) {
			return fmt.Errorf("native host failed to bind IPC socket %s: %w", sockPath, readyErr)
		}

		// Another Chrome profile already owns sockPath -> connect as Relay.
		connected, relayErr := runRelayLoop(ctx, transport, sockPath, callerOrigin, frames, readErrCh, &lastHandshake)
		if relayErr == nil || transport.IsClosed() || ctx.Err() != nil {
			return relayErr
		}
		if connected {
			relayBackoff = 100 * time.Millisecond
		}
		log.Printf("[NativeHost] Relay disconnected (%v); retrying/promoting on %s in %v", relayErr, sockPath, relayBackoff)
		select {
		case <-time.After(relayBackoff):
		case <-ctx.Done():
			return nil
		}
		if !connected {
			relayBackoff = min(relayBackoff*2, maxRelayBackoff)
		}
	}
}

func drainFrames(frames <-chan []byte, handle func([]byte)) {
	for {
		select {
		case raw, ok := <-frames:
			if !ok {
				return
			}
			handle(raw)
		default:
			return
		}
	}
}

func runMasterLoop(
	ctx context.Context,
	cancelMaster context.CancelFunc,
	serveDone <-chan error,
	transport *NativeTransport,
	sockPath string,
	callerOrigin string,
	frames <-chan []byte,
	readErrCh <-chan error,
	lastHandshake *[]byte,
) error {
	details := map[string]interface{}{
		"nativeOrigin": callerOrigin,
		"bridgeSocket": sockPath,
	}
	client, cleanup := bridge.RegisterClientSession(transport, "native", "native://"+callerOrigin, details)
	defer cleanup()

	if err := transport.WriteJSON(map[string]interface{}{
		"type":       "HANDSHAKE_ACK",
		"transport":  "native",
		"role":       "master",
		"socketPath": sockPath,
		"version":    version.Raw(),
		"instanceId": client.ID,
	}); err != nil {
		cancelMaster()
		return nil
	}

	if len(*lastHandshake) > 0 {
		bridge.HandleClientFrame(client, *lastHandshake)
	}

	for {
		select {
		case raw, ok := <-frames:
			if !ok {
				cancelMaster()
				return nil
			}
			captureHandshake(raw, lastHandshake)
			bridge.HandleClientFrame(client, raw)
		case err := <-serveDone:
			if err != nil && ctx.Err() == nil {
				return err
			}
			return nil
		case readErr := <-readErrCh:
			drainFrames(frames, func(raw []byte) {
				captureHandshake(raw, lastHandshake)
				bridge.HandleClientFrame(client, raw)
			})
			cancelMaster()
			return normalizeReadErr(readErr)
		case <-ctx.Done():
			cancelMaster()
			return nil
		}
	}
}

func injectAuthIntoHandshake(raw []byte) []byte {
	key := config.BridgeAPIKey()
	if key == "" {
		return raw
	}
	var msg map[string]interface{}
	if json.Unmarshal(raw, &msg) != nil || msg["type"] != "HANDSHAKE" {
		return raw
	}
	if _, has := msg["apiKey"]; !has {
		msg["apiKey"] = key
		if updated, err := json.Marshal(msg); err == nil {
			return updated
		}
	}
	return raw
}

func runRelayLoop(
	ctx context.Context,
	transport *NativeTransport,
	sockPath string,
	callerOrigin string,
	frames <-chan []byte,
	readErrCh <-chan error,
	lastHandshake *[]byte,
) (bool, error) {
	dialer := websocket.Dialer{
		NetDialContext: func(dialCtx context.Context, _, _ string) (net.Conn, error) {
			return bridge.DialUnixSocket(dialCtx, sockPath)
		},
		HandshakeTimeout: 3 * time.Second,
	}
	headers := http.Header{}
	if callerOrigin != "" && strings.HasPrefix(callerOrigin, "chrome-extension://") {
		headers.Set("Origin", callerOrigin)
	}
	conn, _, err := dialer.DialContext(ctx, "ws://unix/ws", headers)
	if err != nil {
		return false, fmt.Errorf("failed to dial master IPC socket: %w", err)
	}
	defer conn.Close()
	conn.SetReadLimit(config.NativeMaxReadBytes)

	var wsWriteMu sync.Mutex
	writeWS := func(raw []byte) error {
		wsWriteMu.Lock()
		defer wsWriteMu.Unlock()
		_ = conn.SetWriteDeadline(time.Now().Add(config.WSWriteControlTimeout))
		return conn.WriteMessage(websocket.TextMessage, injectAuthIntoHandshake(raw))
	}

	if len(*lastHandshake) > 0 {
		if err := writeWS(*lastHandshake); err != nil {
			return false, err
		}
	} else if bridge.AuthEnabled() {
		// Wait briefly for the extension's first HANDSHAKE or send auth frame immediately
		authHS, _ := json.Marshal(map[string]interface{}{
			"type":   "HANDSHAKE",
			"apiKey": config.BridgeAPIKey(),
		})
		if err := writeWS(authHS); err != nil {
			return false, err
		}
	}

	if err := transport.WriteJSON(map[string]interface{}{
		"type":       "HANDSHAKE_ACK",
		"transport":  "native",
		"role":       "relay",
		"socketPath": sockPath,
		"version":    version.Raw(),
	}); err != nil {
		return true, nil
	}

	wsErrCh := make(chan error, 1)
	go func() {
		for {
			_, raw, readErr := conn.ReadMessage()
			if readErr != nil {
				wsErrCh <- readErr
				return
			}
			if err := transport.WriteText(raw, 0); err != nil {
				wsErrCh <- err
				return
			}
		}
	}()

	for {
		select {
		case raw, ok := <-frames:
			if !ok {
				return true, nil
			}
			captureHandshake(raw, lastHandshake)
			if err := writeWS(raw); err != nil {
				return true, err
			}
		case err := <-wsErrCh:
			return true, err
		case readErr := <-readErrCh:
			drainFrames(frames, func(raw []byte) {
				captureHandshake(raw, lastHandshake)
				_ = writeWS(raw)
			})
			return true, normalizeReadErr(readErr)
		case <-ctx.Done():
			return true, nil
		}
	}
}

func captureHandshake(raw []byte, dst *[]byte) {
	var probe struct {
		Type string `json:"type"`
	}
	if json.Unmarshal(raw, &probe) == nil && probe.Type == "HANDSHAKE" {
		cp := make([]byte, len(raw))
		copy(cp, raw)
		*dst = cp
	}
}
