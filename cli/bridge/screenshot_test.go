package bridge

import (
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const (
	validPNGDataURL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)

func TestDecodeImageDataURL(t *testing.T) {
	t.Run("ValidPNG", func(t *testing.T) {
		b, ext, err := DecodeImageDataURL(validPNGDataURL)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if ext != "png" || len(b) == 0 {
			t.Fatalf("expected png bytes, got ext=%q len=%d", ext, len(b))
		}
	})

	t.Run("ValidJPEGAndWebPMagicBytes", func(t *testing.T) {
		jpegB64 := base64.StdEncoding.EncodeToString([]byte("\xff\xd8\xff\xe0\x00\x10JFIF"))
		_, ext, err := DecodeImageDataURL("data:image/jpeg;base64," + jpegB64)
		if err != nil || ext != "jpg" {
			t.Fatalf("expected valid jpg decode, got ext=%q err=%v", ext, err)
		}

		webpB64 := base64.StdEncoding.EncodeToString([]byte("RIFF\x00\x00\x00\x00WEBPVP8 "))
		_, ext, err = DecodeImageDataURL("data:image/webp;base64," + webpB64)
		if err != nil || ext != "webp" {
			t.Fatalf("expected valid webp decode, got ext=%q err=%v", ext, err)
		}
	})

	t.Run("RejectsNonImagePrefix", func(t *testing.T) {
		htmlB64 := base64.StdEncoding.EncodeToString([]byte("\x89PNG\r\n\x1a\n<script>alert(1)</script>"))
		_, _, err := DecodeImageDataURL("data:text/html;base64," + htmlB64)
		if err == nil || !strings.Contains(err.Error(), "expected data:image/ prefix") {
			t.Fatalf("expected non-image prefix rejection, got %v", err)
		}
	})

	t.Run("RejectsInvalidMagicBytes", func(t *testing.T) {
		nonImageB64 := base64.StdEncoding.EncodeToString([]byte("not an image payload"))
		_, _, err := DecodeImageDataURL("data:image/png;base64," + nonImageB64)
		if err == nil || !strings.Contains(err.Error(), "magic bytes") {
			t.Fatalf("expected magic bytes rejection, got %v", err)
		}
	})
}

func TestValidateScreenshotOutputPath(t *testing.T) {
	if _, err := ValidateScreenshotOutputPath("shot.sh"); err == nil {
		t.Fatalf("expected unsupported extension error")
	}
	for _, bad := range []string{
		"/etc/malicious.png",
		"/bin/evil.png",
		"/usr/local/bin/evil.png",
		"../../../../etc/cron.d/pwn.png",
		".ssh/authorized_keys.png",
		"/home/user/.bashrc/evil.png",
	} {
		if _, err := ValidateScreenshotOutputPath(bad); err == nil {
			t.Errorf("expected path %q to be rejected", bad)
		}
	}

	clean, err := ValidateScreenshotOutputPath("sub/valid_shot.webp")
	if err != nil || clean != filepath.Clean("sub/valid_shot.webp") {
		t.Fatalf("expected valid path to pass, got clean=%q err=%v", clean, err)
	}
}

func TestSaveScreenshotDataURLUsesDetectedExtensionAnd0600Perm(t *testing.T) {
	tmpDir := t.TempDir()
	prevWd, _ := os.Getwd()
	_ = os.Chdir(tmpDir)
	defer func() { _ = os.Chdir(prevWd) }()

	jpegB64 := base64.StdEncoding.EncodeToString([]byte("\xff\xd8\xff\xe0\x00\x10JFIF"))
	savedPath, n, err := SaveScreenshotDataURL("data:image/jpeg;base64,"+jpegB64, "")
	if err != nil {
		t.Fatalf("unexpected SaveScreenshotDataURL error: %v", err)
	}
	t.Cleanup(func() { _ = os.Remove(savedPath) })
	if !strings.HasSuffix(savedPath, ".jpg") || n <= 0 {
		t.Fatalf("expected default filename with .jpg extension, got %q (%d bytes)", savedPath, n)
	}
	info, statErr := os.Stat(savedPath)
	if statErr != nil {
		t.Fatalf("failed to stat saved screenshot: %v", statErr)
	}
	if perm := info.Mode().Perm(); perm != 0600 {
		t.Fatalf("expected 0600 file permission, got %04o", perm)
	}
}

func TestSaveScreenshotDataURLWithOptionsOverwriteAndGuards(t *testing.T) {
	tmpDir := t.TempDir()
	existing := filepath.Join(tmpDir, "shot.png")
	if err := os.WriteFile(existing, []byte("old-content"), 0600); err != nil {
		t.Fatalf("seed file failed: %v", err)
	}

	target := filepath.Join(tmpDir, "target.png")
	if err := os.WriteFile(target, []byte("keep-target"), 0600); err != nil {
		t.Fatalf("seed target failed: %v", err)
	}
	symlinkPath := filepath.Join(tmpDir, "link.png")
	if err := os.Symlink(target, symlinkPath); err != nil {
		t.Fatalf("symlink failed: %v", err)
	}
	dirPath := filepath.Join(tmpDir, "subdir.png")
	if err := os.Mkdir(dirPath, 0755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}

	cases := []struct {
		name      string
		path      string
		overwrite bool
		wantErr   string
		wantIs    error
	}{
		{name: "overwrite false rejects existing file", path: existing, overwrite: false, wantIs: os.ErrExist},
		{name: "overwrite true replaces regular file", path: existing, overwrite: true},
		{name: "overwrite true refuses symlink", path: symlinkPath, overwrite: true, wantErr: "symbolic link"},
		{name: "overwrite true refuses directory", path: dirPath, overwrite: true, wantErr: "directory"},
		{name: "overwrite false creates missing file", path: filepath.Join(tmpDir, "fresh.png"), overwrite: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, n, err := SaveScreenshotDataURLWithOptions(validPNGDataURL, tc.path, tc.overwrite)
			if tc.wantIs != nil {
				if !errors.Is(err, tc.wantIs) {
					t.Fatalf("expected error wrapping %v, got %v", tc.wantIs, err)
				}
				return
			}
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("expected error containing %q, got %v", tc.wantErr, err)
				}
				return
			}
			if err != nil || n <= 0 {
				t.Fatalf("unexpected error=%v bytes=%d", err, n)
			}
		})
	}

	gotTarget, err := os.ReadFile(target)
	if err != nil || string(gotTarget) != "keep-target" {
		t.Fatalf("symlink target should remain untouched, got %q err=%v", string(gotTarget), err)
	}
}

func TestValidateScreenshotOutputPathRejectsNestedSymlinkEscape(t *testing.T) {
	tmpDir := t.TempDir()
	linkToEtc := filepath.Join(tmpDir, "link_to_etc")
	if err := os.Symlink("/etc", linkToEtc); err == nil {
		nested := filepath.Join(linkToEtc, "newdir", "shot.png")
		if _, err := ValidateScreenshotOutputPath(nested); err == nil {
			t.Fatalf("expected nested symlink screenshot escape %q to be rejected", nested)
		}
	}
}
