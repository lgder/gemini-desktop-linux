package main

import (
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
)

const (
	defaultPipeName   = `\\.\pipe\Google.Gemini.Connector`
	defaultRemoteAddr = "127.0.0.1:18710"
	configFileName    = "gemini-connector-bridge.txt"
)

// resolveRemoteAddr determines the TCP host:port target in priority order:
// 1. explicit --remote flag
// 2. GEMINI_CONNECTOR_ADDR environment variable
// 3. first non-empty, non-comment line in gemini-connector-bridge.txt next to the executable
// 4. default 127.0.0.1:18710
func resolveRemoteAddr(flagVal, envVal, exeDir string) (string, error) {
	candidates := []string{
		strings.TrimSpace(flagVal),
		strings.TrimSpace(envVal),
	}
	if exeDir != "" {
		if line := readConfigLine(filepath.Join(exeDir, configFileName)); line != "" {
			candidates = append(candidates, line)
		}
	}
	candidates = append(candidates, defaultRemoteAddr)

	for _, raw := range candidates {
		if raw == "" {
			continue
		}
		return normalizeTCPAddr(raw)
	}
	return defaultRemoteAddr, nil
}

func normalizeTCPAddr(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if len(s) >= 6 && strings.EqualFold(s[:6], "tcp://") {
		s = strings.TrimSpace(s[6:])
	}
	host, port, err := net.SplitHostPort(s)
	if err != nil || strings.TrimSpace(host) == "" || strings.TrimSpace(port) == "" {
		return "", fmt.Errorf("invalid remote TCP address %q (expected host:port or tcp://host:port)", raw)
	}
	return net.JoinHostPort(host, port), nil
}

func readConfigLine(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(strings.TrimPrefix(string(data), "\uFEFF"), "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		return trimmed
	}
	return ""
}
