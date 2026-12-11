//go:build windows

package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	pipeAccessDuplex       = 0x00000003
	pipeTypeByte           = 0x00000000
	pipeReadModeByte       = 0x00000000
	pipeWait               = 0x00000000
	pipeRejectRemoteClient = 0x00000008
	pipeUnlimitedInstances = 255
	pipeBufSize            = 64 * 1024
)

var (
	kernel32               = windows.NewLazySystemDLL("kernel32.dll")
	procCreateNamedPipeW   = kernel32.NewProc("CreateNamedPipeW")
	procConnectNamedPipe   = kernel32.NewProc("ConnectNamedPipe")
	procDisconnectNamedPip = kernel32.NewProc("DisconnectNamedPipe")
)

func main() {
	pipeName := flag.String("session_pipe", defaultPipeName, "Windows Named Pipe path")
	remoteFlag := flag.String("remote", "", "Remote TCP address (host:port or tcp://host:port)")
	parentPID := flag.Int("parent_pid", 0, "Parent shell PID to watch; exit when parent exits")
	envName := flag.String("env", "prod", "Compatibility flag")
	noPause := flag.Bool("no_pause", false, "Compatibility flag")
	flag.Parse()
	_ = envName
	_ = noPause

	exePath, _ := os.Executable()
	exeDir := ""
	if exePath != "" {
		exeDir = filepath.Dir(exePath)
	}

	logger, logCloser := openLogger()
	if logCloser != nil {
		defer logCloser.Close()
	}

	remoteAddr, err := resolveRemoteAddr(*remoteFlag, os.Getenv("GEMINI_CONNECTOR_ADDR"), exeDir)
	if err != nil {
		logger.Fatalf("[winbridge] %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if *parentPID > 0 {
		go watchParentPID(ctx, uint32(*parentPID), stop, logger)
	}

	logger.Printf("[winbridge] Bridging %s <-> tcp://%s (pid=%d, parent_pid=%d)", *pipeName, remoteAddr, os.Getpid(), *parentPID)

	if err := serveLoop(ctx, *pipeName, remoteAddr, logger); err != nil && !errors.Is(err, context.Canceled) {
		logger.Fatalf("[winbridge] exited with error: %v", err)
	}
}

func openLogger() (*log.Logger, io.Closer) {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base = os.TempDir()
	}
	dir := filepath.Join(base, "gemini-desktop")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return log.New(os.Stderr, "", log.LstdFlags|log.Lmicroseconds), nil
	}
	f, err := os.OpenFile(filepath.Join(dir, "winbridge.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return log.New(os.Stderr, "", log.LstdFlags|log.Lmicroseconds), nil
	}
	return log.New(io.MultiWriter(os.Stderr, f), "", log.LstdFlags|log.Lmicroseconds), f
}

func watchParentPID(ctx context.Context, pid uint32, cancel context.CancelFunc, logger *log.Logger) {
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, pid)
	if err != nil {
		logger.Printf("[winbridge] OpenProcess(parent_pid=%d) failed: %v; shutting down.", pid, err)
		cancel()
		return
	}
	defer windows.CloseHandle(h)

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}
		ev, err := windows.WaitForSingleObject(h, 500)
		if err != nil || ev == windows.WAIT_OBJECT_0 || ev == windows.WAIT_ABANDONED {
			logger.Printf("[winbridge] Parent process %d exited; shutting down.", pid)
			cancel()
			return
		}
	}
}

func currentUserPipeSecurityAttributes() (*windows.SecurityAttributes, error) {
	tu, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, fmt.Errorf("GetTokenUser: %w", err)
	}
	sidStr := tu.User.Sid.String()
	// Explicitly set Owner = TokenUser SID (not BUILTIN\Administrators when running as Administrator)
	// and restrict DACL to the current user only, matching openCurrentUserNamedPipeFd verification.
	sddl := fmt.Sprintf("O:%sD:P(A;;GA;;;%s)", sidStr, sidStr)
	sd, err := windows.SecurityDescriptorFromString(sddl)
	if err != nil {
		return nil, fmt.Errorf("SecurityDescriptorFromString(%q): %w", sddl, err)
	}
	return &windows.SecurityAttributes{
		Length:             uint32(unsafe.Sizeof(windows.SecurityAttributes{})),
		SecurityDescriptor: sd,
	}, nil
}

func createNamedPipe(name string) (windows.Handle, error) {
	namePtr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return windows.InvalidHandle, err
	}
	sa, err := currentUserPipeSecurityAttributes()
	if err != nil {
		return windows.InvalidHandle, err
	}
	r1, _, e1 := procCreateNamedPipeW.Call(
		uintptr(unsafe.Pointer(namePtr)),
		uintptr(pipeAccessDuplex|windows.FILE_FLAG_OVERLAPPED),
		uintptr(pipeTypeByte|pipeReadModeByte|pipeWait|pipeRejectRemoteClient),
		uintptr(pipeUnlimitedInstances),
		uintptr(pipeBufSize),
		uintptr(pipeBufSize),
		0,
		uintptr(unsafe.Pointer(sa)),
	)
	h := windows.Handle(r1)
	if h == windows.InvalidHandle {
		if e1 != nil && e1 != syscall.Errno(0) {
			return windows.InvalidHandle, e1
		}
		return windows.InvalidHandle, errors.New("CreateNamedPipeW failed")
	}
	return h, nil
}

func connectPipeOverlapped(ctx context.Context, h windows.Handle) error {
	ev, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(ev)

	var ov windows.Overlapped
	ov.HEvent = ev

	r1, _, e1 := procConnectNamedPipe.Call(uintptr(h), uintptr(unsafe.Pointer(&ov)))
	if r1 != 0 {
		return nil
	}
	switch e1 {
	case windows.ERROR_PIPE_CONNECTED:
		return nil
	case windows.ERROR_IO_PENDING:
		// Wait for either connection or ctx cancellation.
	default:
		return e1
	}

	done := make(chan struct{})
	watcherDone := make(chan struct{})
	go func() {
		defer close(watcherDone)
		select {
		case <-ctx.Done():
			_ = windows.CancelIoEx(h, &ov)
		case <-done:
		}
	}()
	defer func() {
		close(done)
		<-watcherDone
	}()

	_, err = windows.WaitForSingleObject(ev, windows.INFINITE)
	if err != nil {
		return err
	}
	var transferred uint32
	if err := windows.GetOverlappedResult(h, &ov, &transferred, false); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return err
	}
	return nil
}

func serveLoop(ctx context.Context, pipeName, remoteAddr string, logger *log.Logger) error {
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		h, err := createNamedPipe(pipeName)
		if err != nil {
			logger.Printf("[winbridge] CreateNamedPipe failed: %v", err)
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(500 * time.Millisecond):
				continue
			}
		}
		if err := connectPipeOverlapped(ctx, h); err != nil {
			_ = windows.CloseHandle(h)
			if ctx.Err() != nil {
				return ctx.Err()
			}
			logger.Printf("[winbridge] ConnectNamedPipe failed: %v", err)
			continue
		}
		go bridgeSession(ctx, h, remoteAddr, logger)
	}
}

type overlappedPipe struct {
	h      windows.Handle
	mu     sync.Mutex
	closed bool
}

func (p *overlappedPipe) isClosed() bool {
	p.mu.Lock()
	c := p.closed
	p.mu.Unlock()
	return c
}

func (p *overlappedPipe) Read(b []byte) (int, error) {
	if p.isClosed() {
		return 0, io.EOF
	}
	ev, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		return 0, err
	}
	defer windows.CloseHandle(ev)

	var ov windows.Overlapped
	ov.HEvent = ev

	var n uint32
	err = windows.ReadFile(p.h, b, &n, &ov)
	if err != nil {
		if !errors.Is(err, windows.ERROR_IO_PENDING) {
			if errors.Is(err, windows.ERROR_BROKEN_PIPE) || errors.Is(err, windows.ERROR_PIPE_NOT_CONNECTED) {
				return 0, io.EOF
			}
			return 0, err
		}
		if _, werr := windows.WaitForSingleObject(ev, windows.INFINITE); werr != nil {
			return 0, werr
		}
		if gerr := windows.GetOverlappedResult(p.h, &ov, &n, false); gerr != nil {
			if errors.Is(gerr, windows.ERROR_BROKEN_PIPE) || errors.Is(gerr, windows.ERROR_PIPE_NOT_CONNECTED) {
				return 0, io.EOF
			}
			return 0, gerr
		}
	}
	return int(n), nil
}

func (p *overlappedPipe) Write(b []byte) (int, error) {
	if p.isClosed() {
		return 0, net.ErrClosed
	}
	ev, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		return 0, err
	}
	defer windows.CloseHandle(ev)

	var ov windows.Overlapped
	ov.HEvent = ev

	var n uint32
	err = windows.WriteFile(p.h, b, &n, &ov)
	if err != nil {
		if !errors.Is(err, windows.ERROR_IO_PENDING) {
			return 0, err
		}
		if _, werr := windows.WaitForSingleObject(ev, windows.INFINITE); werr != nil {
			return 0, werr
		}
		if gerr := windows.GetOverlappedResult(p.h, &ov, &n, false); gerr != nil {
			return 0, gerr
		}
	}
	return int(n), nil
}

// Cancel aborts in-flight overlapped I/O without closing the handle.
func (p *overlappedPipe) Cancel() {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.closed = true
	p.mu.Unlock()
	_ = windows.CancelIoEx(p.h, nil)
}

// Close disconnects and closes the underlying handle. Must be called only after all I/O goroutines have exited.
func (p *overlappedPipe) Close() {
	p.Cancel()
	_, _, _ = procDisconnectNamedPip.Call(uintptr(p.h))
	_ = windows.CloseHandle(p.h)
}

func bridgeSession(ctx context.Context, h windows.Handle, remoteAddr string, logger *log.Logger) {
	pipe := &overlappedPipe{h: h}
	defer pipe.Close()

	dialer := net.Dialer{Timeout: 3 * time.Second}
	tcpConn, err := dialer.DialContext(ctx, "tcp", remoteAddr)
	if err != nil {
		logger.Printf("[winbridge] Dial tcp://%s failed: %v", remoteAddr, err)
		return
	}
	if tc, ok := tcpConn.(*net.TCPConn); ok {
		_ = tc.SetNoDelay(true)
	}
	logger.Printf("[winbridge] Connected pipe client to tcp://%s", remoteAddr)

	var cancelIOOnce sync.Once
	cancelIO := func() {
		cancelIOOnce.Do(func() {
			_ = tcpConn.Close()
			pipe.Cancel()
		})
	}
	defer cancelIO()

	sessionCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	watcherDone := make(chan struct{})
	go func() {
		defer close(watcherDone)
		<-sessionCtx.Done()
		cancelIO()
	}()

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		defer cancel()
		if _, err := io.Copy(tcpConn, pipe); err != nil && !errors.Is(err, io.EOF) && sessionCtx.Err() == nil {
			logger.Printf("[winbridge] pipe->tcp error: %v", err)
		}
	}()
	go func() {
		defer wg.Done()
		defer cancel()
		if _, err := io.Copy(pipe, tcpConn); err != nil && !errors.Is(err, io.EOF) && sessionCtx.Err() == nil {
			logger.Printf("[winbridge] tcp->pipe error: %v", err)
		}
	}()
	wg.Wait()
	cancel()
	<-watcherDone
	logger.Printf("[winbridge] Session closed (tcp://%s)", remoteAddr)
}
