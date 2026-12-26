//go:build !windows

package bridge

import (
	"fmt"
	"os"
	"syscall"
)

func tryLockIPCFile(lockPath string) (*os.File, bool, error) {
	f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, false, err
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		_ = f.Close()
		if err == syscall.EWOULDBLOCK || err == syscall.EAGAIN {
			return nil, false, nil
		}
		return nil, false, err
	}
	return f, true, nil
}

func unlockIPCFile(f *os.File) {
	if f == nil {
		return
	}
	_ = syscall.Flock(int(f.Fd()), syscall.LOCK_UN)
	_ = f.Close()
}

// validateUnixSocketPeer verifies sockPath is an actual socket (not a symlink
// or regular file) owned by the current effective user before dialing.
func validateUnixSocketPeer(sockPath string) error {
	fi, err := os.Lstat(sockPath)
	if err != nil {
		return err
	}
	if fi.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("refusing symlink IPC socket %s", sockPath)
	}
	if fi.Mode()&os.ModeSocket == 0 {
		return fmt.Errorf("refusing non-socket IPC path %s", sockPath)
	}
	if st, ok := fi.Sys().(*syscall.Stat_t); ok {
		uid := uint32(os.Getuid())
		if st.Uid != uid {
			return fmt.Errorf("refusing IPC socket %s owned by uid %d (want %d)", sockPath, st.Uid, uid)
		}
	}
	return nil
}
