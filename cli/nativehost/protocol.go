// protocol.go implements Chrome Native Messaging binary stdio framing
// (4-byte little-endian uint32 length prefix + UTF-8 JSON payload) and
// transparent chunking for Host->Extension frames exceeding 768 KiB.

package nativehost

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ducconit/agent-pilot/cli/config"
)

const chromeMaxHostToExtBytes = 1024 * 1024 // Chrome hard limit: 1 MiB Host->Extension

var chunkSeq atomic.Int64

// ReadFrame reads a single length-prefixed Native Messaging JSON frame.
func ReadFrame(r io.Reader, maxBytes int) ([]byte, error) {
	if maxBytes <= 0 {
		maxBytes = config.NativeMaxReadBytes
	}
	var hdr [4]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return nil, err
	}
	length := binary.LittleEndian.Uint32(hdr[:])
	if length == 0 {
		return nil, fmt.Errorf("invalid empty native messaging frame")
	}
	if uint64(length) > uint64(maxBytes) {
		return nil, fmt.Errorf("native messaging frame size %d exceeds limit %d", length, maxBytes)
	}
	payload := make([]byte, length)
	if _, err := io.ReadFull(r, payload); err != nil {
		return nil, err
	}
	return payload, nil
}

// WriteFrame writes a single length-prefixed Native Messaging JSON frame.
func WriteFrame(w io.Writer, payload []byte) error {
	if len(payload) == 0 {
		return fmt.Errorf("cannot write empty native messaging frame")
	}
	if len(payload) > chromeMaxHostToExtBytes {
		return fmt.Errorf("native messaging outbound frame size %d exceeds Chrome 1 MiB limit", len(payload))
	}
	var hdr [4]byte
	binary.LittleEndian.PutUint32(hdr[:], uint32(len(payload)))
	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

// NativeTransport implements bridge.ClientTransport over Chrome Native Messaging
// stdout, chunking large payloads (> NativeMaxHostFrameBytes) as base64 frames
// incrementally without allocating a single huge base64 copy.
type NativeTransport struct {
	mu      sync.Mutex
	w       io.Writer
	closed  bool
	maxSize int
}

// NewNativeTransport constructs a thread-safe NativeTransport writing to w.
func NewNativeTransport(w io.Writer) *NativeTransport {
	return &NativeTransport{
		w:       w,
		maxSize: config.NativeMaxHostFrameBytes,
	}
}

// IsClosed reports whether the transport has been closed or failed mid-stream.
func (t *NativeTransport) IsClosed() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.closed
}

// WriteText writes raw JSON bytes directly or splits them into AP_NATIVE_CHUNK
// envelopes when larger than NativeMaxHostFrameBytes.
func (t *NativeTransport) WriteText(raw []byte, _ time.Duration) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return io.ErrClosedPipe
	}
	limit := t.maxSize
	if limit <= 0 || limit > config.NativeMaxHostFrameBytes {
		limit = config.NativeMaxHostFrameBytes
	}
	if len(raw) <= limit {
		if err := WriteFrame(t.w, raw); err != nil {
			t.closed = true
			return err
		}
		return nil
	}

	// Choose raw chunk bytes as a multiple of 3 so base64 concatenation is exact
	// with no internal '=' padding between chunks.
	b64Budget := limit - 512
	if b64Budget < 1024 {
		b64Budget = 1024
	}
	rawChunkSize := (b64Budget / 4) * 3
	if rawChunkSize < 3 {
		rawChunkSize = 3
	}
	total := (len(raw) + rawChunkSize - 1) / rawChunkSize
	chunkID := fmt.Sprintf("c_%d_%d", time.Now().UnixNano(), chunkSeq.Add(1))

	for i := 0; i < total; i++ {
		start := i * rawChunkSize
		end := start + rawChunkSize
		if end > len(raw) {
			end = len(raw)
		}
		envelope := map[string]interface{}{
			"type":     config.NativeChunkType,
			"chunkId":  chunkID,
			"index":    i,
			"total":    total,
			"encoding": "base64",
			"data":     base64.StdEncoding.EncodeToString(raw[start:end]),
		}
		frame, err := json.Marshal(envelope)
		if err != nil {
			t.closed = true
			return err
		}
		if err := WriteFrame(t.w, frame); err != nil {
			// Mark closed so no subsequent frames corrupt the partial chunk stream.
			t.closed = true
			return err
		}
	}
	return nil
}

// WriteJSON marshals payload and writes it via WriteText.
func (t *NativeTransport) WriteJSON(payload interface{}) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return t.WriteText(raw, 0)
}

// Close marks the transport closed so subsequent writes fail fast.
func (t *NativeTransport) Close() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.closed = true
	return nil
}
