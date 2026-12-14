package ipc

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"log"
	"net"
	"path/filepath"
	"testing"
	"time"
)

func TestDefaultWakeSocketPath(t *testing.T) {
	if got := DefaultWakeSocketPath("tcp://127.0.0.1:18710"); got != "" {
		t.Fatalf("expected empty wake path for tcp listener, got %q", got)
	}
	if got := DefaultWakeSocketPath("/run/user/1000/google-gemini-connector.sock"); got != "/run/user/1000/google-gemini-connector-wake.sock" {
		t.Fatalf("unexpected wake path: %q", got)
	}
}

func TestWakeServerWakeAndStatus(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "wake.sock")
	var gotKey string
	var gotTTL time.Duration
	ws, err := ListenWake(sock, WakeHooks{
		Logger: log.New(io.Discard, "", 0),
		OnWakeSession: func(key string, ttl time.Duration) (string, error) {
			gotKey = "c_" + key
			gotTTL = ttl
			return gotKey, nil
		},
		OnStatus: func() WakeStatus {
			return WakeStatus{
				DeviceID:   "dev-1",
				DeviceName: "arch",
				HasToken:   true,
				External:   []string{"c_abc123"},
			}
		},
	})
	if err != nil {
		t.Fatalf("ListenWake: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- ws.Serve(ctx) }()

	send := func(req WakeRequest) WakeReply {
		t.Helper()
		c, err := net.Dial("unix", sock)
		if err != nil {
			t.Fatalf("dial: %v", err)
		}
		defer c.Close()
		b, _ := json.Marshal(req)
		if _, err := c.Write(append(b, '\n')); err != nil {
			t.Fatalf("write: %v", err)
		}
		line, err := bufio.NewReader(c).ReadBytes('\n')
		if err != nil {
			t.Fatalf("read: %v", err)
		}
		var rep WakeReply
		if err := json.Unmarshal(line, &rep); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		return rep
	}

	rep := send(WakeRequest{Cmd: "WAKE_SESSION", Key: "abc123", TTLSec: 120})
	if !rep.OK || rep.Key != "c_abc123" || gotKey != "c_abc123" || gotTTL != 120*time.Second {
		t.Fatalf("unexpected wake reply: %+v (gotKey=%q gotTTL=%v)", rep, gotKey, gotTTL)
	}
	st := send(WakeRequest{Cmd: "STATUS"})
	if !st.OK || st.DeviceID != "dev-1" || st.DeviceName != "arch" || !st.HasToken || len(st.External) != 1 {
		t.Fatalf("unexpected status reply: %+v", st)
	}

	cancel()
	if err := <-done; err != nil {
		t.Fatalf("Serve returned error: %v", err)
	}
}
