package ipc

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// WakeHooks connects WakeServer commands to the connector runtime.
type WakeHooks struct {
	Logger        *log.Logger
	OnWakeSession func(key string, ttl time.Duration) (normalizedKey string, err error)
	OnStatus      func() WakeStatus
}

// WakeStatus is returned by the STATUS command on the wake control socket.
type WakeStatus struct {
	DeviceID   string   `json:"device_id"`
	DeviceName string   `json:"device_name"`
	HasToken   bool     `json:"has_token"`
	Desired    []string `json:"desired"`
	External   []string `json:"external"`
	Active     []string `json:"active"`
}

// WakeRequest represents a single NDJSON command sent to the wake control socket.
type WakeRequest struct {
	Cmd    string `json:"cmd"`
	Key    string `json:"key,omitempty"`
	TTLSec int    `json:"ttl_sec,omitempty"`
}

// WakeReply represents the NDJSON response returned by the wake control socket.
type WakeReply struct {
	OK         bool     `json:"ok"`
	Error      string   `json:"error,omitempty"`
	Key        string   `json:"key,omitempty"`
	DeviceID   string   `json:"device_id,omitempty"`
	DeviceName string   `json:"device_name,omitempty"`
	HasToken   bool     `json:"has_token,omitempty"`
	Desired    []string `json:"desired,omitempty"`
	External   []string `json:"external,omitempty"`
	Active     []string `json:"active,omitempty"`
}

// DefaultWakeSocketPath derives the companion wake UDS path from sessionPipe.
// Returns "" for tcp:// listeners so remote bridge instances do not collide with
// the local desktop connector unless explicitly configured via --wake_socket.
func DefaultWakeSocketPath(sessionPipe string) string {
	network, resolved, err := ParseSessionPipeEndpoint(sessionPipe)
	if err != nil || network != "unix" || resolved == "" {
		return ""
	}
	if strings.HasSuffix(resolved, ".sock") {
		return strings.TrimSuffix(resolved, ".sock") + "-wake.sock"
	}
	return resolved + ".wake"
}

// WakeServer serves concurrent short-lived NDJSON wake/status requests on a local UDS.
type WakeServer struct {
	sockPath string
	sockInfo os.FileInfo
	ln       net.Listener
	hooks    WakeHooks
	log      *log.Logger

	done chan struct{}
	once sync.Once
}

// ListenWake binds a 0600 Unix domain socket at sockPath for external wake-up triggers.
func ListenWake(sockPath string, hooks WakeHooks) (*WakeServer, error) {
	logger := hooks.Logger
	if logger == nil {
		logger = log.Default()
	}
	sockPath = strings.TrimSpace(sockPath)
	if sockPath == "" {
		return nil, fmt.Errorf("ipc: empty wake socket path")
	}
	if err := os.MkdirAll(filepath.Dir(sockPath), 0o700); err != nil {
		return nil, fmt.Errorf("ipc: create wake socket dir: %w", err)
	}
	_ = os.Remove(sockPath)
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		return nil, fmt.Errorf("ipc: listen wake %s: %w", sockPath, err)
	}
	if ul, ok := ln.(*net.UnixListener); ok {
		ul.SetUnlinkOnClose(false)
	}
	if err := os.Chmod(sockPath, 0o600); err != nil {
		_ = ln.Close()
		_ = os.Remove(sockPath)
		return nil, fmt.Errorf("ipc: chmod wake %s: %w", sockPath, err)
	}
	sockInfo, _ := os.Lstat(sockPath)
	return &WakeServer{
		sockPath: sockPath,
		sockInfo: sockInfo,
		ln:       ln,
		hooks:    hooks,
		log:      logger,
		done:     make(chan struct{}),
	}, nil
}

// SocketPath returns the bound UDS path.
func (w *WakeServer) SocketPath() string {
	return w.sockPath
}

// Serve accepts wake control connections until ctx is canceled or Close is called.
func (w *WakeServer) Serve(ctx context.Context) error {
	var wg sync.WaitGroup
	defer func() {
		_ = w.Close()
		wg.Wait()
	}()
	go func() {
		<-ctx.Done()
		_ = w.Close()
	}()

	for {
		conn, err := w.ln.Accept()
		if err != nil {
			select {
			case <-ctx.Done():
				return nil
			case <-w.done:
				return nil
			default:
				if errors.Is(err, net.ErrClosed) {
					return nil
				}
				return fmt.Errorf("ipc: wake accept: %w", err)
			}
		}
		wg.Add(1)
		go func(c net.Conn) {
			defer wg.Done()
			w.handleConn(c)
		}(conn)
	}
}

// Close stops accepting connections and removes the wake UDS file if still owned.
func (w *WakeServer) Close() error {
	var err error
	w.once.Do(func() {
		close(w.done)
		err = w.ln.Close()
		if w.sockInfo == nil {
			_ = os.Remove(w.sockPath)
		} else if curInfo, serr := os.Lstat(w.sockPath); serr == nil && os.SameFile(w.sockInfo, curInfo) {
			_ = os.Remove(w.sockPath)
		}
	})
	return err
}

func (w *WakeServer) handleConn(conn net.Conn) {
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))

	reader := bufio.NewReaderSize(conn, 8*1024)
	for {
		line, err := readLineLimited(reader, 64*1024)
		if err != nil {
			if !errors.Is(err, io.EOF) && !errors.Is(err, net.ErrClosed) {
				w.log.Printf("[connector] Wake socket read error: %v", err)
			}
			return
		}
		trimmed := strings.TrimSpace(string(line))
		if trimmed == "" {
			continue
		}
		var req WakeRequest
		if err := json.Unmarshal([]byte(trimmed), &req); err != nil {
			w.writeReply(conn, WakeReply{OK: false, Error: "invalid JSON"})
			continue
		}
		reply := w.dispatch(req)
		w.writeReply(conn, reply)
	}
}

func (w *WakeServer) dispatch(req WakeRequest) WakeReply {
	switch strings.ToUpper(strings.TrimSpace(req.Cmd)) {
	case "PING":
		return WakeReply{OK: true}
	case "STATUS":
		if w.hooks.OnStatus == nil {
			return WakeReply{OK: true}
		}
		st := w.hooks.OnStatus()
		return WakeReply{
			OK:         true,
			DeviceID:   st.DeviceID,
			DeviceName: st.DeviceName,
			HasToken:   st.HasToken,
			Desired:    st.Desired,
			External:   st.External,
			Active:     st.Active,
		}
	case "WAKE_SESSION":
		if w.hooks.OnWakeSession == nil {
			return WakeReply{OK: false, Error: "wake handler unavailable"}
		}
		ttl := time.Duration(req.TTLSec) * time.Second
		key, err := w.hooks.OnWakeSession(req.Key, ttl)
		if err != nil {
			return WakeReply{OK: false, Error: err.Error()}
		}
		reply := WakeReply{OK: true, Key: key}
		if w.hooks.OnStatus != nil {
			st := w.hooks.OnStatus()
			reply.DeviceID = st.DeviceID
			reply.DeviceName = st.DeviceName
			reply.HasToken = st.HasToken
		}
		return reply
	default:
		return WakeReply{OK: false, Error: fmt.Sprintf("unknown cmd %q", req.Cmd)}
	}
}

func (w *WakeServer) writeReply(conn net.Conn, rep WakeReply) {
	data, err := json.Marshal(rep)
	if err != nil {
		return
	}
	data = append(data, '\n')
	_, _ = conn.Write(data)
}
