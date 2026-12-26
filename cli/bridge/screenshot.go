// screenshot.go provides shared base64 dataURL decoding, output-path security
// validation, and disk persistence used by the MCP server, CLI commands, and
// feedback session storage.

package bridge

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"
)

var screenshotSeq int64

var forbiddenSystemPrefixes = []string{
	"/etc", "/private/etc", "/proc", "/sys", "/dev", "/boot", "/root",
	"/bin", "/sbin", "/usr", "/lib", "/var", "/system", "/library",
}

func detectImageMagicExt(b []byte) (string, bool) {
	if len(b) < 4 {
		return "", false
	}
	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")) {
		return "png", true
	}
	// JPEG: FF D8 FF
	if bytes.HasPrefix(b, []byte("\xff\xd8\xff")) {
		return "jpg", true
	}
	// WebP: RIFF....WEBP
	if len(b) >= 12 && bytes.HasPrefix(b[0:4], []byte("RIFF")) && bytes.HasPrefix(b[8:12], []byte("WEBP")) {
		return "webp", true
	}
	// GIF: GIF87a / GIF89a
	if bytes.HasPrefix(b, []byte("GIF87a")) || bytes.HasPrefix(b, []byte("GIF89a")) {
		return "gif", true
	}
	return "", false
}

// DecodeImageDataURL splits a "data:image/<ext>;base64,<payload>" string,
// validates its MIME header and image magic bytes, and returns the decoded
// image bytes and detected extension.
func DecodeImageDataURL(dataURL string) ([]byte, string, error) {
	parts := strings.SplitN(dataURL, ",", 2)
	if len(parts) != 2 {
		return nil, "", fmt.Errorf("invalid screenshot dataUrl format")
	}

	header := strings.ToLower(strings.TrimSpace(parts[0]))
	if !strings.HasPrefix(header, "data:image/") {
		return nil, "", fmt.Errorf("invalid screenshot dataUrl format: expected data:image/ prefix")
	}

	imgBytes, err := base64.StdEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, "", fmt.Errorf("failed to decode base64 screenshot: %w", err)
	}
	ext, ok := detectImageMagicExt(imgBytes)
	if !ok {
		return nil, "", fmt.Errorf("decoded screenshot payload does not contain valid image magic bytes")
	}
	return imgBytes, ext, nil
}

// ValidateScreenshotOutputPath cleans and validates a user/agent-supplied
// screenshot path against extension whitelist and sensitive system/user files.
func ValidateScreenshotOutputPath(outputPath string) (string, error) {
	cleanPath := filepath.Clean(outputPath)
	if cleanPath == ".." || strings.HasPrefix(cleanPath, ".."+string(filepath.Separator)) || strings.HasPrefix(cleanPath, "../") {
		return "", fmt.Errorf("path traversal outside working directory %q is not permitted", cleanPath)
	}
	ext := strings.ToLower(filepath.Ext(cleanPath))
	if ext != ".png" && ext != ".jpg" && ext != ".jpeg" && ext != ".webp" {
		return "", fmt.Errorf("unsupported screenshot file extension %q (allowed: .png, .jpg, .jpeg, .webp)", ext)
	}

	checkTargets := []string{cleanPath}
	if absPath, err := filepath.Abs(cleanPath); err == nil {
		checkTargets = append(checkTargets, absPath)
		if resolved, ok := resolveDeepestExistingPath(absPath); ok {
			checkTargets = append(checkTargets, resolved)
		}
	}
	if resolved, ok := resolveDeepestExistingPath(cleanPath); ok {
		checkTargets = append(checkTargets, resolved)
	}
	for _, target := range checkTargets {
		lower := strings.ToLower(filepath.ToSlash(target))
		// Allow OS temp directories under /var/folders or /var/tmp when explicitly used by tests/system
		isTempPath := strings.HasPrefix(lower, "/var/folders/") || strings.HasPrefix(lower, "/var/tmp/")
		for _, forbidden := range forbiddenSystemPrefixes {
			if forbidden == "/var" && isTempPath {
				continue
			}
			if lower == forbidden || strings.HasPrefix(lower, forbidden+"/") {
				return "", fmt.Errorf("writing to sensitive system path %q is not permitted", cleanPath)
			}
		}
		if strings.HasPrefix(lower, "c:/windows") || strings.HasPrefix(lower, "c:/program files") {
			return "", fmt.Errorf("writing to sensitive system path %q is not permitted", cleanPath)
		}
		if strings.Contains(lower, ".ssh") || strings.Contains(lower, "authorized_keys") ||
			strings.Contains(lower, ".bashrc") || strings.Contains(lower, ".zshrc") ||
			strings.Contains(lower, ".profile") || strings.Contains(lower, "/.git/") {
			return "", fmt.Errorf("writing to sensitive user configuration %q is not permitted", cleanPath)
		}
	}
	return cleanPath, nil
}

// SaveScreenshotDataURL decodes dataURL, validates outputPath (or generates a
// timestamped default using the detected extension when empty), ensures parent
// directories exist, and writes the image with 0600 permissions.
func SaveScreenshotDataURL(dataURL, outputPath string) (string, int, error) {
	return SaveScreenshotDataURLWithOptions(dataURL, outputPath, true)
}

// SaveScreenshotDataURLWithOptions writes a decoded screenshot to disk with
// explicit overwrite control. When overwrite is false, existing files fail with
// os.ErrExist; when overwrite is true, symbolic links and directories are
// refused to prevent unintended target clobbering.
func SaveScreenshotDataURLWithOptions(dataURL, outputPath string, overwrite bool) (string, int, error) {
	if outputPath != "" {
		cleanPath, err := ValidateScreenshotOutputPath(outputPath)
		if err != nil {
			return "", 0, err
		}
		outputPath = cleanPath
	}

	imgBytes, ext, err := DecodeImageDataURL(dataURL)
	if err != nil {
		return "", 0, err
	}

	explicitPath := outputPath != ""
	if outputPath == "" {
		seq := atomic.AddInt64(&screenshotSeq, 1)
		outputPath = filepath.Join(os.TempDir(), fmt.Sprintf("screenshot_%d_%d_%d.%s", time.Now().UnixMilli(), os.Getpid(), seq, ext))
	}

	if dir := filepath.Dir(outputPath); dir != "" && dir != "." {
		if mkErr := os.MkdirAll(dir, 0755); mkErr != nil {
			return "", 0, fmt.Errorf("failed to create directory %s: %v", dir, mkErr)
		}
	}

	if explicitPath && !overwrite {
		f, openErr := os.OpenFile(outputPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if openErr != nil {
			return "", 0, fmt.Errorf("failed to write screenshot to %s: %w", outputPath, openErr)
		}
		_, writeErr := f.Write(imgBytes)
		closeErr := f.Close()
		if writeErr != nil {
			return "", 0, fmt.Errorf("failed to write screenshot to %s: %w", outputPath, writeErr)
		}
		if closeErr != nil {
			return "", 0, fmt.Errorf("failed to write screenshot to %s: %w", outputPath, closeErr)
		}
		return outputPath, len(imgBytes), nil
	}

	if explicitPath && overwrite {
		if writeErr := WriteValidatedOutputFile(outputPath, imgBytes, 0600); writeErr != nil {
			return "", 0, writeErr
		}
		return outputPath, len(imgBytes), nil
	}

	if writeErr := os.WriteFile(outputPath, imgBytes, 0600); writeErr != nil {
		return "", 0, fmt.Errorf("failed to write screenshot to %s: %v", outputPath, writeErr)
	}

	return outputPath, len(imgBytes), nil
}
