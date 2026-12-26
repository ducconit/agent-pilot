//go:build windows

package config

import "os"

func privateTempSocketDir() string {
	return os.TempDir()
}
