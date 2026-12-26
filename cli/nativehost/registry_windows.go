//go:build windows

package nativehost

import (
	"fmt"
	"os/exec"
	"strings"

	"github.com/ducconit/agent-pilot/cli/config"
)

func windowsRegistryKeys(browser string) []string {
	b := strings.ToLower(strings.TrimSpace(browser))
	if b == "" {
		b = "all"
	}
	var keys []string
	add := func(name, key string) {
		if b == "all" || b == name {
			keys = append(keys, key)
		}
	}
	add("chrome", `HKCU\Software\Google\Chrome\NativeMessagingHosts\`+config.NativeHostName)
	add("chromium", `HKCU\Software\Chromium\NativeMessagingHosts\`+config.NativeHostName)
	add("brave", `HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\`+config.NativeHostName)
	add("edge", `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\`+config.NativeHostName)
	return keys
}

func registerWindowsNativeHost(manifestPath, browser, userDataDir string) error {
	if strings.TrimSpace(userDataDir) != "" {
		return nil
	}
	for _, key := range windowsRegistryKeys(browser) {
		cmd := exec.Command("reg", "add", key, "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f")
		if out, err := cmd.CombinedOutput(); err != nil {
			return fmt.Errorf("failed to register %s: %w (%s)", key, err, strings.TrimSpace(string(out)))
		}
	}
	return nil
}

func unregisterWindowsNativeHost(browser, userDataDir string) error {
	if strings.TrimSpace(userDataDir) != "" {
		return nil
	}
	for _, key := range windowsRegistryKeys(browser) {
		cmd := exec.Command("reg", "delete", key, "/f")
		_ = cmd.Run()
	}
	return nil
}

func hasAnyWindowsNativeHostRegistration(browser string) bool {
	for _, key := range windowsRegistryKeys(browser) {
		if err := exec.Command("reg", "query", key).Run(); err == nil {
			return true
		}
	}
	return false
}
