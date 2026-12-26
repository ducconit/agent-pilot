// feedback.go handles feedback persistence: where sessions are stored, how an
// incoming payload is turned into an on-disk session directory (session.json +
// prompt.md + per-item PNG/JPEG images) and how pending sessions are listed or
// archived.
//
// The reactive long-poll side (Channel A) lives in feedback_waiter.go.

package feedback

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ducconit/agent-pilot/cli/config"
)

type FeedbackItem struct {
	ID                string                 `json:"id"`
	Mode              string                 `json:"mode"`
	Title             string                 `json:"title"`
	Comment           string                 `json:"comment"`
	DOM               map[string]interface{} `json:"dom,omitempty"`
	Component         map[string]interface{} `json:"component,omitempty"`
	Clip              map[string]interface{} `json:"clip,omitempty"`
	Annotations       []interface{}          `json:"annotations,omitempty"`
	ScreenshotDataURL string                 `json:"screenshotDataUrl,omitempty"`
	ImageFile         string                 `json:"imageFile,omitempty"`
	ImagePath         string                 `json:"imagePath,omitempty"`
}

type FeedbackSession struct {
	SessionID   string                 `json:"sessionId"`
	SavedAt     string                 `json:"savedAt"`
	URL         string                 `json:"url"`
	Title       string                 `json:"title"`
	Count       int                    `json:"count"`
	Items       []FeedbackItem         `json:"items"`
	Diagnostics map[string]interface{} `json:"diagnostics,omitempty"`
}

// GetFeedbackStorageDir resolves the feedback inbox directory. AGENT_PILOT_HOME
// overrides the root (used by tests and custom installs); otherwise the default
// ~/.agent-pilot/inbox/feedback is used.
func GetFeedbackStorageDir() string {
	customHome := os.Getenv(config.FeedbackHomeEnvVar)
	if customHome != "" {
		return filepath.Join(customHome, config.FeedbackInboxDirName, config.FeedbackDirName)
	}
	userHome, err := os.UserHomeDir()
	if err != nil {
		userHome = "."
	}
	return filepath.Join(userHome, config.FeedbackDefaultDirName, config.FeedbackInboxDirName, config.FeedbackDirName)
}

func SaveFeedbackSession(payload map[string]interface{}) (map[string]interface{}, error) {
	ts := fmt.Sprintf("%d", time.Now().UnixMilli())
	if tVal, ok := payload["timestamp"]; ok && tVal != nil {
		switch v := tVal.(type) {
		case float64:
			ts = fmt.Sprintf("%.0f", v)
		case int64:
			ts = fmt.Sprintf("%d", v)
		case int:
			ts = fmt.Sprintf("%d", v)
		case string:
			ts = v
		default:
			ts = fmt.Sprintf("%v", tVal)
		}
	}

	// Security: Sanitize timestamp against path traversal attacks (e.g. "../../../evil")
	ts = filepath.Base(filepath.Clean(ts))
	if ts == "." || ts == "/" || ts == "\\" || ts == "" || strings.Contains(ts, "..") {
		ts = fmt.Sprintf("%d", time.Now().UnixMilli())
	}

	storageDir := GetFeedbackStorageDir()
	sessionDir := filepath.Join(storageDir, ts)
	rel, err := filepath.Rel(storageDir, sessionDir)
	if err != nil || strings.HasPrefix(rel, "..") || rel == "." {
		ts = fmt.Sprintf("%d", time.Now().UnixMilli())
		sessionDir = filepath.Join(storageDir, ts)
	}
	if err := os.MkdirAll(storageDir, config.FeedbackDirPerm); err != nil {
		return nil, err
	}
	baseTS := ts
	for attempt := 0; attempt < 20; attempt++ {
		sessionDir = filepath.Join(storageDir, ts)
		mkErr := os.Mkdir(sessionDir, config.FeedbackDirPerm)
		if mkErr == nil {
			break
		}
		if !os.IsExist(mkErr) {
			return nil, mkErr
		}
		ts = fmt.Sprintf("%s_%d", baseTS, time.Now().UnixNano()%1000000+int64(attempt))
	}

	var rawItems []interface{}
	if itVal, ok := payload["items"].([]interface{}); ok {
		rawItems = itVal
	}

	savedItems := make([]FeedbackItem, 0, len(rawItems))
	imageErrors := 0

	for i, raw := range rawItems {
		itemMap, ok := raw.(map[string]interface{})
		if !ok {
			continue
		}
		itemNum := i + 1
		id, _ := itemMap["id"].(string)
		if id == "" {
			id = fmt.Sprintf("item_%d", itemNum)
		}
		mode, _ := itemMap["mode"].(string)
		title, _ := itemMap["title"].(string)
		comment, _ := itemMap["comment"].(string)

		var domMap map[string]interface{}
		if d, ok := itemMap["dom"].(map[string]interface{}); ok {
			domMap = d
		}
		var compMap map[string]interface{}
		if c, ok := itemMap["component"].(map[string]interface{}); ok {
			compMap = c
		}
		var clipMap map[string]interface{}
		if cl, ok := itemMap["clip"].(map[string]interface{}); ok {
			clipMap = cl
		}
		var annList []interface{}
		if a, ok := itemMap["annotations"].([]interface{}); ok {
			annList = a
		}

		imageFileName := ""
		imageAbsolutePath := ""

		if dataURL, ok := itemMap["screenshotDataUrl"].(string); ok && strings.HasPrefix(dataURL, "data:image/") {
			parts := strings.SplitN(dataURL, ",", 2)
			if len(parts) == 2 {
				if imgBytes, err := base64.StdEncoding.DecodeString(parts[1]); err == nil {
					if ext, valid := detectImageExtension(imgBytes); valid {
						imageFileName = fmt.Sprintf("item_%d.%s", itemNum, ext)
						imageAbsolutePath = filepath.Join(sessionDir, imageFileName)
						if writeErr := os.WriteFile(imageAbsolutePath, imgBytes, config.FeedbackFilePerm); writeErr != nil {
							imageErrors++
							imageFileName = ""
							imageAbsolutePath = ""
						}
					} else {
						imageErrors++
					}
				} else {
					imageErrors++
				}
			}
		}

		savedItems = append(savedItems, FeedbackItem{
			ID:          id,
			Mode:        mode,
			Title:       title,
			Comment:     comment,
			DOM:         domMap,
			Component:   compMap,
			Clip:        clipMap,
			Annotations: annList,
			ImageFile:   imageFileName,
			ImagePath:   imageAbsolutePath,
		})
	}

	pageURL, _ := payload["url"].(string)
	pageTitle, _ := payload["title"].(string)
	var diagMap map[string]interface{}
	if d, ok := payload["diagnostics"].(map[string]interface{}); ok {
		diagMap = d
	}

	meta := FeedbackSession{
		SessionID:   ts,
		SavedAt:     time.Now().Format(time.RFC3339),
		URL:         pageURL,
		Title:       pageTitle,
		Count:       len(savedItems),
		Items:       savedItems,
		Diagnostics: diagMap,
	}

	metaBytes, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("failed to serialize feedback session: %w", err)
	}
	if err := os.WriteFile(filepath.Join(sessionDir, "session.json"), metaBytes, config.FeedbackFilePerm); err != nil {
		return nil, fmt.Errorf("failed to write feedback session: %w", err)
	}

	// Format prompt.md (guarantee zero raw base64 bloat in prompt.md)
	promptMD, _ := payload["prompt"].(string)
	if promptMD != "" && strings.Contains(promptMD, "data:image/") {
		savedIdx := 0
		for _, raw := range rawItems {
			itemMap, ok := raw.(map[string]interface{})
			if !ok {
				continue
			}
			if dataURL, ok := itemMap["screenshotDataUrl"].(string); ok && strings.HasPrefix(dataURL, "data:image/") {
				replacement := fmt.Sprintf("item_%d.png", savedIdx+1)
				if savedIdx < len(savedItems) && savedItems[savedIdx].ImageFile != "" {
					replacement = savedItems[savedIdx].ImageFile
				}
				promptMD = strings.ReplaceAll(promptMD, dataURL, replacement)
			}
			savedIdx++
		}
	}
	if promptMD == "" {
		var sb strings.Builder
		sb.WriteString("### 🎯 YÊU CẦU CHỈNH SỬA GIAO DIỆN (Agent Pilot Visual Feedback)\n\n")
		sb.WriteString(fmt.Sprintf("- **URL**: `%s`\n", pageURL))
		sb.WriteString(fmt.Sprintf("- **Tiêu đề trang**: \"%s\"\n", pageTitle))
		sb.WriteString(fmt.Sprintf("- **Thời gian ghi nhận**: %s\n", time.Now().Format("02/01/2006 15:04:05")))
		sb.WriteString(fmt.Sprintf("- **Tổng số mục phản hồi**: %d\n\n---\n\n", len(savedItems)))

		for idx, it := range savedItems {
			sb.WriteString(fmt.Sprintf("#### Mục %d: [%s] %s\n", idx+1, strings.ToUpper(it.Mode), it.Title))
			if it.Component != nil {
				fw, _ := it.Component["framework"].(string)
				cn, _ := it.Component["componentName"].(string)
				fn, _ := it.Component["fileName"].(string)
				ln := it.Component["lineNumber"]
				sb.WriteString(fmt.Sprintf("- **Component Framework**: `%s`\n", fw))
				sb.WriteString(fmt.Sprintf("- **Component Name**: `<%s />`\n", cn))
				if fn != "" {
					if ln != nil {
						sb.WriteString(fmt.Sprintf("- **Đường dẫn tệp nguồn (Source File)**: `%s:%v`\n", fn, ln))
					} else {
						sb.WriteString(fmt.Sprintf("- **Đường dẫn tệp nguồn (Source File)**: `%s`\n", fn))
					}
				}
			}
			if it.DOM != nil {
				sel, _ := it.DOM["selector"].(string)
				pw, _ := it.DOM["playwrightLocator"].(string)
				xp, _ := it.DOM["xpath"].(string)
				txt, _ := it.DOM["text"].(string)
				sb.WriteString(fmt.Sprintf("- **CSS Selector**: `%s`\n", sel))
				if pw != "" {
					sb.WriteString(fmt.Sprintf("- **Playwright Locator**: `%s`\n", pw))
				}
				if xp != "" {
					sb.WriteString(fmt.Sprintf("- **XPath**: `%s`\n", xp))
				}
				if txt != "" {
					sb.WriteString(fmt.Sprintf("- **Nội dung text**: \"%s\"\n", strings.ReplaceAll(txt, "\n", " ")))
				}
			}
			if it.Clip != nil {
				w, _ := it.Clip["width"]
				h, _ := it.Clip["height"]
				x, _ := it.Clip["x"]
				y, _ := it.Clip["y"]
				sb.WriteString(fmt.Sprintf("- **Tọa độ / Kích thước**: %v×%vpx (x: %v, y: %v)\n", w, h, x, y))
			}
			cText := it.Comment
			if cText == "" {
				cText = "*(Không có ghi chú)*"
			}
			sb.WriteString(fmt.Sprintf("- **Yêu cầu chỉnh sửa (User Note)**:\n  > %s\n\n", strings.ReplaceAll(cText, "\n", "\n  > ")))
			if it.ImageFile != "" {
				sb.WriteString(fmt.Sprintf("- **Ảnh chụp thực tế**: \n  ![Mục %d](%s)\n\n", idx+1, it.ImageFile))
			}
			sb.WriteString("---\n\n")
		}
		appendDiagnosticsMarkdown(&sb, diagMap)
		promptMD = sb.String()
	}

	if err := os.WriteFile(filepath.Join(sessionDir, "prompt.md"), []byte(promptMD), config.FeedbackFilePerm); err != nil {
		return nil, fmt.Errorf("failed to write feedback prompt: %w", err)
	}

	res := map[string]interface{}{
		"sessionId":  ts,
		"sessionDir": sessionDir,
		"promptMd":   promptMD,
		"count":      len(savedItems),
	}
	if tabID, ok := payload["tabId"]; ok && tabID != nil {
		res["tabId"] = tabID
	}
	if imageErrors > 0 {
		res["imageErrors"] = imageErrors
	}

	CheckAndNotifyFeedbackWaiters(res)

	return res, nil
}

func appendDiagnosticsMarkdown(sb *strings.Builder, diagMap map[string]interface{}) {
	if diagMap == nil {
		return
	}
	if steps, ok := diagMap["reproSteps"].([]interface{}); ok && len(steps) > 0 {
		sb.WriteString("#### 👣 Các bước thao tác tái hiện (Steps to Reproduce)\n")
		for idx, rawStep := range steps {
			if sm, ok := rawStep.(map[string]interface{}); ok {
				desc, _ := sm["description"].(string)
				if desc != "" {
					sb.WriteString(fmt.Sprintf("%d. %s\n", idx+1, desc))
				}
			}
		}
		sb.WriteString("\n")
	}
	if consoleErrs, ok := diagMap["consoleErrors"].([]interface{}); ok && len(consoleErrs) > 0 {
		sb.WriteString(fmt.Sprintf("#### 🚨 Lỗi Console / Runtime ghi nhận trên trang (%d)\n", len(consoleErrs)))
		for _, rawErr := range consoleErrs {
			if em, ok := rawErr.(map[string]interface{}); ok {
				eType, _ := em["type"].(string)
				if eType == "" {
					eType = "error"
				}
				msg, _ := em["message"].(string)
				sb.WriteString(fmt.Sprintf("- **[%s]** `%s`\n", eType, strings.ReplaceAll(msg, "`", "'")))
			}
		}
		sb.WriteString("\n")
	}
	if netErrs, ok := diagMap["networkErrors"].([]interface{}); ok && len(netErrs) > 0 {
		sb.WriteString(fmt.Sprintf("#### 🌐 Request Mạng / API thất bại (%d)\n", len(netErrs)))
		for _, rawNet := range netErrs {
			if nm, ok := rawNet.(map[string]interface{}); ok {
				method, _ := nm["method"].(string)
				urlStr, _ := nm["url"].(string)
				status := nm["status"]
				sb.WriteString(fmt.Sprintf("- **[HTTP %v]** `%s %s`\n", status, method, urlStr))
			}
		}
		sb.WriteString("\n")
	}
}

func detectImageExtension(b []byte) (string, bool) {
	// PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
	if len(b) >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4e && b[3] == 0x47 &&
		b[4] == 0x0d && b[5] == 0x0a && b[6] == 0x1a && b[7] == 0x0a {
		return "png", true
	}
	// JPEG magic bytes: FF D8 FF
	if len(b) >= 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff {
		return "jpg", true
	}
	// WebP magic bytes: RIFF....WEBP
	if len(b) >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' &&
		b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P' {
		return "webp", true
	}
	return "", false
}

func GetPendingFeedback(limit int, sessionID string, clear bool) (map[string]interface{}, error) {
	storageDir := GetFeedbackStorageDir()
	entries, err := os.ReadDir(storageDir)
	if err != nil {
		return map[string]interface{}{
			"success":       true,
			"sessionsCount": 0,
			"sessions":      []interface{}{},
			"feedbackDir":   storageDir,
			"message":       "No pending feedback found",
		}, nil
	}

	type parsedDir struct {
		name  string
		num   int64
		isNum bool
	}
	dirs := make([]parsedDir, 0, len(entries))
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		num, parseErr := strconv.ParseInt(e.Name(), 10, 64)
		dirs = append(dirs, parsedDir{name: e.Name(), num: num, isNum: parseErr == nil})
	}

	slices.SortFunc(dirs, func(a, b parsedDir) int {
		if a.isNum && b.isNum {
			if a.num > b.num {
				return -1
			}
			if a.num < b.num {
				return 1
			}
			return 0
		}
		return strings.Compare(b.name, a.name)
	})

	if limit <= 0 {
		limit = config.DefaultFeedbackListLimit
	}

	targetIDs := make([]string, 0, min(limit, len(dirs)))
	for _, d := range dirs {
		if sessionID != "" && d.name != sessionID {
			continue
		}
		targetIDs = append(targetIDs, d.name)
		if len(targetIDs) >= limit {
			break
		}
	}

	sessions := make([]map[string]interface{}, 0, len(targetIDs))
	archiveDir := filepath.Join(filepath.Dir(storageDir), config.FeedbackArchiveDirName)
	archiveReady := false
	if clear && len(targetIDs) > 0 {
		if mkErr := os.MkdirAll(archiveDir, config.FeedbackDirPerm); mkErr != nil {
			log.Printf("[Feedback] Failed to create archive dir %s: %v", archiveDir, mkErr)
		} else {
			archiveReady = true
		}
	}

	for _, id := range targetIDs {
		sDir := filepath.Join(storageDir, id)
		metaBytes, metaErr := os.ReadFile(filepath.Join(sDir, "session.json"))
		promptBytes, promptErr := os.ReadFile(filepath.Join(sDir, "prompt.md"))

		var meta map[string]interface{}
		if metaErr == nil {
			if unmarshalErr := json.Unmarshal(metaBytes, &meta); unmarshalErr != nil {
				log.Printf("[Feedback] Corrupt session.json in %s: %v", sDir, unmarshalErr)
			}
		}
		if meta == nil {
			meta = make(map[string]interface{})
		}

		meta["sessionId"] = id
		meta["sessionDir"] = sDir
		if promptErr == nil {
			meta["prompt"] = string(promptBytes)
		} else {
			meta["prompt"] = ""
		}

		sessions = append(sessions, meta)

		if archiveReady {
			if err := os.Rename(sDir, filepath.Join(archiveDir, id)); err != nil {
				log.Printf("[Feedback] Failed to archive %s: %v", sDir, err)
			}
		}
	}

	return map[string]interface{}{
		"success":       true,
		"sessionsCount": len(sessions),
		"sessions":      sessions,
		"feedbackDir":   storageDir,
	}, nil
}
