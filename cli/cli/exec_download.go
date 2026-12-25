// exec_download.go implements `agent-pilot download <url|selector> -o <path>`:
// it fetches a resource inside the target tab's authenticated browser context
// (including cookies/CSRF session), decodes the binary in Go, writes it to a
// validated workspace/temp path, and emits only compact metadata to stdout.

package cli

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"

	"github.com/ducconit/agent-pilot/cli/bridge"
	"github.com/ducconit/agent-pilot/cli/config"
)

const downloadMaxBytes = 20 * 1024 * 1024

const downloadFetchScript = `async (target, method) => {
  let url = String(target || '').trim();
  if (!/^(?:https?:\/\/|\/)/i.test(url)) {
    const el = target instanceof Element ? target : document.querySelector(url);
    if (!el) {
      return { ok: false, status: 0, errorPreview: 'Element not found for download selector: ' + url };
    }
    url = el.href || el.getAttribute('href') || el.src || (el.closest('a') ? el.closest('a').href : '') || '';
  }
  if (!url) {
    return { ok: false, status: 0, errorPreview: 'Resolved download URL is empty' };
  }
  const absUrl = new URL(url, location.href).href;
  const res = await fetch(absUrl, { method: String(method || 'GET').toUpperCase(), credentials: 'include' });
  const contentType = res.headers.get('content-type') || '';
  const contentDisposition = res.headers.get('content-disposition') || '';
  let filename = '';
  const fnStar = contentDisposition.match(/filename\*=UTF-8''([^;\r\n]+)/i);
  const fnPlain = contentDisposition.match(/filename="?([^";\r\n]+)"?/i);
  if (fnStar && fnStar[1]) {
    try { filename = decodeURIComponent(fnStar[1].trim()); } catch (_) { filename = fnStar[1].trim(); }
  } else if (fnPlain && fnPlain[1]) {
    filename = fnPlain[1].trim();
  }
  if (!res.ok) {
    let preview = '';
    try { preview = (await res.text()).slice(0, 240); } catch (_) {}
    return { ok: false, status: res.status, url: absUrl, contentType, contentDisposition, filename, errorPreview: preview };
  }
  const maxBytes = 20 * 1024 * 1024;
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > maxBytes) {
    return { ok: false, status: res.status, url: absUrl, contentType, errorPreview: 'File exceeds 20 MiB download limit (' + contentLength + ' bytes)' };
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { ok: false, status: res.status, url: absUrl, contentType, errorPreview: 'File exceeds 20 MiB download limit (' + buf.byteLength + ' bytes)' };
  }
  const bytes = new Uint8Array(buf);
  const chunks = [];
  const step = 8192;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
  }
  return {
    ok: true,
    status: res.status,
    url: absUrl,
    contentType,
    contentDisposition,
    filename,
    bytes: bytes.length,
    base64: btoa(chunks.join(''))
  };
}`

func newDownloadCommand() *cobra.Command {
	cmd := newLeafCommand("download", []string{"fetch-file"}, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, []FlagDef{
			{Name: "output", Aliases: []string{"o", "out", "path"}},
			{Name: "tab", Aliases: []string{"t"}},
			{Name: "method"},
			{Name: "timeout"},
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) < 1 {
			fmt.Println("Sử dụng: agent-pilot download <url|selector> -o <path> [--method GET] [--timeout <ms>] [--tab <id>]")
			return errUsage
		}
		outPath := strings.TrimSpace(cmdArgs.String("output", ""))
		if outPath == "" {
			fmt.Fprintf(os.Stderr, "❌ Error: thiếu đường dẫn lưu file (-o <path>)\n")
			fmt.Println("Sử dụng: agent-pilot download <url|selector> -o <path> [--method GET] [--timeout <ms>] [--tab <id>]")
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		method := strings.ToUpper(strings.TrimSpace(cmdArgs.String("method", "GET")))
		if method == "" {
			method = "GET"
		}
		timeoutMs, err := cmdArgs.Int("timeout", 30000)
		if err != nil || timeoutMs <= 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: giá trị timeout không hợp lệ\n")
			return errUsage
		}
		if timeoutMs > bridge.MaxEvaluateTimeoutMs {
			timeoutMs = bridge.MaxEvaluateTimeoutMs
		}
		if err := ExecDownload(cmdArgs.Positional[0], outPath, method, timeoutMs, tabID); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.StringP("output", "o", "", "Output file path (workspace or /tmp)")
	f.String("method", "GET", "HTTP method (default: GET)")
	f.Int("timeout", 30000, "Timeout in milliseconds (max 120000)")
	f.IntP("tab", "t", 0, "Target tab ID")
	return cmd
}

func ExecDownload(target, outputPath, method string, timeoutMs int, tabID interface{}) error {
	cleanOut, err := bridge.ValidateEvalOutputPath(outputPath)
	if err != nil {
		return err
	}
	absOut, absErr := filepath.Abs(cleanOut)
	if absErr != nil {
		absOut = cleanOut
	}
	if method == "" {
		method = "GET"
	}
	if timeoutMs <= 0 {
		timeoutMs = 30000
	}
	if timeoutMs > bridge.MaxEvaluateTimeoutMs {
		timeoutMs = bridge.MaxEvaluateTimeoutMs
	}

	params := map[string]interface{}{
		"expression": downloadFetchScript,
		"args":       []interface{}{target, method},
		"timeoutMs":  timeoutMs,
	}
	if tabID != nil {
		params["tabId"] = tabID
	}

	res, err := bridge.DispatchCommand("page.evaluate", params, config.DefaultBridgePort())
	if err != nil {
		return err
	}
	resMap, ok := res.(map[string]interface{})
	if !ok {
		return fmt.Errorf("unexpected download response format: %T", res)
	}
	if okFlag, _ := resMap["ok"].(bool); !okFlag {
		status := normalizeJSONNumbersForDisplay(resMap["status"])
		preview, _ := resMap["errorPreview"].(string)
		if preview != "" {
			return fmt.Errorf("download failed (HTTP %v): %s", status, strings.TrimSpace(preview))
		}
		return fmt.Errorf("download failed (HTTP %v)", status)
	}
	b64, _ := resMap["base64"].(string)
	raw, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return fmt.Errorf("failed to decode downloaded payload: %w", err)
	}
	if len(raw) > downloadMaxBytes {
		return fmt.Errorf("downloaded payload exceeds 20 MiB limit (%d bytes)", len(raw))
	}

	if dir := filepath.Dir(absOut); dir != "" && dir != "." {
		if mkErr := os.MkdirAll(dir, 0755); mkErr != nil {
			return fmt.Errorf("failed to create directory %s: %w", dir, mkErr)
		}
	}
	if writeErr := os.WriteFile(absOut, raw, 0600); writeErr != nil {
		return fmt.Errorf("failed to write downloaded file to %s: %w", absOut, writeErr)
	}

	status := normalizeJSONNumbersForDisplay(resMap["status"])
	contentType, _ := resMap["contentType"].(string)
	filename, _ := resMap["filename"].(string)
	resolvedURL, _ := resMap["url"].(string)

	if isCLIJSONOutput() {
		return printCommandResult("json", "", map[string]interface{}{
			"saved":       true,
			"filePath":    absOut,
			"bytes":       len(raw),
			"status":      status,
			"contentType": contentType,
			"filename":    filename,
			"url":         resolvedURL,
		})
	}
	fmt.Printf("📥 Downloaded %d bytes (HTTP %v, %s) -> %s\n", len(raw), status, contentType, absOut)
	return nil
}
