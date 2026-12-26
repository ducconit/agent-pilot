// commands_nativehost.go implements `agent-pilot native-host [install|uninstall|status|run]`
// for managing Chrome Native Messaging manifests and portless multi-session IPC.

package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/spf13/cobra"

	"github.com/ducconit/agent-pilot/cli/nativehost"
)

func isNativeMessagingInvocation(args []string) (bool, string) {
	if len(args) > 0 && strings.HasPrefix(args[0], "chrome-extension://") {
		return true, args[0]
	}
	if len(args) >= 2 && (args[0] == "native-host" || args[0] == "nativehost") && args[1] == "run" {
		origin := ""
		for _, a := range args[2:] {
			if strings.HasPrefix(a, "chrome-extension://") {
				origin = a
				break
			}
		}
		return true, origin
	}
	return false, ""
}

func newNativeHostCommand() *cobra.Command {
	cmd := newLeafCommand("native-host", []string{"nativehost"}, func(args []string) error {
		cmdArgs, parseErr := parseCmdArgs(args, []FlagDef{
			{Name: "extension-id"},
			{Name: "browser"},
			{Name: "binary"},
			{Name: "user-data-dir"},
			{Name: "format"},
		})
		if parseErr != nil {
			return fmt.Errorf("❌ Tham số native-host không hợp lệ: %v", parseErr)
		}

		sub := "status"
		if len(cmdArgs.Positional) > 0 {
			sub = strings.ToLower(strings.TrimSpace(cmdArgs.Positional[0]))
		}
		browser := cmdArgs.String("browser", "")
		userDataDir := cmdArgs.String("user-data-dir", "")
		wantJSON := isCLIJSONOutput() || strings.EqualFold(cmdArgs.String("format", ""), "json")

		switch sub {
		case "install":
			var extIDs []string
			if raw := strings.TrimSpace(cmdArgs.String("extension-id", "")); raw != "" {
				for _, part := range strings.Split(raw, ",") {
					if trimmed := strings.TrimSpace(part); trimmed != "" {
						extIDs = append(extIDs, trimmed)
					}
				}
			}
			report, err := nativehost.Install(nativehost.InstallOptions{
				BinaryPath:   cmdArgs.String("binary", ""),
				ExtensionIDs: extIDs,
				Browser:      browser,
				UserDataDir:  userDataDir,
			})
			if err != nil {
				return fmt.Errorf("❌ Native host install thất bại: %v", err)
			}
			if wantJSON {
				b, _ := json.MarshalIndent(report, "", "  ")
				fmt.Println(string(b))
				return nil
			}
			fmt.Printf("✅ Đã cài đặt Native Messaging Host (%s)\n", report.HostName)
			fmt.Printf("   Binary : %s\n", report.BinaryPath)
			fmt.Printf("   Socket : %s\n", report.SocketPath)
			for _, p := range report.ManifestPaths {
				fmt.Printf("   Manifest: %s\n", p)
			}
			fmt.Printf("   Allowed origins: %d\n", len(report.AllowedOrigins))
			return nil

		case "uninstall", "remove":
			removed, err := nativehost.Uninstall(browser, userDataDir)
			if err != nil {
				return fmt.Errorf("❌ Native host uninstall thất bại: %v", err)
			}
			if wantJSON {
				b, _ := json.MarshalIndent(map[string]interface{}{"removed": removed}, "", "  ")
				fmt.Println(string(b))
				return nil
			}
			if len(removed) == 0 {
				fmt.Println("ℹ️ Không tìm thấy manifest Native Messaging Host nào để gỡ.")
				return nil
			}
			for _, p := range removed {
				fmt.Printf("✅ Đã gỡ: %s\n", p)
			}
			return nil

		case "status":
			report := nativehost.Status(browser, userDataDir)
			if wantJSON {
				b, _ := json.MarshalIndent(report, "", "  ")
				fmt.Println(string(b))
				return nil
			}
			fmt.Printf("Native Messaging Host: %s\n", report.HostName)
			fmt.Printf("  Installed          : %v\n", report.Installed)
			fmt.Printf("  Canonical Ext ID   : %s\n", report.CanonicalExtID)
			fmt.Printf("  IPC Socket         : %s (reachable=%v)\n", report.SocketPath, report.IPCReachable)
			fmt.Printf("  Extension Connected: %v\n", report.ExtensionConnected)
			for _, p := range report.ManifestPaths {
				fmt.Printf("  Manifest           : %s\n", p)
			}
			return nil

		case "run":
			nativeOut := os.Stdout
			os.Stdout = os.Stderr
			defer func() { os.Stdout = nativeOut }()
			origin := ""
			for _, pos := range cmdArgs.Positional[1:] {
				if strings.HasPrefix(pos, "chrome-extension://") {
					origin = pos
					break
				}
			}
			ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			return nativehost.Run(ctx, os.Stdin, nativeOut, origin)

		default:
			fmt.Println("Sử dụng: agent-pilot native-host [install|uninstall|status|run] [--browser all|chrome|chromium|brave|edge] [--extension-id <id>] [--user-data-dir <dir>] [--format json]")
			return errUsage
		}
	})
	f := cmd.Flags()
	f.String("extension-id", "", "Additional Chrome extension ID(s) to allow (comma-separated)")
	f.String("browser", "all", "Target browser: all, chrome, chromium, brave, edge")
	f.String("binary", "", "Override binary path written into native host manifest")
	f.String("user-data-dir", "", "Install/check manifest inside an isolated browser profile directory")
	return cmd
}
