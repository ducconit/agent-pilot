// manifest.go manages Chrome Native Messaging host manifest generation,
// deterministic extension ID derivation, local unpacked extension discovery,
// and cross-platform installation/status reporting.

package nativehost

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
)

// Manifest matches Chrome's NativeMessagingHosts JSON schema.
type Manifest struct {
	Name           string   `json:"name"`
	Description    string   `json:"description"`
	Path           string   `json:"path"`
	Type           string   `json:"type"`
	AllowedOrigins []string `json:"allowed_origins"`
}

// InstallOptions controls where and how the native host manifest is written.
type InstallOptions struct {
	BinaryPath   string
	ExtensionIDs []string
	Browser      string // "", "all", "chrome", "chromium", "brave", "edge"
	UserDataDir  string // optional isolated browser profile dir
}

// StatusReport summarizes native messaging installation and live IPC state.
type StatusReport struct {
	HostName           string                 `json:"hostName"`
	CanonicalExtID     string                 `json:"canonicalExtensionId"`
	SocketPath         string                 `json:"socketPath"`
	IPCReachable       bool                   `json:"ipcReachable"`
	Installed          bool                   `json:"installed"`
	ManifestPaths      []string               `json:"manifestPaths"`
	BinaryPath         string                 `json:"binaryPath,omitempty"`
	AllowedOrigins     []string               `json:"allowedOrigins,omitempty"`
	Transport          string                 `json:"transport"`
	ExtensionConnected bool                   `json:"extensionConnected"`
	Health             map[string]interface{} `json:"health,omitempty"`
}

// DeriveExtensionIDFromPublicKey converts a Base64-encoded SPKI DER RSA public
// key into Chrome's 32-character extension ID (SHA-256[0:16] mapped a..p).
func DeriveExtensionIDFromPublicKey(base64Key string) (string, error) {
	cleaned := strings.TrimSpace(base64Key)
	if cleaned == "" {
		return "", fmt.Errorf("empty extension public key")
	}
	der, err := base64.StdEncoding.DecodeString(cleaned)
	if err != nil {
		return "", fmt.Errorf("invalid base64 public key: %w", err)
	}
	sum := sha256.Sum256(der)
	var b strings.Builder
	b.Grow(32)
	for _, byt := range sum[:16] {
		b.WriteByte('a' + (byt >> 4))
		b.WriteByte('a' + (byt & 0x0f))
	}
	return b.String(), nil
}

func isValidExtensionID(id string) bool {
	if len(id) != 32 {
		return false
	}
	for _, ch := range id {
		if ch < 'a' || ch > 'p' {
			return false
		}
	}
	return true
}

func validateBrowser(browser string) (string, error) {
	b := strings.ToLower(strings.TrimSpace(browser))
	if b == "" {
		b = "all"
	}
	switch b {
	case "all", "chrome", "chromium", "brave", "edge":
		return b, nil
	default:
		return "", fmt.Errorf("unsupported browser %q (supported: all, chrome, chromium, brave, edge)", browser)
	}
}

func normalizeExtensionIDs(extra []string) []string {
	ids := []string{config.CanonicalExtensionID}
	for _, raw := range extra {
		id := strings.TrimSpace(strings.ToLower(raw))
		if id == "" || !isValidExtensionID(id) {
			continue
		}
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	return ids
}

const maxPreferencesReadBytes = 32 * 1024 * 1024

func readPreferencesLimited(prefPath string) ([]byte, error) {
	f, err := os.Open(prefPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, maxPreferencesReadBytes+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxPreferencesReadBytes {
		return nil, fmt.Errorf("preferences file exceeds %d bytes", maxPreferencesReadBytes)
	}
	return raw, nil
}

// DiscoverLocalExtensionIDs scans Chromium-family Preferences files under homeDir
// (or strictly under explicit userDataDir when supplied) for enabled unpacked
// Agent Pilot extensions.
func DiscoverLocalExtensionIDs(homeDir string, userDataDirs ...string) []string {
	var configRoots []string
	if len(userDataDirs) > 0 && strings.TrimSpace(userDataDirs[0]) != "" {
		configRoots = []string{strings.TrimSpace(userDataDirs[0])}
	} else {
		if homeDir == "" {
			return nil
		}
		switch runtime.GOOS {
		case "linux":
			cfg := filepath.Join(homeDir, ".config")
			configRoots = []string{
				filepath.Join(cfg, "google-chrome"),
				filepath.Join(cfg, "chromium"),
				filepath.Join(cfg, "BraveSoftware", "Brave-Browser"),
				filepath.Join(cfg, "microsoft-edge"),
			}
		case "darwin":
			sup := filepath.Join(homeDir, "Library", "Application Support")
			configRoots = []string{
				filepath.Join(sup, "Google", "Chrome"),
				filepath.Join(sup, "Chromium"),
				filepath.Join(sup, "BraveSoftware", "Brave-Browser"),
				filepath.Join(sup, "Microsoft Edge"),
			}
		case "windows":
			if local := os.Getenv("LOCALAPPDATA"); local != "" {
				configRoots = []string{
					filepath.Join(local, "Google", "Chrome", "User Data"),
					filepath.Join(local, "Chromium", "User Data"),
					filepath.Join(local, "BraveSoftware", "Brave-Browser", "User Data"),
					filepath.Join(local, "Microsoft", "Edge", "User Data"),
				}
			}
		}
	}

	var found []string
	for _, root := range configRoots {
		matches, err := filepath.Glob(filepath.Join(root, "*", "Preferences"))
		if err != nil {
			continue
		}
		for _, prefPath := range matches {
			raw, err := readPreferencesLimited(prefPath)
			if err != nil {
				continue
			}
			var prefs struct {
				Extensions struct {
					Settings map[string]struct {
						Path     string `json:"path"`
						State    *int   `json:"state"`
						Location *int   `json:"location"`
						Manifest struct {
							Name string `json:"name"`
						} `json:"manifest"`
					} `json:"settings"`
				} `json:"extensions"`
			}
			if json.Unmarshal(raw, &prefs) != nil {
				continue
			}
			for id, meta := range prefs.Extensions.Settings {
				if !isValidExtensionID(id) {
					continue
				}
				// Require enabled (state == 1) and unpacked (location == 4) to avoid
				// granting arbitrary or uninstalled store extensions IPC access.
				if meta.State != nil && *meta.State != 1 {
					continue
				}
				if meta.Location != nil && *meta.Location != 4 {
					continue
				}
				pathLower := strings.ToLower(meta.Path)
				nameLower := strings.ToLower(meta.Manifest.Name)
				if strings.Contains(pathLower, "agent-pilot") || strings.Contains(nameLower, "agent pilot") {
					if !slices.Contains(found, id) {
						found = append(found, id)
					}
				}
			}
		}
	}
	return found
}

// TargetManifestPaths resolves OS-specific NativeMessagingHosts manifest file paths.
func TargetManifestPaths(browser, userDataDir string) ([]string, error) {
	fileName := config.NativeHostName + ".json"
	if strings.TrimSpace(userDataDir) != "" {
		abs, err := filepath.Abs(strings.TrimSpace(userDataDir))
		if err != nil {
			return nil, err
		}
		return []string{filepath.Join(abs, "NativeMessagingHosts", fileName)}, nil
	}

	b, err := validateBrowser(browser)
	if err != nil {
		return nil, err
	}

	homeDir, err := os.UserHomeDir()
	if err != nil {
		return nil, fmt.Errorf("cannot resolve user home dir: %w", err)
	}

	var dirs []string
	add := func(name, dir string) {
		if b == "all" || b == name {
			dirs = append(dirs, dir)
		}
	}

	switch runtime.GOOS {
	case "linux":
		cfg := filepath.Join(homeDir, ".config")
		add("chrome", filepath.Join(cfg, "google-chrome", "NativeMessagingHosts"))
		add("chromium", filepath.Join(cfg, "chromium", "NativeMessagingHosts"))
		add("brave", filepath.Join(cfg, "BraveSoftware", "Brave-Browser", "NativeMessagingHosts"))
		add("edge", filepath.Join(cfg, "microsoft-edge", "NativeMessagingHosts"))
	case "darwin":
		sup := filepath.Join(homeDir, "Library", "Application Support")
		add("chrome", filepath.Join(sup, "Google", "Chrome", "NativeMessagingHosts"))
		add("chromium", filepath.Join(sup, "Chromium", "NativeMessagingHosts"))
		add("brave", filepath.Join(sup, "BraveSoftware", "Brave-Browser", "NativeMessagingHosts"))
		add("edge", filepath.Join(sup, "Microsoft Edge", "NativeMessagingHosts"))
	case "windows":
		dirs = append(dirs, filepath.Join(config.AgentPilotHomeDir(), "native-messaging"))
	default:
		return nil, fmt.Errorf("unsupported OS for native messaging host: %s", runtime.GOOS)
	}

	out := make([]string, 0, len(dirs))
	for _, d := range dirs {
		out = append(out, filepath.Join(d, fileName))
	}
	return out, nil
}

func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("failed to create %s: %w", dir, err)
	}
	tmp, err := os.CreateTemp(dir, ".ap-nmh-*.tmp")
	if err != nil {
		return fmt.Errorf("failed to create temp file in %s: %w", dir, err)
	}
	tmpPath := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}
	if _, err := tmp.Write(data); err != nil {
		cleanup()
		return fmt.Errorf("failed to write %s: %w", path, err)
	}
	if err := tmp.Chmod(perm); err != nil {
		cleanup()
		return fmt.Errorf("failed to chmod %s: %w", path, err)
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("failed to close temp file for %s: %w", path, err)
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("failed to install %s: %w", path, err)
	}
	return nil
}

// Install writes the Native Messaging host manifest to the target browser(s).
func Install(opts InstallOptions) (StatusReport, error) {
	binPath := strings.TrimSpace(opts.BinaryPath)
	if binPath == "" {
		exe, err := os.Executable()
		if err != nil {
			return StatusReport{}, fmt.Errorf("cannot resolve executable path: %w", err)
		}
		if resolved, err := filepath.EvalSymlinks(exe); err == nil {
			exe = resolved
		}
		binPath = exe
	}
	absBin, err := filepath.Abs(binPath)
	if err != nil {
		return StatusReport{}, err
	}
	if fi, statErr := os.Stat(absBin); statErr != nil || fi.IsDir() {
		return StatusReport{}, fmt.Errorf("native host binary not found or is a directory: %s", absBin)
	}

	homeDir, _ := os.UserHomeDir()
	extIDs := append([]string(nil), opts.ExtensionIDs...)
	extIDs = append(extIDs, DiscoverLocalExtensionIDs(homeDir, opts.UserDataDir)...)
	normalizedIDs := normalizeExtensionIDs(extIDs)

	origins := make([]string, 0, len(normalizedIDs))
	for _, id := range normalizedIDs {
		origins = append(origins, fmt.Sprintf("chrome-extension://%s/", id))
	}

	manifest := Manifest{
		Name:           config.NativeHostName,
		Description:    "Agent Pilot native messaging bridge (portless multi-session IPC)",
		Path:           absBin,
		Type:           "stdio",
		AllowedOrigins: origins,
	}
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return StatusReport{}, err
	}
	data = append(data, '\n')

	paths, err := TargetManifestPaths(opts.Browser, opts.UserDataDir)
	if err != nil {
		return StatusReport{}, err
	}
	for _, p := range paths {
		if err := writeFileAtomic(p, data, 0644); err != nil {
			return StatusReport{}, err
		}
	}
	if err := registerWindowsNativeHost(paths[0], opts.Browser, opts.UserDataDir); err != nil {
		return StatusReport{}, err
	}
	return Status(opts.Browser, opts.UserDataDir), nil
}

// Uninstall removes the Native Messaging host manifest from the target browser(s).
func Uninstall(browser, userDataDir string) ([]string, error) {
	paths, err := TargetManifestPaths(browser, userDataDir)
	if err != nil {
		return nil, err
	}
	if err := unregisterWindowsNativeHost(browser, userDataDir); err != nil {
		return nil, err
	}
	// On Windows, keep the shared manifest JSON while any other browser registry
	// key still references it.
	if runtime.GOOS == "windows" && strings.TrimSpace(userDataDir) == "" && hasAnyWindowsNativeHostRegistration("all") {
		return nil, nil
	}
	var removed []string
	for _, p := range paths {
		if rmErr := os.Remove(p); rmErr == nil {
			removed = append(removed, p)
		} else if !os.IsNotExist(rmErr) {
			return removed, fmt.Errorf("failed to remove %s: %w", p, rmErr)
		}
	}
	return removed, nil
}

// IsInstalled reports whether at least one OS-default native messaging manifest
// exists (and on Windows is registered in HKCU) and points to an existing binary.
func IsInstalled() bool {
	if runtime.GOOS == "windows" && !hasAnyWindowsNativeHostRegistration("all") {
		return false
	}
	paths, err := TargetManifestPaths("all", "")
	if err != nil {
		return false
	}
	for _, p := range paths {
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		var m Manifest
		if json.Unmarshal(raw, &m) != nil || strings.TrimSpace(m.Path) == "" {
			continue
		}
		if fi, statErr := os.Stat(m.Path); statErr == nil && !fi.IsDir() {
			return true
		}
	}
	return false
}

// Status inspects installed manifests and probes the live Unix IPC socket.
func Status(browser, userDataDir string) StatusReport {
	sockPath := resolveHostSocketPath()
	report := StatusReport{
		HostName:       config.NativeHostName,
		CanonicalExtID: config.CanonicalExtensionID,
		SocketPath:     sockPath,
		Transport:      "disconnected",
	}

	winRegistered := runtime.GOOS != "windows" || strings.TrimSpace(userDataDir) != "" || hasAnyWindowsNativeHostRegistration(browser)
	if winRegistered {
		if paths, err := TargetManifestPaths(browser, userDataDir); err == nil {
			for _, p := range paths {
				raw, readErr := os.ReadFile(p)
				if readErr != nil {
					continue
				}
				report.ManifestPaths = append(report.ManifestPaths, p)
				var m Manifest
				if json.Unmarshal(raw, &m) == nil {
					if report.BinaryPath == "" {
						report.BinaryPath = m.Path
						report.AllowedOrigins = m.AllowedOrigins
					}
					if strings.TrimSpace(m.Path) != "" {
						if fi, statErr := os.Stat(m.Path); statErr == nil && !fi.IsDir() {
							report.Installed = true
						}
					}
				}
			}
		}
	}

	if bridge.IPCBridgeReachable(sockPath) {
		report.IPCReachable = true
		report.Transport = "native-ipc"
		if health, err := bridge.FetchUnixBridgeHealth(sockPath); err == nil {
			report.Health = health
			if extConn, ok := health["extensionConnected"].(bool); ok {
				report.ExtensionConnected = extConn
			}
		}
	}
	return report
}
