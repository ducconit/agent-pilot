//go:build !windows

package nativehost

func registerWindowsNativeHost(_, _, _ string) error    { return nil }
func unregisterWindowsNativeHost(_, _ string) error     { return nil }
func hasAnyWindowsNativeHostRegistration(_ string) bool { return false }
