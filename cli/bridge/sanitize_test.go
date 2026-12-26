package bridge

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMaskStringSecrets(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		expected string
	}{
		{
			name:     "OpenAI Key",
			input:    "sk-proj-1234567890abcdefghijklmnopqrstuvwxyz",
			expected: "sk-proj******************** [MASKED_SECRET: OpenAI API Key]",
		},
		{
			name:     "Anthropic Key",
			input:    "sk-ant-1234567890abcdefghijklmnopqrstuvwxyz",
			expected: "sk-ant-******************** [MASKED_SECRET: Anthropic API Key]",
		},
		{
			name:     "Google Key",
			input:    "AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ0123456",
			expected: "AIzaSy******************** [MASKED_SECRET: Google API Key]",
		},
		{
			name:     "GitHub Token",
			input:    "ghp_1234567890abcdefghijklmnopqrstuvwxyz",
			expected: "ghp_******************** [MASKED_SECRET: GitHub Token]",
		},
		{
			name:     "AWS Access Key",
			input:    "AKIAIOSFODNN7EXAMPLE",
			expected: "AKIA******************** [MASKED_SECRET: AWS Access Key]",
		},
		{
			name:     "Stripe Key",
			input:    "sk_live_1234567890abcdefghijklmnopqrstuvwxyz",
			expected: "sk_live_******************** [MASKED_SECRET: Stripe Key]",
		},
		{
			name:     "Slack Token",
			input:    "xoxb-1234567890-abcdefghijklmnop",
			expected: "xoxb-******************** [MASKED_SECRET: Slack Token]",
		},
		{
			name:     "JWT Token",
			input:    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
			expected: "eyJ******************** [MASKED_SECRET: JWT Token]",
		},
		{
			name:     "Bearer Token",
			input:    "Bearer secret_bearer_token_1234567890_abcdef",
			expected: "Bearer secr******************** [MASKED_SECRET: Bearer Token]",
		},
		{
			name:     "URL Basic Auth with encoded special characters",
			input:    "https://lagom:Lagom%26%262026@lagom.sphoton.com/vi",
			expected: "https://lagom:******************** [MASKED_SECRET: URL Basic Auth]@lagom.sphoton.com/vi",
		},
		{
			name:     "URL Param",
			input:    "https://example.com/api?api_key=my_secret_key_123456&user=alice",
			expected: "https://example.com/api?api_key=******************** [MASKED_SECRET: URL Parameter]&user=alice",
		},
		{
			name:     "Sensitive Key-Value in Raw JSON String",
			input:    `{"password": "super_secret_password_123"}`,
			expected: `{"password": "su******************** [MASKED_SECRET: Sensitive Field]"}`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			res, masked, _ := MaskString(tt.input)
			if !masked {
				t.Fatalf("expected string to be masked, got masked=false")
			}
			if res != tt.expected {
				t.Fatalf("expected:\n%s\ngot:\n%s", tt.expected, res)
			}
		})
	}

	nonSecretURLs := []string{
		"https://example.com:8443/profile/user@domain.com",
		"https://example.com:8443?user=alice@domain.com",
		`{"origin":"http://localhost:3000","email":"alice@domain.com"}`,
	}
	for _, raw := range nonSecretURLs {
		if res, masked, _ := MaskString(raw); masked || res != raw {
			t.Fatalf("expected non-secret URL/JSON %q to remain untouched, got %q (masked=%v)", raw, res, masked)
		}
	}
}

func TestSanitizeDataMap(t *testing.T) {
	data := map[string]interface{}{
		"normal":   "Hello world",
		"password": "super_secret_password_123",
		"nested": map[string]interface{}{
			"apiKey": "AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ0123456",
		},
	}

	sanitized := SanitizeData(data, true).(map[string]interface{})
	if sanitized["_securityNotice"] != AgentSecurityNotice {
		t.Fatalf("expected _securityNotice to be set")
	}
	if !strings.Contains(sanitized["password"].(string), "[MASKED_SECRET: password]") {
		t.Fatalf("expected password to be masked")
	}
	nested := sanitized["nested"].(map[string]interface{})
	if !strings.Contains(nested["apiKey"].(string), "[MASKED_SECRET") {
		t.Fatalf("expected nested apiKey to be masked")
	}
}

func TestSanitizeDataDisabled(t *testing.T) {
	data := map[string]interface{}{
		"password": "plain_password_123",
	}
	bypassed := SanitizeData(data, false).(map[string]interface{})
	if bypassed["password"] != "plain_password_123" {
		t.Fatalf("expected password to not be masked when disabled")
	}
}

func TestOriginValidation(t *testing.T) {
	if !IsOriginAllowed("") {
		t.Fatalf("empty origin should be allowed")
	}
	if !IsOriginAllowed("chrome-extension://abcdefghijklm") {
		t.Fatalf("chrome-extension should be allowed")
	}
	if !IsOriginAllowed("http://localhost:3000") {
		t.Fatalf("http://localhost:3000 should be allowed")
	}
	if !IsOriginAllowed("https://localhost:8443") {
		t.Fatalf("https://localhost:8443 should be allowed")
	}
	if !IsOriginAllowed("http://127.0.0.1:8080") {
		t.Fatalf("http://127.0.0.1:8080 should be allowed")
	}
	if IsOriginAllowed("http://evil.com") {
		t.Fatalf("evil.com should be rejected")
	}
	if IsOriginAllowed("https://malicious.localhost.com") {
		t.Fatalf("subdomain of localhost on external web should be rejected")
	}
	if IsOriginAllowed("file://localhost/etc/passwd") {
		t.Fatalf("non-HTTP file://localhost origin should be rejected")
	}
	if IsOriginAllowed("ftp://127.0.0.1/data") {
		t.Fatalf("non-HTTP ftp://127.0.0.1 origin should be rejected")
	}
}

func TestMaskStringPreservesValidJSON(t *testing.T) {
	rawJSON := `{"username": "admin", "password": "super_secret_password_123", "active": true}`
	masked, changed, _ := MaskString(rawJSON)
	if !changed {
		t.Fatalf("expected rawJSON to be masked")
	}
	var parsed map[string]interface{}
	if err := json.Unmarshal([]byte(masked), &parsed); err != nil {
		t.Fatalf("masked JSON string is malformed: %v\nOutput was: %s", err, masked)
	}
	if !strings.Contains(parsed["password"].(string), "[MASKED_SECRET: Sensitive Field]") {
		t.Fatalf("expected password to contain masked secret notice")
	}
	if parsed["username"] != "admin" {
		t.Fatalf("expected username to remain intact")
	}
}

func TestSanitizeDataHeaderKeysAndShortValues(t *testing.T) {
	data := map[string]interface{}{
		"headers": map[string]interface{}{
			"Authorization": "Basic dXNlcjpwYXNzd29yZA==",
			"Cookie":        "session=abc",
			"x-api-key":     "zz",
			"set-cookie":    "token=xyz",
		},
		"password": "abc",
	}

	res, ok := SanitizeData(data, true).(map[string]interface{})
	if !ok {
		t.Fatalf("expected sanitized map result")
	}
	headers, _ := res["headers"].(map[string]interface{})
	for _, key := range []string{"Authorization", "Cookie", "x-api-key", "set-cookie"} {
		value, _ := headers[key].(string)
		if !strings.Contains(value, "[MASKED_SECRET") {
			t.Fatalf("expected header %q to be masked, got %q", key, value)
		}
	}
	password, _ := res["password"].(string)
	if !strings.Contains(password, "[MASKED_SECRET") {
		t.Fatalf("expected short password value to be masked, got %q", password)
	}
}

func TestMaskStringQuotedValueWithSpaces(t *testing.T) {
	input := `const payload = { "password": "my secret pw" };`
	masked, changed, _ := MaskString(input)
	if !changed {
		t.Fatalf("expected quoted secret with spaces to be masked")
	}
	if strings.Contains(masked, "my secret pw") {
		t.Fatalf("secret value leaked: %s", masked)
	}
	if !strings.Contains(masked, "[MASKED_SECRET: Sensitive Field]") {
		t.Fatalf("expected masked marker in output: %s", masked)
	}
}

func TestSanitizeDataErrorStrings(t *testing.T) {
	masked, ok := SanitizeData("authorization failed with sk-proj-1234567890abcdefghijklmnop", true).(string)
	if !ok {
		t.Fatalf("expected string result")
	}
	if strings.Contains(masked, "sk-proj-1234567890abcdefghijklmnop") {
		t.Fatalf("error string leaked the secret: %s", masked)
	}
}

func TestSanitizeDataDepthCap(t *testing.T) {
	// Build a payload deeper than maxSanitizeDepth; the walker must stop instead
	// of recursing without bound on attacker-shaped data.
	deep := map[string]interface{}{"password": "top-secret-value"}
	for i := 0; i < maxSanitizeDepth+10; i++ {
		deep = map[string]interface{}{"nested": deep}
	}

	result, ok := SanitizeData(deep, true).(map[string]interface{})
	if !ok {
		t.Fatalf("expected a map result, got %T", SanitizeData(deep, true))
	}

	// Walk down until the cap marker appears; it must exist before we reach the leaf.
	foundMarker := false
	current := result
	for i := 0; i < maxSanitizeDepth+10; i++ {
		next, ok := current["nested"]
		if !ok {
			break
		}
		if marker, isString := next.(string); isString && strings.Contains(marker, "SANITIZE_MAX_DEPTH_EXCEEDED") {
			foundMarker = true
			break
		}
		current, ok = next.(map[string]interface{})
		if !ok {
			break
		}
	}
	if !foundMarker {
		t.Fatalf("expected depth-cap marker at depth > %d", maxSanitizeDepth)
	}
}

func TestSanitizeDataBypassPrevention(t *testing.T) {
	// A string containing "[MASKED_SECRET" decoy text alongside a real secret must still mask the real secret.
	decoyPlusSecret := "Decoy [MASKED_SECRET: fake] and real key sk-proj-1234567890abcdefghijklmnopqrstuvwxyz"
	maskedStr, changed, _ := MaskString(decoyPlusSecret)
	if !changed {
		t.Fatalf("expected real secret alongside decoy marker to be masked")
	}
	if strings.Contains(maskedStr, "sk-proj-1234567890abcdefghijklmnopqrstuvwxyz") {
		t.Fatalf("real OpenAI key leaked when decoy marker was present: %s", maskedStr)
	}
	if !strings.Contains(maskedStr, "[MASKED_SECRET: OpenAI API Key]") {
		t.Fatalf("expected OpenAI API Key mask marker, got: %s", maskedStr)
	}

	// Sensitive keyContext with decoy marker or numeric PIN must be masked.
	payload := map[string]interface{}{
		"password": "my_real_password [MASKED_SECRET",
		"pin":      948321,
	}
	sanitized := SanitizeData(payload, true).(map[string]interface{})
	if strings.Contains(sanitized["password"].(string), "my_real_password") {
		t.Fatalf("password with decoy substring leaked: %v", sanitized["password"])
	}
	if !strings.Contains(sanitized["pin"].(string), "[MASKED_SECRET: pin]") {
		t.Fatalf("numeric pin was not masked: %v", sanitized["pin"])
	}
}

func TestSanitizeSyncedPatternsAndCopyOnWrite(t *testing.T) {
	// 1. Synced patterns from JS secret-sanitizer.js
	cases := []struct {
		name  string
		input string
	}{
		{"OpenAI svcacct key", "sk-svcacct-1234567890abcdefghijklmnopqrstuvwxyz"},
		{"URL refresh_token param", "https://example.com/oauth?refresh_token=super_secret_refresh_12345"},
		{"PGP PRIVATE KEY BLOCK", "-----BEGIN PGP PRIVATE KEY BLOCK-----\nsecretbody\n-----END PGP PRIVATE KEY BLOCK-----"},
		{"KV db_password", `{"db_password": "pg_secret_value"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			masked, didMask, _ := MaskString(tc.input)
			if !didMask || !strings.Contains(masked, "[MASKED_SECRET") {
				t.Fatalf("expected %s to be masked, got %q (masked=%v)", tc.name, masked, didMask)
			}
		})
	}

	fieldPayload := map[string]interface{}{
		"aws_secret_access_key": "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
		"db_password":           "s3cr3t",
		"signing_key":           "hmac-key-value",
		"refresh_token":         "rt_1234567890",
	}
	sanitizedFields := SanitizeData(fieldPayload, true).(map[string]interface{})
	for k, orig := range fieldPayload {
		if sanitizedFields[k] == orig || !strings.Contains(sanitizedFields[k].(string), "[MASKED_SECRET") {
			t.Fatalf("expected field %q to be masked, got %v", k, sanitizedFields[k])
		}
		// Original map must not be mutated
		if fieldPayload[k] != orig {
			t.Fatalf("original map mutated for key %q", k)
		}
	}

	// 2. Copy-on-write: unchanged nested map/slice returns same backing map/slice
	cleanSlice := []interface{}{"alpha", "beta", map[string]interface{}{"ok": true}}
	cleanMap := map[string]interface{}{"items": cleanSlice, "count": 2}
	outMap := SanitizeData(cleanMap, true).(map[string]interface{})
	outMap["cowCheck"] = 1
	if cleanMap["cowCheck"] != 1 {
		t.Fatal("expected copy-on-write to return original map unchanged when no secret is present")
	}
	delete(cleanMap, "cowCheck")
}

func TestSanitizeDataMapPreservesAllUnchangedKeys(t *testing.T) {
	input := map[string]interface{}{
		"secret_token": "top-secret-value-123456",
	}
	for i := 0; i < 25; i++ {
		input[string(rune('a'+i))+"_field"] = i
	}
	for iter := 0; iter < 50; iter++ {
		out := SanitizeData(input, true).(map[string]interface{})
		for i := 0; i < 25; i++ {
			k := string(rune('a'+i)) + "_field"
			v, ok := out[k]
			if !ok || v != i {
				t.Fatalf("iter %d: key %q missing or altered: ok=%v v=%v", iter, k, ok, v)
			}
		}
		if !strings.Contains(out["secret_token"].(string), "[MASKED_SECRET") {
			t.Fatalf("iter %d: secret_token not masked", iter)
		}
	}
}

func TestMaskStringIdempotencyAndEdgeCases(t *testing.T) {
	ghPat := "github_pat_11ABCDEFG01234567890_abcdefghijklmnopqrstuvwxyz01234567890123456789"
	idempotentCases := []struct {
		name  string
		input string
	}{
		{"URL param double pass", "https://example.com/api?token=secret123456&user=bob"},
		{"GitHub PAT JSON double pass", `{"token": "` + ghPat + `"}`},
		{"KV with commas", `{"cookie": "a=1, b=2, c=3"}`},
		{"KV with escaped quotes", `{"password": "my\"escaped\"pw"}`},
		{"KV with opposite quote", `{"password": "my'pass"}`},
		{"KV with single quotes", `{'password': 'my"pass,123'}`},
	}
	for _, tc := range idempotentCases {
		t.Run(tc.name, func(t *testing.T) {
			once, didMask, _ := MaskString(tc.input)
			if !didMask {
				t.Fatalf("expected first pass to mask %q", tc.input)
			}
			twice, didMaskTwice, _ := MaskString(once)
			if didMaskTwice || twice != once {
				t.Fatalf("expected idempotent second pass.\nonce:  %s\ntwice: %s\ndidMaskTwice=%v", once, twice, didMaskTwice)
			}
		})
	}

	// Ensure UTF-8 multibyte secrets never get split mid-rune.
	utf8Res := SanitizeData(map[string]interface{}{"password": "mật_khẩu_bí_mật"}, true).(map[string]interface{})
	pw := utf8Res["password"].(string)
	if !strings.HasPrefix(pw, "mậ****") || strings.Contains(pw, "\uFFFD") {
		t.Fatalf("unexpected UTF-8 prefix masking result: %q", pw)
	}
	if !strings.HasPrefix(func() string { s, _, _ := MaskString(ghPat); return s }(), "github_pat_********************") {
		t.Fatalf("expected github_pat_ prefix parity with JS sanitizer")
	}
}
