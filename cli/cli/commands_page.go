// commands_page.go holds the Cobra constructors for the navigation/interaction/
// page commands registered on the root (root.go): open, navigate, click, type,
// hover, drag, key, wait, upload, dialog, evaluate, snapshot, fill, busy,
// session, screenshot, inspect and tabs.
//
// Each command disables Cobra/pflag parsing and reuses the existing parsers and
// Exec* helpers unchanged, so the stdout/stderr text and exit codes are
// identical to the old dispatch switch. The pflag declarations exist purely so
// `agent-pilot <cmd> --help` lists the supported flags.

package cli

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/spf13/cobra"
)

func registerInlineWaitPflags(cmd *cobra.Command) {
	f := cmd.Flags()
	f.Int("wait", 0, "Milliseconds to wait/sleep after action (alias: --sleep)")
	f.Int("sleep", 0, "Milliseconds to sleep after action")
	f.String("wait-for", "", "CSS selector or @ref to wait for after action")
	f.String("wait-text", "", "Text to wait for on the page after action")
	f.Bool("settle", false, "Wait for DOM mutations to settle (MutationObserver quiet window)")
	f.Int("quiet-ms", 150, "Quiet window in ms for --settle (implies --settle)")
	f.Int("settle-timeout", 2500, "Max wait in ms for --settle before returning gracefully")
	f.Bool("include-snapshot", false, "Capture and return interactive snapshot after action")
	f.Bool("snapshot-diff", false, "Capture and return compact delta snapshot after action (implies --include-snapshot)")
}

func newOpenCommand() *cobra.Command {
	cmd := newLeafCommand("open", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "active", IsBool: true},
			FlagDef{Name: "reuse", IsBool: true},
			FlagDef{Name: "new-tab", IsBool: true},
			FlagDef{Name: "context-id", Aliases: []string{"context"}},
			FlagDef{Name: "isolated-context", Aliases: []string{"isolated"}},
			FlagDef{Name: "headless", IsBool: true},
			FlagDef{Name: "username", Aliases: []string{"user", "u"}},
			FlagDef{Name: "password", Aliases: []string{"pass"}},
			FlagDef{Name: "init-script"},
			FlagDef{Name: "beforeunload", Aliases: []string{"handle-beforeunload"}},
			FlagDef{Name: "timeout", Aliases: []string{"load-timeout"}},
			FlagDef{Name: "format"},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) < 1 {
			fmt.Println("Sử dụng: agent-pilot open <url> [--tab <id>] [--reuse] [--new-tab] [--active] [--context <contextId>] [--isolated <name>] [--headless] [--format json] [--timeout <ms>] [--user <username>] [--password <password>] [--init-script <js>] [--beforeunload accept|decline] [--include-snapshot] [--wait <ms>] [--wait-for <selector>] [--wait-text <text>]")
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		timeoutMs, err := cmdArgs.Int("timeout", 0)
		if err != nil || timeoutMs < 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: giá trị timeout không hợp lệ: %v\n", cmdArgs.Flags["timeout"])
			return errUsage
		}
		extra := map[string]interface{}{}
		if tabID != nil {
			extra["tabId"] = tabID
		}
		if _, hasActive := cmdArgs.Flags["active"]; hasActive {
			extra["explicitActive"] = true
		}
		if cmdArgs.Bool("new-tab") {
			extra["newTab"] = true
		} else if cmdArgs.Bool("reuse") {
			extra["reuse"] = true
		}
		if cid := cmdArgs.String("context-id", ""); cid != "" {
			extra["contextId"] = cid
		}
		if ic := cmdArgs.String("isolated-context", ""); ic != "" {
			extra["isolatedContext"] = ic
		}
		if _, hasHeadless := cmdArgs.Flags["headless"]; hasHeadless {
			extra["headless"] = cmdArgs.Bool("headless")
		}
		if u := cmdArgs.String("username", ""); u != "" {
			extra["username"] = u
		}
		if p := cmdArgs.String("password", ""); p != "" {
			extra["password"] = p
		}
		if initJS := cmdArgs.String("init-script", ""); initJS != "" {
			extra["initScript"] = initJS
		}
		if bu := cmdArgs.String("beforeunload", ""); bu != "" {
			extra["handleBeforeUnload"] = bu
		}
		if timeoutMs > 0 {
			extra["loadTimeout"] = timeoutMs
			extra["timeoutMs"] = timeoutMs
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		extra["format"] = cmdArgs.String("format", "")
		if err := ExecOpen(cmdArgs.Positional[0], cmdArgs.Bool("active"), extra); err != nil {
			return fmt.Errorf("❌ Error: %v", err)
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Reuse and navigate existing tab ID instead of creating a new tab")
	f.Bool("reuse", false, "Reuse an existing open tab owned by this agent session (default on when agentId is set)")
	f.Bool("new-tab", false, "Force opening a separate new tab instead of reusing an existing session tab")
	f.Bool("active", false, "Make tab active (interrupts user focus; avoid unless required)")
	f.String("context-id", "", "Optional isolated DevTools context ID")
	f.String("isolated-context", "", "Optional named isolated session (creates if missing)")
	f.Bool("headless", false, "Launch first managed isolated browser headlessly")
	f.StringP("user", "u", "", "Optional HTTP Basic Auth username")
	f.String("password", "", "Optional HTTP Basic Auth password")
	f.String("init-script", "", "JavaScript to evaluate on new document")
	f.String("beforeunload", "", "Auto-handle beforeunload dialog: accept or decline")
	f.Int("timeout", 0, "Page load timeout in milliseconds")
	f.String("format", "text", "Output format: text or json")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newNavigateCommand() *cobra.Command {
	cmd := newLeafCommand("navigate", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "action"},
			FlagDef{Name: "ignore-cache", IsBool: true},
			FlagDef{Name: "init-script"},
			FlagDef{Name: "beforeunload", Aliases: []string{"handle-beforeunload"}},
			FlagDef{Name: "username", Aliases: []string{"user", "u"}},
			FlagDef{Name: "password", Aliases: []string{"pass"}},
			FlagDef{Name: "timeout", Aliases: []string{"load-timeout"}},
			FlagDef{Name: "format"},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		navAction := strings.ToLower(strings.TrimSpace(cmdArgs.String("action", "")))
		targetURL := ""
		if len(cmdArgs.Positional) > 0 {
			firstLower := strings.ToLower(strings.TrimSpace(cmdArgs.Positional[0]))
			if navAction == "" && (firstLower == "back" || firstLower == "forward" || firstLower == "reload") {
				navAction = firstLower
			} else {
				targetURL = cmdArgs.Positional[0]
			}
		}
		if targetURL == "" && navAction != "back" && navAction != "forward" && navAction != "reload" {
			fmt.Println("Sử dụng: agent-pilot navigate <url|back|forward|reload> [--tab <id>] [--action url|back|forward|reload] [--ignore-cache] [--init-script <js>] [--beforeunload accept|decline] [--timeout <ms>] [--user <username>] [--password <password>] [--include-snapshot] [--wait <ms>] [--wait-for <selector>] [--wait-text <text>]")
			return errUsage
		}
		timeoutMs, err := cmdArgs.Int("timeout", 0)
		if err != nil || timeoutMs < 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: giá trị timeout không hợp lệ: %v\n", cmdArgs.Flags["timeout"])
			return errUsage
		}
		extra := map[string]interface{}{}
		if navAction != "" {
			extra["action"] = navAction
		}
		if cmdArgs.Bool("ignore-cache") {
			extra["ignoreCache"] = true
		}
		if initJS := cmdArgs.String("init-script", ""); initJS != "" {
			extra["initScript"] = initJS
		}
		if bu := cmdArgs.String("beforeunload", ""); bu != "" {
			extra["handleBeforeUnload"] = bu
		}
		if u := cmdArgs.String("username", ""); u != "" {
			extra["username"] = u
		}
		if p := cmdArgs.String("password", ""); p != "" {
			extra["password"] = p
		}
		if timeoutMs > 0 {
			extra["loadTimeout"] = timeoutMs
			extra["timeoutMs"] = timeoutMs
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		extra["format"] = cmdArgs.String("format", "")
		if err := ExecNavigate(targetURL, tabID, extra); err != nil {
			return fmt.Errorf("❌ Error: %v", err)
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.String("action", "url", "Navigation action: url|back|forward|reload")
	f.Bool("ignore-cache", false, "Bypass cache when reloading")
	f.String("init-script", "", "JavaScript to evaluate on new document")
	f.String("beforeunload", "", "Auto-handle beforeunload dialog: accept or decline")
	f.StringP("user", "u", "", "Optional HTTP Basic Auth username")
	f.String("password", "", "Optional HTTP Basic Auth password")
	f.Int("timeout", 0, "Page load timeout in milliseconds")
	f.String("format", "text", "Output format: text or json")
	registerInlineWaitPflags(cmd)
	return cmd
}

func runCloseCommand(args []string) error {
	cmdArgs, err := parseCmdArgs(args, []FlagDef{
		{Name: "tab", Aliases: []string{"t"}},
		{Name: "all", Aliases: []string{"a"}, IsBool: true},
		{Name: "format"},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
		return errUsage
	}
	format := cmdArgs.String("format", "")
	if format == "" {
		format = getCLIOutputFormat()
	}
	if format == "" {
		format = "text"
	}
	if cmdArgs.Bool("all") {
		if err := ExecCloseAll(format); err != nil {
			return fmt.Errorf("❌ Error: %w", err)
		}
		return nil
	}
	tabID, err := cmdArgs.TabID()
	if err != nil {
		fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
		return errUsage
	}
	var tabIDs []int
	seen := make(map[int]struct{})
	if id, ok := tabID.(int); ok && id > 0 {
		seen[id] = struct{}{}
		tabIDs = append(tabIDs, id)
	}
	for _, pos := range cmdArgs.Positional {
		if strings.EqualFold(strings.TrimSpace(pos), "all") {
			if err := ExecCloseAll(format); err != nil {
				return fmt.Errorf("❌ Error: %w", err)
			}
			return nil
		}
		parsed, convErr := strconv.Atoi(strings.TrimSpace(pos))
		if convErr != nil || parsed <= 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: invalid tab ID: %s\n", pos)
			return errUsage
		}
		if _, exists := seen[parsed]; !exists {
			seen[parsed] = struct{}{}
			tabIDs = append(tabIDs, parsed)
		}
	}
	if len(tabIDs) > 1 {
		if err := ExecCloseMultiple(tabIDs, format); err != nil {
			return fmt.Errorf("❌ Error: %w", err)
		}
		return nil
	}
	var singleTab interface{}
	if len(tabIDs) == 1 {
		singleTab = tabIDs[0]
	}
	if err := ExecClose(singleTab, map[string]interface{}{"format": format}); err != nil {
		return fmt.Errorf("❌ Error: %w", err)
	}
	return nil
}

func newCloseCommand() *cobra.Command {
	cmd := newLeafCommand("close", []string{"close-tab"}, runCloseCommand)
	cmd.Flags().IntP("tab", "t", 0, "Target tab ID in Agent Pilot group to close")
	cmd.Flags().BoolP("all", "a", false, "Close all open tabs in the Agent Pilot group")
	cmd.Flags().String("format", "text", "Output format: text or json")
	return cmd
}

func newClickCommand() *cobra.Command {
	cmd := newLeafCommand("click", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "x"},
			FlagDef{Name: "y"},
			FlagDef{Name: "via"},
			FlagDef{Name: "dblclick", Aliases: []string{"double-click", "double"}, IsBool: true},
			FlagDef{Name: "button"},
			FlagDef{Name: "format"},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		x, err := cmdArgs.Float("x", 0)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		y, err := cmdArgs.Float("y", 0)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		selector := ""
		if len(cmdArgs.Positional) > 0 {
			selector = cmdArgs.Positional[0]
		}
		extra := map[string]interface{}{}
		if cmdArgs.Bool("dblclick") {
			extra["dblClick"] = true
			extra["clickCount"] = 2
		}
		if btn := cmdArgs.String("button", ""); btn != "" {
			extra["button"] = btn
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		extra["format"] = cmdArgs.String("format", "")
		if err := ExecClick(selector, x, y, cmdArgs.String("via", "synthetic"), tabID, extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.Float64("x", 0, "X coordinate (with --y)")
	f.Float64("y", 0, "Y coordinate (with --x)")
	f.String("via", "synthetic", "Input backend: synthetic|cdp|auto")
	f.Bool("dblclick", false, "Perform double-click")
	f.String("button", "left", "Mouse button: left|right|middle")
	f.String("format", "text", "Output format: text or json")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newTypeCommand() *cobra.Command {
	cmd := newLeafCommand("type", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "clear", IsBool: true},
			FlagDef{Name: "enter", IsBool: true},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) < 2 {
			fmt.Println("Sử dụng: agent-pilot type <selector> <text> [--clear] [--enter] [--wait <ms>] [--tab <id>]")
			return errUsage
		}
		extra := map[string]interface{}{}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecType(cmdArgs.Positional[0], cmdArgs.Positional[1], cmdArgs.Bool("clear"), cmdArgs.Bool("enter"), tabID, extra); err != nil {
			return fmt.Errorf("❌ Error: %v", err)
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.Bool("clear", false, "Clear field before typing")
	f.Bool("enter", false, "Press enter after typing")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newScrollCommand() *cobra.Command {
	cmd := newLeafCommand("scroll", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "dx", Aliases: []string{"delta-x"}},
			FlagDef{Name: "dy", Aliases: []string{"delta-y"}},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		dx, err := cmdArgs.Float("dx", 0)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		dy, err := cmdArgs.Float("dy", 500)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) > 0 {
			first := strings.ToLower(strings.TrimSpace(cmdArgs.Positional[0]))
			switch first {
			case "down":
				if _, ok := cmdArgs.Flags["dy"]; !ok {
					dy = 500
				}
			case "up":
				if _, ok := cmdArgs.Flags["dy"]; !ok {
					dy = -500
				}
			case "right":
				if _, ok := cmdArgs.Flags["dx"]; !ok {
					dx = 500
				}
				if _, ok := cmdArgs.Flags["dy"]; !ok {
					dy = 0
				}
			case "left":
				if _, ok := cmdArgs.Flags["dx"]; !ok {
					dx = -500
				}
				if _, ok := cmdArgs.Flags["dy"]; !ok {
					dy = 0
				}
			default:
				if len(cmdArgs.Positional) >= 2 {
					parsedX, errX := strconv.ParseFloat(cmdArgs.Positional[0], 64)
					parsedY, errY := strconv.ParseFloat(cmdArgs.Positional[1], 64)
					if errX != nil || errY != nil {
						fmt.Fprintf(os.Stderr, "❌ Error: giá trị tọa độ scroll không hợp lệ\n")
						return errUsage
					}
					dx, dy = parsedX, parsedY
				} else {
					parsedY, errY := strconv.ParseFloat(cmdArgs.Positional[0], 64)
					if errY != nil {
						fmt.Fprintf(os.Stderr, "❌ Error: giá trị scroll không hợp lệ: %s\n", cmdArgs.Positional[0])
						return errUsage
					}
					dy = parsedY
				}
			}
		}
		extra := map[string]interface{}{}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecScroll(dx, dy, tabID, extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.Float64("dx", 0, "Horizontal scroll offset in pixels")
	f.Float64("dy", 500, "Vertical scroll offset in pixels")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newHoverCommand() *cobra.Command {
	cmd := newLeafCommand("hover", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) < 1 {
			fmt.Println("Sử dụng: agent-pilot hover <selector> [--wait <ms>] [--tab <id>]")
			return errUsage
		}
		extra := map[string]interface{}{}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecHover(cmdArgs.Positional[0], tabID, extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	cmd.Flags().IntP("tab", "t", 0, "Target tab ID")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newDragCommand() *cobra.Command {
	cmd := newLeafCommand("drag", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "steps", Aliases: []string{"s"}},
			FlagDef{Name: "hold"},
			FlagDef{Name: "via"},
			FlagDef{Name: "from-x"},
			FlagDef{Name: "from-y"},
			FlagDef{Name: "to-x"},
			FlagDef{Name: "to-y"},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		steps, err := cmdArgs.Int("steps", 8)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		hold, err := cmdArgs.Int("hold", 0)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		fromX, err := cmdArgs.Float("from-x", -1)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		fromY, err := cmdArgs.Float("from-y", -1)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		toX, err := cmdArgs.Float("to-x", -1)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		toY, err := cmdArgs.Float("to-y", -1)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		fromSelector, toSelector := "", ""
		if len(cmdArgs.Positional) >= 2 {
			fromSelector, toSelector = cmdArgs.Positional[0], cmdArgs.Positional[1]
		}
		params, err := BuildDragParams(fromSelector, toSelector, fromX, fromY, toX, toY, steps, hold, cmdArgs.String("via", "synthetic"))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			fmt.Println("Sử dụng: agent-pilot drag <fromSelector> <toSelector> | --from-x <x> --from-y <y> --to-x <x> --to-y <y> [--steps <n>] [--hold <ms>] [--via synthetic|cdp|auto] [--wait <ms>] [--tab <id>]")
			return errUsage
		}
		if err := cmdArgs.ApplyInlineWait(params); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecDrag(params, tabID); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.IntP("steps", "s", 8, "Number of interpolation steps")
	f.Int("hold", 0, "Hold duration in ms before release")
	f.String("via", "synthetic", "Input backend: synthetic|cdp|auto")
	f.Float64("from-x", -1, "Start X coordinate")
	f.Float64("from-y", -1, "Start Y coordinate")
	f.Float64("to-x", -1, "End X coordinate")
	f.Float64("to-y", -1, "End Y coordinate")
	registerInlineWaitPflags(cmd)
	return cmd
}

func expandKeyArgs(positional []string) []string {
	var keys []string
	for _, raw := range positional {
		if raw == " " {
			keys = append(keys, " ")
			continue
		}
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if trimmed == "," || strings.HasSuffix(trimmed, "+,") {
			keys = append(keys, trimmed)
			continue
		}
		if strings.Contains(trimmed, ",") {
			for _, part := range strings.Split(trimmed, ",") {
				p := strings.TrimSpace(part)
				if p != "" {
					keys = append(keys, p)
				}
			}
			continue
		}
		keys = append(keys, trimmed)
	}
	return keys
}

func newKeyCommand() *cobra.Command {
	cmd := newLeafCommand("key", []string{"press-key", "keys"}, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "selector", Aliases: []string{"sel", "s"}},
			FlagDef{Name: "delay", Aliases: []string{"delay-ms"}},
			FlagDef{Name: "repeat", Aliases: []string{"r"}},
			FlagDef{Name: "format"},
			FlagDef{Name: "tab", Aliases: []string{"t"}},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		delayMs, err := cmdArgs.Int("delay", 0)
		if err != nil || delayMs < 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: giá trị delay không hợp lệ: %v\n", cmdArgs.Flags["delay"])
			return errUsage
		}
		repeat, err := cmdArgs.Int("repeat", 1)
		if err != nil || repeat < 1 {
			fmt.Fprintf(os.Stderr, "❌ Error: giá trị repeat không hợp lệ: %v\n", cmdArgs.Flags["repeat"])
			return errUsage
		}
		selector := cmdArgs.String("selector", "")
		keys := expandKeyArgs(cmdArgs.Positional)
		if len(keys) < 1 {
			fmt.Println("Sử dụng: agent-pilot key <key1> [key2...] [--selector <sel>] [--delay <ms>] [--repeat <n>] [--format text|json] [--wait <ms>] [--tab <id>]")
			return errUsage
		}
		extra := map[string]interface{}{}
		if len(keys) > 1 {
			extra["keys"] = keys
		}
		if delayMs > 0 {
			extra["delayMs"] = delayMs
		}
		if repeat > 1 {
			extra["repeat"] = repeat
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		extra["format"] = cmdArgs.String("format", "")
		if err := ExecPressKey(keys[0], selector, tabID, extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.StringP("selector", "s", "", "Target element selector")
	f.String("sel", "", "Alias for --selector")
	f.Int("delay", 0, "Delay in milliseconds between keys in a sequence")
	f.IntP("repeat", "r", 1, "Repeat count for the key or key sequence (1..100)")
	f.String("format", "text", "Output format: text or json")
	f.IntP("tab", "t", 0, "Target tab ID")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newWaitCommand() *cobra.Command {
	cmd := newLeafCommand("wait", []string{"wait-for", "sleep"}, func(args []string) error {
		wa, err := parseWaitArgsFull(args)
		if err != nil {
			fmt.Printf("❌ %v\n", err)
			fmt.Println("Sử dụng: agent-pilot wait [selector|text|ms] [--text <text>] [--state <visible|attached|hidden>] [--settle [--quiet-ms <ms>] [--settle-timeout <ms>]] [--network-idle [--idle-ms <ms>]] [--timeout <ms>] [--sleep <ms>] [--tab <id>]")
			return errUsage
		}
		if err := ExecWaitForFull(wa); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.Int("timeout", 0, "Timeout in milliseconds")
	f.Int("sleep", 0, "Sleep duration in milliseconds (alias: --ms)")
	f.Int("ms", 0, "Sleep duration in milliseconds")
	f.String("state", "visible", "Wait state: visible|attached|hidden")
	f.String("text", "", "Text to wait for")
	f.StringP("selector", "s", "", "Element selector to wait for")
	f.Bool("settle", false, "Wait for DOM mutations to stay quiet (MutationObserver quiet window)")
	f.Int("quiet-ms", 150, "Quiet window in ms required for --settle")
	f.Int("settle-timeout", 2500, "Max wait in ms for --settle")
	f.Bool("network-idle", false, "Wait until no non-streaming network requests are in flight")
	f.Int("idle-ms", 500, "Quiet period in ms required for --network-idle")
	return cmd
}

func newUploadCommand() *cobra.Command {
	cmd := newLeafCommand("upload", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "via"},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) < 2 {
			fmt.Println("Sử dụng: agent-pilot upload <selector> <file1> [file2...] [--via auto|cdp|synthetic] [--wait <ms>] [--tab <id>]")
			return errUsage
		}
		extra := map[string]interface{}{}
		if via := cmdArgs.String("via", ""); via != "" {
			extra["via"] = via
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecUploadFile(cmdArgs.Positional[0], cmdArgs.Positional[1:], tabID, extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.String("via", "auto", "Upload backend: auto|cdp|synthetic")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newDialogCommand() *cobra.Command {
	cmd := newLeafCommand("dialog", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, []FlagDef{
			{Name: "prompt", Aliases: []string{"p"}},
			{Name: "tab", Aliases: []string{"t"}},
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		promptText := cmdArgs.String("prompt", "")
		accept := true
		if len(cmdArgs.Positional) > 0 {
			first := strings.ToLower(cmdArgs.Positional[0])
			if first == "dismiss" || first == "cancel" || first == "false" {
				accept = false
			}
			if len(cmdArgs.Positional) > 1 && promptText == "" {
				promptText = cmdArgs.Positional[1]
			}
		}
		if err := ExecHandleDialog(accept, promptText, tabID); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.StringP("prompt", "p", "", "Prompt text for prompt dialogs")
	f.IntP("tab", "t", 0, "Target tab ID")
	return cmd
}

func newEvaluateCommand() *cobra.Command {
	cmd := newLeafCommand("evaluate", []string{"eval"}, func(args []string) error {
		script, targetTab, extra, err := parseEvalArgsWithOptions(args)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			fmt.Println("Sử dụng: agent-pilot evaluate <script> [-f <file>] [--arg <refOrVal>] [--args <jsonArray>] [-o <output.json>] [--timeout <ms>] [--tab <id>] (Alias: eval)")
			return errUsage
		}
		if err := ExecEvaluate(script, targetTab, extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.StringP("file", "f", "", "Path to a JS script file")
	f.StringP("output", "o", "", "Save evaluation result to file path")
	f.String("arg", "", "Argument (@ref, selector, or value) passed to evaluated function")
	f.String("args", "", "JSON array of arguments passed to evaluated function")
	f.Int("timeout", 0, "Execution timeout in milliseconds")
	f.IntP("tab", "t", 0, "Target tab ID")
	return cmd
}

func newSnapshotCommand() *cobra.Command {
	cmd := newLeafCommand("snapshot", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "max"},
			FlagDef{Name: "format"},
			FlagDef{Name: "diff", IsBool: true},
			FlagDef{Name: "reset-baseline", IsBool: true},
			FlagDef{Name: "diff-threshold"},
			FlagDef{Name: "screenshot", Aliases: []string{"include-screenshot", "s"}, IsBool: true},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		maxEl, err := cmdArgs.Int("max", 80)
		if err != nil || maxEl <= 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: invalid --max value\n")
			return errUsage
		}
		format := cmdArgs.String("format", "")
		if format == "" {
			format = getCLIOutputFormat()
		}
		if format == "" {
			format = "text"
		}
		extra := map[string]interface{}{}
		if cmdArgs.Bool("diff") {
			extra["diff"] = true
		}
		if cmdArgs.Bool("reset-baseline") {
			extra["resetBaseline"] = true
		}
		if rawThresh, ok := cmdArgs.Flags["diff-threshold"]; ok && strings.TrimSpace(rawThresh) != "" {
			th, thErr := strconv.ParseFloat(strings.TrimSpace(rawThresh), 64)
			if thErr != nil || th < 0.1 || th > 1.0 {
				fmt.Fprintf(os.Stderr, "❌ Error: invalid --diff-threshold value (expected 0.1..1.0): %s\n", rawThresh)
				return errUsage
			}
			extra["diffThreshold"] = th
		}
		if cmdArgs.Bool("screenshot") {
			extra["includeScreenshot"] = true
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecSnapshot(maxEl, format, tabID, extra); err != nil {
			return fmt.Errorf("❌ Error: %v", err)
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.Int("max", 80, "Max interactive elements to inspect")
	f.String("format", "text", "Output format: text or json")
	f.Bool("diff", false, "Return only +added/-removed/~changed elements since previous snapshot")
	f.Bool("reset-baseline", false, "Force a fresh full snapshot baseline")
	f.Float64("diff-threshold", 0.6, "Auto-fallback to full snapshot above this change ratio (0.1..1.0)")
	f.BoolP("screenshot", "s", false, "Also capture and return Set-of-Marks annotated screenshot")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newFillCommand() *cobra.Command {
	cmd := newLeafCommand("fill", nil, func(args []string) error {
		fields, submitSelector, pressEnter, targetTab, err := parseFillArgs(args)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			fmt.Println("Sử dụng: agent-pilot fill <fields.json> [--tab <id>] [--submit <selector>] [--enter]")
			return errUsage
		}
		if err := ExecFillForm(fields, submitSelector, pressEnter, targetTab); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.String("submit", "", "Submit button selector")
	f.Bool("enter", false, "Press Enter after filling")
	return cmd
}

func newBusyCommand() *cobra.Command {
	cmd := newLeafCommand("busy", nil, func(args []string) error {
		isBusy, actionDesc, targetTab, err := ParseBusyArgs(args)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error parsing arguments: %v\n", err)
			return errUsage
		}
		if err := ExecBusy(isBusy, actionDesc, targetTab); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.Int("tab", 0, "Target tab ID")
	f.String("action", "", "Action description")
	return cmd
}

func newSessionCommand() *cobra.Command {
	cmd := newLeafCommand("session", nil, func(args []string) error {
		subcmd, name, targetTab, err := ParseSessionArgs(args)
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error parsing arguments: %v\n", err)
			return errUsage
		}
		if err := ExecSession(subcmd, name, targetTab); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
	f := cmd.Flags()
	f.Int("tab", 0, "Target tab ID")
	f.String("name", "", "Session name or task description")
	f.String("action", "", "Alias for session name")
	return cmd
}

func newScreenshotCommand() *cobra.Command {
	cmd := newLeafCommand("screenshot", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, withInlineWaitFlags(
			FlagDef{Name: "tab", Aliases: []string{"t"}},
			FlagDef{Name: "mode"},
			FlagDef{Name: "format", Aliases: []string{"fmt"}},
			FlagDef{Name: "quality", Aliases: []string{"q"}},
			FlagDef{Name: "o", Aliases: []string{"output", "out", "path", "save-path"}},
			FlagDef{Name: "selector", Aliases: []string{"sel", "s"}},
			FlagDef{Name: "clip"},
			FlagDef{Name: "caption", Aliases: []string{"c", "text"}},
			FlagDef{Name: "title"},
			FlagDef{Name: "description", Aliases: []string{"desc"}},
			FlagDef{Name: "step"},
			FlagDef{Name: "caption-pos", Aliases: []string{"caption-position", "position", "pos"}},
			FlagDef{Name: "highlight", Aliases: []string{"highlight-selector"}},
			FlagDef{Name: "arrow", Aliases: []string{"arrows"}},
			FlagDef{Name: "callout", Aliases: []string{"callouts"}},
			FlagDef{Name: "badge", Aliases: []string{"badges"}},
			FlagDef{Name: "box", Aliases: []string{"boxes", "rect"}},
			FlagDef{Name: "circle", Aliases: []string{"circles", "ellipse"}},
			FlagDef{Name: "icon", Aliases: []string{"icons"}},
			FlagDef{Name: "redact", Aliases: []string{"redactions"}},
			FlagDef{Name: "spotlight", Aliases: []string{"dim"}, IsBool: true},
			FlagDef{Name: "show-cursor", Aliases: []string{"cursor"}, IsBool: true},
			FlagDef{Name: "cursor-target", Aliases: []string{"cursor-selector"}},
			FlagDef{Name: "annotate-interactive", Aliases: []string{"interactive", "som", "set-of-marks", "i"}, IsBool: true},
			FlagDef{Name: "som-color", Aliases: []string{"som-theme"}},
			FlagDef{Name: "bring-to-front", IsBool: true},
			FlagDef{Name: "timeout"},
		))
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		timeoutMs, err := cmdArgs.Int("timeout", 0)
		if err != nil || timeoutMs < 0 {
			fmt.Fprintf(os.Stderr, "❌ Error: giá trị timeout không hợp lệ: %v\n", cmdArgs.Flags["timeout"])
			return errUsage
		}
		mode := cmdArgs.String("mode", "visible")
		out := cmdArgs.String("o", "")
		selector := cmdArgs.String("selector", "")
		clip := cmdArgs.String("clip", "")
		if out == "" && len(cmdArgs.Positional) > 0 {
			out = cmdArgs.Positional[0]
		}
		extra := map[string]interface{}{}
		if imgFmt := cmdArgs.String("format", ""); imgFmt != "" {
			extra["imgFormat"] = imgFmt
		}
		if _, hasQ := cmdArgs.Flags["quality"]; hasQ {
			q, qErr := cmdArgs.Int("quality", 85)
			if qErr != nil || q < 1 || q > 100 {
				fmt.Fprintf(os.Stderr, "❌ Error: invalid --quality value (must be 1..100)\n")
				return errUsage
			}
			extra["quality"] = q
		}
		if timeoutMs > 0 {
			extra["timeoutMs"] = timeoutMs
		}
		if v := cmdArgs.String("caption", ""); v != "" {
			extra["caption"] = v
		}
		if v := cmdArgs.String("title", ""); v != "" {
			extra["title"] = v
		}
		if v := cmdArgs.String("description", ""); v != "" {
			extra["description"] = v
		}
		if v := cmdArgs.String("step", ""); v != "" {
			extra["step"] = v
		}
		if v := cmdArgs.String("caption-pos", ""); v != "" {
			extra["captionPosition"] = v
		}
		if v := cmdArgs.String("highlight", ""); v != "" {
			extra["highlightSelector"] = v
		}
		if vals := cmdArgs.Strings("arrow"); len(vals) > 0 {
			extra["arrows"] = vals
		}
		if vals := cmdArgs.Strings("callout"); len(vals) > 0 {
			extra["callouts"] = vals
		}
		if vals := cmdArgs.Strings("badge"); len(vals) > 0 {
			extra["badges"] = vals
		}
		if vals := cmdArgs.Strings("box"); len(vals) > 0 {
			extra["boxes"] = vals
		}
		if vals := cmdArgs.Strings("circle"); len(vals) > 0 {
			extra["circles"] = vals
		}
		if vals := cmdArgs.Strings("icon"); len(vals) > 0 {
			extra["icons"] = vals
		}
		if vals := cmdArgs.Strings("redact"); len(vals) > 0 {
			extra["redact"] = vals
		}
		if cmdArgs.Bool("spotlight") {
			extra["spotlight"] = true
		}
		if cmdArgs.Bool("show-cursor") {
			extra["showCursor"] = true
		}
		if v := cmdArgs.String("cursor-target", ""); v != "" {
			extra["cursorTarget"] = v
		}
		if cmdArgs.Bool("annotate-interactive") {
			extra["annotateInteractive"] = true
		}
		if somColor := cmdArgs.String("som-color", ""); somColor != "" {
			extra["somColor"] = somColor
		}
		if cmdArgs.Bool("bring-to-front") {
			extra["bringToFront"] = true
		}
		if err := cmdArgs.ApplyInlineWait(extra); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecScreenshotWithOptions(mode, selector, clip, out, tabID, extra); err != nil {
			return fmt.Errorf("❌ Error: %v", err)
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.String("mode", "visible", "Capture mode: visible, region, element, full")
	f.String("format", "png", "Image format: png|jpeg|webp")
	f.IntP("quality", "q", 85, "Compression quality (1..100) for jpeg/webp")
	f.StringP("output", "o", "", "Output image path")
	f.StringP("selector", "s", "", "CSS selector or snapshot ref for element mode")
	f.String("clip", "", "Clip bounding box 'x,y,width,height' for region mode")
	f.StringP("caption", "c", "", "Annotation banner caption/title")
	f.String("title", "", "Annotation banner title")
	f.String("description", "", "Annotation banner subtitle/description")
	f.String("step", "", "Annotation banner step badge (e.g. 1 or 1/7)")
	f.String("caption-pos", "bottom", "Annotation banner position: bottom|top")
	f.String("highlight", "", "CSS selector or @ref to highlight on screenshot")
	f.StringArray("arrow", nil, "Draw arrow to target or between targets (e.g. '@1->@2|red:Label' or '@1')")
	f.StringArray("callout", nil, "Draw callout label + arrow pointing to target (e.g. '@1:Click here|amber')")
	f.StringArray("badge", nil, "Draw numbered badge on target (e.g. '1:@1:Enter email')")
	f.StringArray("box", nil, "Draw rectangle around target (e.g. '@1|red|dashed:Required')")
	f.StringArray("circle", nil, "Draw circle/ellipse around target (e.g. '@1|green')")
	f.StringArray("icon", nil, "Draw vector status icon on target (check|error|warn|info|click, e.g. 'check:@1')")
	f.StringArray("redact", nil, "Mask/redact sensitive element or 'x,y,w,h' region before saving")
	f.Bool("spotlight", false, "Dim background outside highlighted/annotated elements")
	f.Bool("show-cursor", false, "Draw pointer cursor on screenshot (default: false; border is always hidden)")
	f.String("cursor-target", "", "CSS selector, @ref, or 'x,y' target for the screenshot cursor pointer (implies --show-cursor)")
	f.BoolP("annotate-interactive", "i", false, "Overlay interactive element marks (@1, @2...) and boxes onto screenshot")
	f.String("som-color", "amber", "Set-of-Marks color theme: amber|cyan|green|red|purple")
	f.Bool("bring-to-front", false, "Temporarily activate background tab and restore previous tab when CDP is blocked")
	f.Int("timeout", 0, "Screenshot timeout in milliseconds")
	registerInlineWaitPflags(cmd)
	return cmd
}

func newInspectCommand() *cobra.Command {
	cmd := newLeafCommand("inspect", nil, func(args []string) error {
		cmdArgs, err := parseCmdArgs(args, []FlagDef{
			{Name: "tab", Aliases: []string{"t"}},
			{Name: "styles", Aliases: []string{"include-styles"}, IsBool: true},
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		tabID, err := cmdArgs.TabID()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if len(cmdArgs.Positional) < 1 {
			fmt.Println("Sử dụng: agent-pilot inspect <selector> [--styles] [--tab <id>]")
			return errUsage
		}
		extra := map[string]interface{}{}
		if cmdArgs.Bool("styles") {
			extra["includeStyles"] = true
		}
		if err := ExecInspect(cmdArgs.Positional[0], tabID, extra); err != nil {
			return fmt.Errorf("❌ Error: %v", err)
		}
		return nil
	})
	f := cmd.Flags()
	f.IntP("tab", "t", 0, "Target tab ID")
	f.Bool("styles", false, "Include computed CSS styles")
	return cmd
}

func newTabsCommand() *cobra.Command {
	return newLeafCommand("tabs", []string{"list", "list-tabs", "ls"}, func(args []string) error {
		if len(args) > 0 {
			sub := strings.ToLower(strings.TrimSpace(args[0]))
			if sub == "close" || sub == "close-tab" {
				return runCloseCommand(args[1:])
			}
			if sub == "list" || sub == "ls" {
				args = args[1:]
			}
		}
		cmdArgs, err := parseCmdArgs(args, []FlagDef{{Name: "format"}})
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		if err := ExecListTabs(strings.EqualFold(cmdArgs.String("format", ""), "json")); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Error: %v\n", err)
			return errUsage
		}
		return nil
	})
}
