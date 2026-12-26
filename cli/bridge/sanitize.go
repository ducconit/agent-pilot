package bridge

import (
	"encoding/json"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
)

// maxSanitizeDepth caps recursion in SanitizeData for attacker-shaped payloads.
const maxSanitizeDepth = 64

// AgentSecurityNotice is appended when secrets are masked
const AgentSecurityNotice = "⚠️ [SECURITY NOTICE FOR AGENT] One or more sensitive credentials (API keys, private keys, or tokens) have been masked with asterisks (*) to protect secrets from leaking to LLM providers. Asterisks are redaction placeholders, NOT the literal key values. Do not attempt to use asterisks as credentials."

type secretPattern struct {
	name      string
	fastCheck func(string) bool
	regex     *regexp.Regexp
	replacer  func(match string, sub []string, after string) string
}

var sensitivePropRegex = regexp.MustCompile(`(?i)^(?:(?:[a-zA-Z0-9_]+_)?(?:password|passwd|passcode|secret|token|credentials)|pin|otp|(?:aws_)?secret(?:_access)?_?key|client_?secret|app_?secret|master_?key|signing_?key|api_?key|x-api-key|access_?token|auth_?token|refresh_?token|id_?token|private_?key|authorization|proxy-authorization|cookie|set-cookie)$`)
var sensitiveKvDoubleRegex = regexp.MustCompile(`(?i)(["']?(?:(?:[a-zA-Z0-9_]+_)?(?:password|passwd|passcode|secret|token|credentials)|pin|otp|(?:aws_)?secret(?:_access)?_?key|client_?secret|app_?secret|master_?key|signing_?key|api_?key|x-api-key|access_?token|auth_?token|refresh_?token|id_?token|private_?key|authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*")((?:\\[\s\S]|[^"\\\r\n])+?)(")`)
var sensitiveKvSingleRegex = regexp.MustCompile(`(?i)(["']?(?:(?:[a-zA-Z0-9_]+_)?(?:password|passwd|passcode|secret|token|credentials)|pin|otp|(?:aws_)?secret(?:_access)?_?key|client_?secret|app_?secret|master_?key|signing_?key|api_?key|x-api-key|access_?token|auth_?token|refresh_?token|id_?token|private_?key|authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*')((?:\\[\s\S]|[^'\\\r\n])+?)(')`)
var urlBasicAuthRegex = regexp.MustCompile(`(?i)(https?://[^/\s:@?#"',;<>]+:)([^@\s/?#"',;<>]+)(@)`)

func safeRunePrefix(s string, maxRunes int) string {
	if maxRunes <= 0 || s == "" {
		return ""
	}
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes])
}

func sensitiveKvReplacer(match string, sub []string, _ string) string {
	if len(sub) == 4 {
		prefix := sub[1]
		secretVal := sub[2]
		suffix := sub[3]
		if isAlreadyMaskedValue(secretVal) {
			return match
		}
		p := ""
		if len([]rune(secretVal)) >= 2 {
			p = safeRunePrefix(secretVal, 2)
		}
		return prefix + p + "******************** [MASKED_SECRET: Sensitive Field]" + suffix
	}
	return "******************** [MASKED_SECRET: Sensitive Field]"
}

var secretPatterns = []secretPattern{

	// 1. Private Keys (RSA, EC, OpenSSH, DSA, PGP, SSH2)
	{
		name:      "Private Key",
		fastCheck: func(s string) bool { return strings.Contains(s, "PRIVATE KEY") },
		regex:     regexp.MustCompile(`(?s)-----BEGIN (?:[A-Z0-9_-]+ )*PRIVATE KEY(?: BLOCK)?-----.*?-----END (?:[A-Z0-9_-]+ )*PRIVATE KEY(?: BLOCK)?-----`),
		replacer: func(match string, _ []string, _ string) string {
			lines := strings.Split(match, "\n")
			header := "-----BEGIN PRIVATE KEY-----"
			if len(lines) > 0 && strings.TrimSpace(lines[0]) != "" {
				header = strings.TrimSpace(lines[0])
			}
			footer := "-----END PRIVATE KEY-----"
			if len(lines) > 1 && strings.TrimSpace(lines[len(lines)-1]) != "" {
				footer = strings.TrimSpace(lines[len(lines)-1])
			}
			return fmt.Sprintf("%s\n******************** [MASKED_SECRET: Private Key]\n%s", header, footer)
		},
	},
	// 2. OpenAI API Keys (sk-proj-, sk-admin-, sk-svcacct-, sk-)
	{
		name:      "OpenAI API Key",
		fastCheck: func(s string) bool { return strings.Contains(s, "sk-") },
		regex:     regexp.MustCompile(`\b(?:sk-proj-[a-zA-Z0-9_-]{20,}|sk-admin-[a-zA-Z0-9_-]{20,}|sk-svcacct-[a-zA-Z0-9_-]{20,}|sk-[a-zA-Z0-9]{20,48})\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if len(prefix) > 7 {
				prefix = prefix[:7]
			}
			return prefix + "******************** [MASKED_SECRET: OpenAI API Key]"
		},
	},
	// 3. Anthropic Claude API Keys
	{
		name:      "Anthropic API Key",
		fastCheck: func(s string) bool { return strings.Contains(s, "sk-ant-") },
		regex:     regexp.MustCompile(`\bsk-ant-[a-zA-Z0-9_-]{20,}\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if len(prefix) > 7 {
				prefix = prefix[:7]
			}
			return prefix + "******************** [MASKED_SECRET: Anthropic API Key]"
		},
	},
	// 4. Google Gemini / Cloud API Keys (AIzaSy...)
	{
		name:      "Google API Key",
		fastCheck: func(s string) bool { return strings.Contains(s, "AIzaSy") },
		regex:     regexp.MustCompile(`\bAIzaSy[a-zA-Z0-9_-]{33}\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if len(prefix) > 6 {
				prefix = prefix[:6]
			}
			return prefix + "******************** [MASKED_SECRET: Google API Key]"
		},
	},
	// 5. GitHub Personal Access Tokens
	{
		name: "GitHub Token",
		fastCheck: func(s string) bool {
			return strings.Contains(s, "ghp_") || strings.Contains(s, "gho_") || strings.Contains(s, "github_pat_")
		},
		regex: regexp.MustCompile(`\b(?:ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{50,82})\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if strings.HasPrefix(match, "github_pat_") {
				prefix = "github_pat_"
			} else if len(prefix) > 4 {
				prefix = prefix[:4]
			}
			return prefix + "******************** [MASKED_SECRET: GitHub Token]"
		},
	},
	// 6. AWS Access Key IDs
	{
		name:      "AWS Access Key",
		fastCheck: func(s string) bool { return strings.Contains(s, "AKIA") || strings.Contains(s, "ASIA") },
		regex:     regexp.MustCompile(`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if len(prefix) > 4 {
				prefix = prefix[:4]
			}
			return prefix + "******************** [MASKED_SECRET: AWS Access Key]"
		},
	},
	// 7. Stripe API Keys
	{
		name:      "Stripe Key",
		fastCheck: func(s string) bool { return strings.Contains(s, "_live_") || strings.Contains(s, "_test_") },
		regex:     regexp.MustCompile(`\b(?:sk|pk|rk)_(?:live|test)_[0-9a-zA-Z]{24,}\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if len(prefix) > 8 {
				prefix = prefix[:8]
			}
			return prefix + "******************** [MASKED_SECRET: Stripe Key]"
		},
	},
	// 8. Slack Tokens
	{
		name:      "Slack Token",
		fastCheck: func(s string) bool { return strings.Contains(s, "xox") },
		regex:     regexp.MustCompile(`\bxox[baprs]-[0-9a-zA-Z-]{10,}\b`),
		replacer: func(match string, _ []string, _ string) string {
			prefix := match
			if len(prefix) > 5 {
				prefix = prefix[:5]
			}
			return prefix + "******************** [MASKED_SECRET: Slack Token]"
		},
	},
	// 9. JSON Web Tokens (JWT)
	{
		name:      "JWT Token",
		fastCheck: func(s string) bool { return strings.Contains(s, "eyJ") && strings.Count(s, ".") >= 2 },
		regex:     regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b`),
		replacer: func(_ string, _ []string, _ string) string {
			return "eyJ******************** [MASKED_SECRET: JWT Token]"
		},
	},
	// 10. HTTP Authorization Bearer Tokens
	{
		name:      "Bearer Token",
		fastCheck: func(s string) bool { return strings.Contains(strings.ToLower(s), "bearer") },
		regex:     regexp.MustCompile(`(?i)\bBearer\s+([A-Za-z0-9-_.+/=]{20,})\b`),
		replacer: func(match string, _ []string, _ string) string {
			parts := strings.Fields(match)
			token := ""
			if len(parts) > 1 {
				token = parts[1]
			}
			prefix := token
			if len(prefix) > 4 {
				prefix = prefix[:4]
			}
			return fmt.Sprintf("Bearer %s******************** [MASKED_SECRET: Bearer Token]", prefix)
		},
	},
	// 11. URL Basic Auth Credentials (https://user:password@host)
	{
		name:      "URL Basic Auth",
		fastCheck: func(s string) bool { return strings.Contains(s, "://") && strings.IndexByte(s, '@') >= 0 },
		regex:     urlBasicAuthRegex,
		replacer: func(match string, sub []string, _ string) string {
			if len(sub) == 4 {
				if isAlreadyMaskedValue(sub[2]) {
					return match
				}
				return sub[1] + "******************** [MASKED_SECRET: URL Basic Auth]" + sub[3]
			}
			return match
		},
	},
	// 12. URL Query Parameters
	{
		name: "URL Secret Parameter",
		fastCheck: func(s string) bool {
			return strings.IndexByte(s, '=') >= 0 && (strings.IndexByte(s, '?') >= 0 || strings.IndexByte(s, '&') >= 0)
		},
		regex: regexp.MustCompile(`(?i)([?&](?:api_?key|apikey|access_?token|auth_?token|token|password|passwd|secret|refresh_?token)=)([^&\s]{6,})`),
		replacer: func(match string, sub []string, after string) string {
			if len(sub) == 3 {
				val := sub[2]
				if val == "********************" && strings.HasPrefix(after, " [MASKED_SECRET:") {
					return match
				}
				if isAlreadyMaskedValue(val) {
					return match
				}
				return sub[1] + "******************** [MASKED_SECRET: URL Parameter]"
			}
			idx := strings.Index(match, "=")
			if idx != -1 {
				return match[:idx+1] + "******************** [MASKED_SECRET: URL Parameter]"
			}
			return match
		},
	},
	// 13. Sensitive Key-Value ("password": "..." and 'password': '...')
	{
		name: "Sensitive Key-Value",
		fastCheck: func(s string) bool {
			return strings.IndexByte(s, '"') >= 0 && (strings.IndexByte(s, ':') >= 0 || strings.IndexByte(s, '=') >= 0)
		},
		regex:    sensitiveKvDoubleRegex,
		replacer: sensitiveKvReplacer,
	},
	{
		name: "Sensitive Key-Value",
		fastCheck: func(s string) bool {
			return strings.IndexByte(s, '\'') >= 0 && (strings.IndexByte(s, ':') >= 0 || strings.IndexByte(s, '=') >= 0)
		},
		regex:    sensitiveKvSingleRegex,
		replacer: sensitiveKvReplacer,
	},
}

var alreadyMaskedRegex = regexp.MustCompile(`^[a-zA-Z0-9_-]{0,16}\*{20} \[MASKED_SECRET: [^\]]+\]$`)

func isAlreadyMaskedValue(val string) bool {
	return alreadyMaskedRegex.MatchString(strings.TrimSpace(val))
}

func replaceWithContext(re *regexp.Regexp, input string, fn func(match string, sub []string, after string) string) string {
	indices := re.FindAllStringSubmatchIndex(input, -1)
	if len(indices) == 0 {
		return input
	}
	var sb strings.Builder
	sb.Grow(len(input))
	cursor := 0
	for _, loc := range indices {
		start, end := loc[0], loc[1]
		sb.WriteString(input[cursor:start])
		sub := make([]string, len(loc)/2)
		for i := 0; i < len(loc); i += 2 {
			if loc[i] >= 0 && loc[i+1] >= 0 {
				sub[i/2] = input[loc[i]:loc[i+1]]
			}
		}
		sb.WriteString(fn(input[start:end], sub, input[end:]))
		cursor = end
	}
	sb.WriteString(input[cursor:])
	return sb.String()
}

// MaskString inspects a single string and masks any secret patterns found.
func MaskString(text string) (string, bool, []string) {
	if len(text) < 6 || strings.HasPrefix(text, "data:image/") || isAlreadyMaskedValue(text) {
		return text, false, nil
	}

	result := text
	masked := false
	var types []string

	for _, p := range secretPatterns {
		if p.fastCheck != nil && !p.fastCheck(result) {
			continue
		}
		result = replaceWithContext(p.regex, result, func(m string, sub []string, after string) string {
			if isAlreadyMaskedValue(m) {
				return m
			}
			replaced := p.replacer(m, sub, after)
			if replaced != m {
				masked = true
				types = append(types, p.name)
			}
			return replaced
		})
	}

	return result, masked, types
}

// SanitizeData recursively inspects and masks sensitive keys in map or slice payloads.
// Recursion is depth-capped: even though the JSON decoder already rejects nesting
// beyond 10k levels, an explicit limit keeps attacker-shaped payloads cheap and
// makes the bound obvious to future readers.
func SanitizeData(data interface{}, isEnabled bool) interface{} {
	if !isEnabled || data == nil {
		return data
	}

	totalMasked := 0
	allTypes := make(map[string]bool)

	var walk func(val interface{}, keyContext string, isSensitiveKey bool, depth int) (interface{}, bool)
	walk = func(val interface{}, keyContext string, isSensitiveKey bool, depth int) (interface{}, bool) {
		if val == nil {
			return nil, false
		}
		if depth > maxSanitizeDepth {
			return fmt.Sprintf("[SANITIZE_MAX_DEPTH_EXCEEDED: >%d]", maxSanitizeDepth), true
		}

		switch v := val.(type) {
		case string:
			if isSensitiveKey && len(v) >= 1 && !isAlreadyMaskedValue(v) {
				totalMasked++
				allTypes["Field:"+keyContext] = true
				prefix := safeRunePrefix(v, 2)
				return fmt.Sprintf("%s******************** [MASKED_SECRET: %s]", prefix, keyContext), true
			}
			maskedText, didMask, tList := MaskString(v)
			if didMask {
				totalMasked += len(tList)
				for _, t := range tList {
					allTypes[t] = true
				}
				return maskedText, true
			}
			return v, false

		case int, int32, int64, uint, uint64, float32, float64, json.Number:
			if isSensitiveKey {
				totalMasked++
				allTypes["Field:"+keyContext] = true
				return fmt.Sprintf("******************** [MASKED_SECRET: %s]", keyContext), true
			}
			return v, false

		case map[string]interface{}:
			// Copy-on-write: avoid allocating a new map when no descendant changes.
			var copyMap map[string]interface{}
			for k, item := range v {
				childSensitive := k != "" && sensitivePropRegex.MatchString(k)
				next, changed := walk(item, k, childSensitive, depth+1)
				if changed {
					if copyMap == nil {
						copyMap = maps.Clone(v)
					}
					copyMap[k] = next
				}
			}
			if copyMap != nil {
				return copyMap, true
			}
			return v, false

		case []interface{}:
			// Copy-on-write: avoid allocating a new slice when no element changes.
			var copySlice []interface{}
			for i, item := range v {
				next, changed := walk(item, keyContext, isSensitiveKey, depth+1)
				if changed {
					if copySlice == nil {
						copySlice = make([]interface{}, len(v))
						copy(copySlice[:i], v[:i])
					}
					copySlice[i] = next
				} else if copySlice != nil {
					copySlice[i] = item
				}
			}
			if copySlice != nil {
				return copySlice, true
			}
			return v, false

		default:
			return val, false
		}
	}

	sanitized, _ := walk(data, "", false, 0)

	if totalMasked > 0 {
		switch m := sanitized.(type) {
		case string:
			return fmt.Sprintf("%s\n\n%s", m, AgentSecurityNotice)
		case map[string]interface{}:
			typeList := make([]string, 0, len(allTypes))
			for t := range allTypes {
				typeList = append(typeList, t)
			}
			slices.Sort(typeList)
			m["_securityNotice"] = AgentSecurityNotice
			m["_maskedCount"] = totalMasked
			m["_maskedTypes"] = typeList
			return m
		}
	}

	return sanitized
}
