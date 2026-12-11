package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResolveRemoteAddr(t *testing.T) {
	dir := t.TempDir()

	// Default fallback
	got, err := resolveRemoteAddr("", "", dir)
	if err != nil || got != defaultRemoteAddr {
		t.Fatalf("default: got=%q err=%v", got, err)
	}

	// Config file next to exe
	cfgPath := filepath.Join(dir, configFileName)
	if err := os.WriteFile(cfgPath, []byte("# comment\n\ntcp://127.0.0.1:19999\n"), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}
	got, err = resolveRemoteAddr("", "", dir)
	if err != nil || got != "127.0.0.1:19999" {
		t.Fatalf("config file: got=%q err=%v", got, err)
	}

	// Env overrides config file
	got, err = resolveRemoteAddr("", "tcp://127.0.0.1:18888", dir)
	if err != nil || got != "127.0.0.1:18888" {
		t.Fatalf("env override: got=%q err=%v", got, err)
	}

	// Flag overrides env
	got, err = resolveRemoteAddr("127.0.0.1:17777", "tcp://127.0.0.1:18888", dir)
	if err != nil || got != "127.0.0.1:17777" {
		t.Fatalf("flag override: got=%q err=%v", got, err)
	}

	// Invalid address
	if _, err := resolveRemoteAddr("not-a-host-port", "", dir); err == nil {
		t.Fatal("expected error for invalid address")
	}
}
