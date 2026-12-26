//go:build !windows

package config

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

func privateTempSocketDir() string {
	uid := uint32(os.Getuid())
	if xdg := strings.TrimSpace(os.Getenv("XDG_RUNTIME_DIR")); xdg != "" {
		if fi, err := os.Lstat(xdg); err == nil && fi.IsDir() && fi.Mode()&os.ModeSymlink == 0 && fi.Mode().Perm()&0077 == 0 {
			if st, ok := fi.Sys().(*syscall.Stat_t); !ok || st.Uid == uid {
				dir := filepath.Join(xdg, "agent-pilot")
				if os.MkdirAll(dir, 0700) == nil {
					return dir
				}
			}
		}
	}
	dir := filepath.Join(os.TempDir(), fmt.Sprintf("ap-%d", uid))
	if os.MkdirAll(dir, 0700) == nil {
		if fi, err := os.Lstat(dir); err == nil && fi.IsDir() && fi.Mode()&os.ModeSymlink == 0 {
			if st, ok := fi.Sys().(*syscall.Stat_t); !ok || st.Uid == uid {
				_ = os.Chmod(dir, 0700)
				return dir
			}
		}
	}
	return os.TempDir()
}
