// feedback_waiter.go implements Channel A: the reactive long-poll that blocks an
// agent until a human submits feedback or the timeout elapses.
//
// Waiters are simple fan-out subscribers: each long-poll registers a buffered
// channel, a persisted session (via SaveFeedbackSession) calls
// CheckAndNotifyFeedbackWaiters to deliver to every waiter at once, and the
// registration is always removed on cancel/timeout so nothing leaks.
//
// The number of concurrent waiters is bounded by config.MaxFeedbackWaiters to keep the
// fan-out and goroutine count predictable.

package feedback

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ducconit/agent-pilot/cli/config"
)

type FeedbackWaiter struct {
	ID      string
	TabID   interface{}
	Channel chan map[string]interface{}
	Timer   *time.Timer
}

var (
	waitersLock    sync.Mutex
	pendingWaiters []*FeedbackWaiter
	waiterSeq      atomic.Uint64
)

func WaitForFeedbackWithContext(ctx context.Context, timeoutSec int, tabID interface{}) map[string]interface{} {
	if timeoutSec <= 0 {
		timeoutSec = config.DefaultFeedbackTimeoutSec
	} else if timeoutSec > config.MaxFeedbackTimeoutSec {
		timeoutSec = config.MaxFeedbackTimeoutSec
	}
	waiterID := fmt.Sprintf("wait_%d_%d", time.Now().UnixNano(), waiterSeq.Add(1))
	ch := make(chan map[string]interface{}, 1)

	timer := time.NewTimer(time.Duration(timeoutSec) * time.Second)
	defer timer.Stop()

	waiter := &FeedbackWaiter{
		ID:      waiterID,
		TabID:   tabID,
		Channel: ch,
		Timer:   timer,
	}

	waitersLock.Lock()
	if len(pendingWaiters) >= config.MaxFeedbackWaiters {
		waitersLock.Unlock()
		return map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Too many concurrent feedback waiters (max %d); try again later", config.MaxFeedbackWaiters),
		}
	}
	pendingWaiters = append(pendingWaiters, waiter)
	waitersLock.Unlock()

	removeWaiter := func() {
		waitersLock.Lock()
		n := 0
		for _, w := range pendingWaiters {
			if w.ID != waiterID {
				pendingWaiters[n] = w
				n++
			}
		}
		clear(pendingWaiters[n:])
		pendingWaiters = pendingWaiters[:n]
		waitersLock.Unlock()
	}

	if ctx == nil {
		ctx = context.Background()
	}

	select {
	case res := <-ch:
		return res
	case <-ctx.Done():
		removeWaiter()
		return map[string]interface{}{
			"success": false,
			"error":   "Request canceled by client",
		}
	case <-timer.C:
		removeWaiter()
		// Drain a payload delivered at the same instant the timer fired so a
		// successful delivery is never reported as a timeout.
		select {
		case res := <-ch:
			return res
		default:
		}
		return map[string]interface{}{
			"success": false,
			"timeout": true,
			"message": fmt.Sprintf("Timed out waiting for feedback after %ds", timeoutSec),
		}
	}
}

func WaitForFeedback(timeoutSec int, tabID interface{}) map[string]interface{} {
	return WaitForFeedbackWithContext(context.Background(), timeoutSec, tabID)
}

func normalizeTabID(v interface{}) string {
	switch n := v.(type) {
	case int:
		return strconv.Itoa(n)
	case int64:
		return strconv.FormatInt(n, 10)
	case int32:
		return strconv.FormatInt(int64(n), 10)
	case float64:
		if n == float64(int64(n)) {
			return strconv.FormatInt(int64(n), 10)
		}
		return strconv.FormatFloat(n, 'f', -1, 64)
	case json.Number:
		if i, err := n.Int64(); err == nil {
			return strconv.FormatInt(i, 10)
		}
		return n.String()
	default:
		return fmt.Sprintf("%v", v)
	}
}

func tabIDMatches(waiterTabID interface{}, payloadTabID interface{}) bool {
	if waiterTabID == nil {
		return true
	}
	if payloadTabID == nil {
		// Tab-scoped waiters ignore unscoped submissions (no tabId).
		return false
	}
	return normalizeTabID(waiterTabID) == normalizeTabID(payloadTabID)
}

// CheckAndNotifyFeedbackWaiters delivers a saved session to matching waiting
// long-polls and keeps non-matching tab-scoped waiters queued.
func CheckAndNotifyFeedbackWaiters(data map[string]interface{}) {
	waitersLock.Lock()
	defer waitersLock.Unlock()

	payloadTabID := data["tabId"]
	n := 0
	for _, w := range pendingWaiters {
		if !tabIDMatches(w.TabID, payloadTabID) {
			pendingWaiters[n] = w
			n++
			continue
		}
		w.Timer.Stop()
		payload := make(map[string]interface{}, len(data)+3)
		for k, v := range data {
			payload[k] = v
		}
		payload["success"] = true
		payload["delivered"] = true
		payload["channel"] = "reactive_channel_a"
		w.Channel <- payload
	}
	clear(pendingWaiters[n:])
	pendingWaiters = pendingWaiters[:n]
}
