// mcp.go implements the Model Context Protocol stdio server: the JSON-RPC
// request/response types, the read loop, request dispatch, response writing and
// schema export.
//
// The tool registry lives in mcp_tools.go (pure data) and the per-tool bridge
// translation in mcp_dispatch.go.
//
// Concurrency: the request loop reads one line at a time but hands each request
// to its own goroutine (see RunMCPServer), so handlers run concurrently and
// responses may be written out of order. That is valid JSON-RPC: clients
// correlate replies by the id echoed back on every response, not by ordering.
// sendMCPResponse serialises writes with mcpWriteMu so interleaved responses
// never corrupt a line.

package mcp

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
	"github.com/ducconit/agent-pilot/cli/nativehost"
	"github.com/ducconit/agent-pilot/cli/version"
)

// mcpWriteMu serialises stdout writes so concurrent handlers do not interleave
// partial JSON-RPC lines.
var mcpWriteMu sync.Mutex
var mcpBridgePort atomic.Int64
var mcpMode atomic.Int32 // 0 = code (default), 1 = classic

// Mode selects the tool surface exposed by the MCP stdio server.
type Mode string

const (
	ModeClassic Mode = "classic"
	ModeCode    Mode = "code"
)

// ServerOptions configures the MCP stdio server process.
type ServerOptions struct {
	Port int
	Mode Mode
}

// ParseMode parses an MCP server mode string ("" defaults to ModeCode).
func ParseMode(raw string) (Mode, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", string(ModeCode):
		return ModeCode, nil
	case string(ModeClassic):
		return ModeClassic, nil
	default:
		return "", fmt.Errorf("invalid MCP mode %q (supported: code, classic)", raw)
	}
}

// SetMode switches the active MCP tool surface for this process.
func SetMode(mode Mode) {
	if mode == ModeClassic {
		mcpMode.Store(1)
		return
	}
	mcpMode.Store(0)
}

// CurrentMode returns the active MCP tool surface for this process.
func CurrentMode() Mode {
	if mcpMode.Load() == 1 {
		return ModeClassic
	}
	return ModeCode
}

func activeTools() []ToolInfo {
	if CurrentMode() == ModeCode {
		return codeModeTools
	}
	return mcpTools
}

type JSONRPCRequest struct {
	JSONRPC string                 `json:"jsonrpc"`
	ID      interface{}            `json:"id,omitempty"`
	Method  string                 `json:"method"`
	Params  map[string]interface{} `json:"params,omitempty"`
}

type JSONRPCResponse struct {
	JSONRPC string      `json:"jsonrpc"`
	ID      interface{} `json:"id,omitempty"`
	Result  interface{} `json:"result,omitempty"`
	Error   interface{} `json:"error,omitempty"`
}

// SetBridgePort selects the bridge used by this MCP process. A single MCP
// process owns one bridge target, which prevents an already-initialized
// connector from silently falling back to the default 58765 server.
func SetBridgePort(port int) {
	if port <= 0 {
		port = config.DefaultBridgePort()
	}
	mcpBridgePort.Store(int64(port))
}

func BridgePort() int {
	if port := int(mcpBridgePort.Load()); port > 0 {
		return port
	}
	return config.DefaultBridgePort()
}

func RunMCPServer(ports ...int) {
	port := config.DefaultBridgePort()
	if len(ports) > 0 && ports[0] > 0 {
		port = ports[0]
	}
	RunMCPServerWithOptions(ServerOptions{Port: port})
}

func RunMCPServerWithOptions(opts ServerOptions) {
	port := opts.Port
	if port <= 0 {
		port = config.DefaultBridgePort()
	}
	mode := opts.Mode
	if mode == "" {
		parsed, err := ParseMode(config.DefaultMCPMode())
		if err != nil {
			log.Printf("[MCP] %v; falling back to %q", err, ModeCode)
			parsed = ModeCode
		}
		mode = parsed
	}
	SetBridgePort(port)
	SetMode(mode)
	// Automatically ensure an embedded TCP bridge is listening only when no
	// portless Native IPC host is active/installed and no TCP master already owns
	// the selected port. Keeping TCP dormant under Native Messaging gives users
	// zero-port, zero-systemd multi-session operation.
	preferIPC := config.ShouldPreferIPC(port)
	ipcReady := preferIPC && !bridge.AuthEnabled() && (bridge.IPCBridgeReachable(config.DefaultBridgeSocketPath()) || nativehost.IsInstalled())
	if !ipcReady && !bridge.BridgeReachable(port) {
		go func() {
			if err := bridge.StartBridgeServer(port); err != nil {
				log.Printf("[MCP] Embedded bridge server error: %v", err)
			}
		}()
	}

	reader := bufio.NewReaderSize(os.Stdin, 64*1024)
	var wg sync.WaitGroup
	sem := make(chan struct{}, 64)

	for {
		line, dropped, err := readMCPLine(reader)
		if err != nil {
			if err == io.EOF {
				break
			}
			log.Printf("[MCP] Read error: %v", err)
			break
		}
		if dropped {
			log.Printf("[MCP] Dropped oversized JSON-RPC message (max %d bytes)", config.MaxMCPLineBytes)
			continue
		}

		trimmed := bytes.TrimSpace(line)
		if len(trimmed) == 0 {
			continue
		}

		var req JSONRPCRequest
		if err := json.Unmarshal(trimmed, &req); err != nil {
			var idHolder struct {
				ID interface{} `json:"id"`
			}
			_ = json.Unmarshal(trimmed, &idHolder)
			sendMCPResponse(idHolder.ID, nil, map[string]interface{}{
				"code":    -32700,
				"message": "Parse error: invalid JSON",
			})
			continue
		}

		if req.JSONRPC != "" && req.JSONRPC != "2.0" {
			if req.ID != nil {
				sendMCPResponse(req.ID, nil, map[string]interface{}{
					"code":    -32600,
					"message": `Invalid Request: jsonrpc must be "2.0"`,
				})
			}
			continue
		}

		// Dispatch each request on its own bounded goroutine so a slow tool call
		// (e.g. a long batch) never blocks subsequent requests. Track with wg so
		// piped EOF waits for in-flight responses before process exit.
		reqCopy := req
		sem <- struct{}{}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			handleMCPRequest(&reqCopy)
		}()
	}
	wg.Wait()
}

// readMCPLine reads one newline-delimited JSON-RPC message, capping the size.
// Returns (line, dropped, err); dropped is true when the message exceeded config.MaxMCPLineBytes.
func readMCPLine(reader *bufio.Reader) ([]byte, bool, error) {
	var buf []byte
	overlong := false
	for {
		chunk, err := reader.ReadSlice('\n')
		if !overlong {
			buf = append(buf, chunk...)
			if len(buf) > config.MaxMCPLineBytes {
				overlong = true
				buf = nil
			}
		}
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil {
			if len(buf) > 0 && !overlong {
				return buf, false, nil
			}
			return nil, overlong, err
		}
		if overlong {
			return nil, true, nil
		}
		return buf, false, nil
	}
}

var (
	underlyingToolIndexOnce sync.Once
	underlyingToolByName    map[string]*ToolInfo
	underlyingToolRequired  map[string][]string
)

func initUnderlyingToolIndex() {
	underlyingToolIndexOnce.Do(func() {
		byName := make(map[string]*ToolInfo, len(mcpTools))
		required := make(map[string][]string, len(mcpTools))
		for i := range mcpTools {
			t := &mcpTools[i]
			byName[t.Name] = t
			switch r := t.InputSchema["required"].(type) {
			case []string:
				required[t.Name] = r
			case []interface{}:
				var req []string
				for _, item := range r {
					if s, ok := item.(string); ok {
						req = append(req, s)
					}
				}
				required[t.Name] = req
			}
		}
		underlyingToolByName = byName
		underlyingToolRequired = required
	})
}

func findToolIn(list []ToolInfo, name string) *ToolInfo {
	for i := range list {
		if list[i].Name == name {
			return &list[i]
		}
	}
	return nil
}

func findTool(name string) *ToolInfo {
	if CurrentMode() != ModeCode {
		initUnderlyingToolIndex()
		return underlyingToolByName[name]
	}
	return findToolIn(activeTools(), name)
}

func findUnderlyingTool(name string) *ToolInfo {
	initUnderlyingToolIndex()
	return underlyingToolByName[name]
}

func validateArgsAgainstTool(tool *ToolInfo, name string, args map[string]interface{}) error {
	if tool == nil {
		return fmt.Errorf("unknown tool: %s", name)
	}
	initUnderlyingToolIndex()
	var required []string
	if underlyingToolByName[name] == tool {
		required = underlyingToolRequired[name]
	} else {
		switch r := tool.InputSchema["required"].(type) {
		case []string:
			required = r
		case []interface{}:
			for _, item := range r {
				if s, ok := item.(string); ok {
					required = append(required, s)
				}
			}
		}
	}
	for _, key := range required {
		if _, present := args[key]; !present {
			return fmt.Errorf("missing required parameter %q for tool %q", key, name)
		}
	}
	return nil
}

func validateToolArguments(name string, args map[string]interface{}) error {
	return validateArgsAgainstTool(findTool(name), name, args)
}

func validateUnderlyingToolArguments(name string, args map[string]interface{}) error {
	return validateArgsAgainstTool(findUnderlyingTool(name), name, args)
}

func handleMCPRequest(req *JSONRPCRequest) {
	// Notifications must never receive a response
	if req.ID == nil && strings.HasPrefix(req.Method, "notifications/") {
		return
	}

	switch req.Method {
	case "initialize":
		if clientInfo, ok := req.Params["clientInfo"].(map[string]interface{}); ok {
			if name, ok := clientInfo["name"].(string); ok && strings.TrimSpace(name) != "" {
				SetSessionAgentName(name)
			}
		}
		sendMCPResponse(req.ID, map[string]interface{}{
			"protocolVersion": "2024-11-05",
			"serverInfo": map[string]interface{}{
				"name":    "agent-pilot",
				"version": version.Raw(),
			},
			"capabilities": map[string]interface{}{
				"tools": map[string]interface{}{},
			},
			"_meta": bridge.BridgeMetadata(mcpSessionInstance(), BridgePort()),
		}, nil)

	case "notifications/initialized":
		// No response needed for notification

	case "tools/list":
		sendMCPResponse(req.ID, map[string]interface{}{
			"tools": activeTools(),
			"_meta": bridge.BridgeMetadata(mcpSessionInstance(), BridgePort()),
		}, nil)

	case "tools/call":
		toolName, _ := req.Params["name"].(string)
		args, _ := req.Params["arguments"].(map[string]interface{})
		if args == nil {
			args = make(map[string]interface{})
		}

		if err := validateToolArguments(toolName, args); err != nil {
			sendMCPResponse(req.ID, map[string]interface{}{
				"content": []map[string]interface{}{
					{
						"type": "text",
						"text": fmt.Sprintf("Error: %v", err),
					},
				},
				"isError": true,
				"_meta":   bridge.BridgeMetadata(mcpSessionInstance(), BridgePort()),
			}, nil)
			return
		}

		var resText string
		var isErr bool
		if CurrentMode() == ModeCode {
			switch toolName {
			case "pilot_search":
				resText, isErr = executePilotSearch(args)
			case "pilot_execute":
				resText, isErr = executePilotCode(args)
			default:
				resText = fmt.Sprintf("Error: unknown tool: %s", toolName)
				isErr = true
			}
		} else {
			resText, isErr = executeToolCall(toolName, args)
		}
		sendMCPResponse(req.ID, map[string]interface{}{
			"content": []map[string]interface{}{
				{
					"type": "text",
					"text": resText,
				},
			},
			"isError": isErr,
			"_meta":   bridge.BridgeMetadata(mcpSessionInstance(), BridgePort()),
		}, nil)

	default:
		if req.ID == nil {
			// Unknown notification: ignore silently
			return
		}
		sendMCPResponse(req.ID, nil, map[string]interface{}{
			"code":    -32601,
			"message": fmt.Sprintf("Method not found: %s", req.Method),
		})
	}
}

func sendMCPResponse(id interface{}, result interface{}, rpcErr interface{}) {
	resp := JSONRPCResponse{
		JSONRPC: "2.0",
		ID:      id,
		Result:  result,
		Error:   rpcErr,
	}
	data, err := json.Marshal(resp)
	if err != nil {
		log.Printf("[MCP] Failed to marshal JSON-RPC response: %v", err)
		return
	}
	data = append(data, '\n')
	mcpWriteMu.Lock()
	defer mcpWriteMu.Unlock()
	if _, err := os.Stdout.Write(data); err != nil {
		log.Printf("[MCP] Failed to write JSON-RPC response: %v", err)
		return
	}
}
