SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.ONESHELL:
.DELETE_ON_ERROR:
MAKEFLAGS += --warn-undefined-variables
MAKEFLAGS += --no-builtin-rules
.DEFAULT_GOAL := help

-include .env

DEV_DEBUG_PORT ?= 9224
DEV_INSPECT_PORT ?=
DEV_ISOLATED ?= 0
DEV_TOOL_LOG ?= names
DEV_TAIL_LOGS ?= 1
DEV_LOG_LEVEL ?=
DEV_CHROMIUM_LOG ?= 1
DEV_PREPARE_ONLY ?= 0
DEV_ARGS ?=
ELECTRON_VERSION ?= 44.11.2
FROM_TAG ?= 0
PKGVER ?=
PKGREL ?=
CRX_URL ?=
CRX_SHA256 ?=
MSG ?=
CONFIRM ?= 0
GO_VERSION ?= 1.27.5
GO_ROOT ?= $(HOME)/.go/go$(GO_VERSION)
ifneq ($(wildcard $(GO_ROOT)/bin/go),)
export PATH := $(GO_ROOT)/bin:$(PATH)
endif

.PHONY: help all ci fmt lint lint-js lint-sh lint-py test test-app test-scripts \
	dev check-upstream build build-arch build-deb build-rpm build-appimage \
	build-win-bridge build-win-portable \
	deploy deploy-dry-run bump publish publish-aur clean clean-all

help: ## List all available targets
	@echo "Gemini Desktop Linux workflow targets:"
	awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_.-]+:.*## / {printf "  %-18s %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	echo ""
	echo "Options:"
	echo "  DEV_DEBUG_PORT=9224  Chrome DevTools port for make dev (0 to disable)"
	echo "  DEV_INSPECT_PORT=... Node inspector port for Electron main process"
	echo "  DEV_ISOLATED=1       Isolate XDG config/data/state dirs under .tmp/dev/home"
	echo "  DEV_TOOL_LOG=names   Connector tool call logging: off, names (default), or full"
	echo "  DEV_TAIL_LOGS=1      Stream connector.log and gemini.log to terminal (0 to disable)"
	echo "  DEV_LOG_LEVEL=...    Optional Electron main log level (e.g. debug)"
	echo "  DEV_CHROMIUM_LOG=1   Enable Chromium --enable-logging to chromium.log (0 to disable)"
	echo "  DEV_PREPARE_ONLY=1   Stage debug build and run N-API smoke check without GUI"
	echo "  ELECTRON_VERSION=... Bundled Electron version for deb/rpm/AppImage (default: $(ELECTRON_VERSION))"
	echo "  FROM_TAG=1           Build Arch package directly from PKGBUILD git tag source"
	echo "  PKGVER=...           Target pkgver for make bump (default: keep current)"
	echo "  PKGREL=...           Target pkgrel for make bump (default: increment or 1)"
	echo "  CRX_URL=...          Upstream CRX3 URL override when bumping pkgver"
	echo "  CRX_SHA256=...       Upstream CRX3 sha256 (auto-computed from CRX_URL if omitted)"
	echo "  MSG=\"...\"            Optional summary for bump/publish commit & tag messages"
	echo "  CONFIRM=1            Install Arch package via pacman in 'make all' / 'make deploy'"
	echo "  GO_VERSION=1.27.5    Preferred ~/.go/go<ver> toolchain when present locally"

all: lint test build-arch ## Run lint, test, Arch build (add CONFIRM=1 to install)
	@pkg_file="$$(ls -1t dist/gemini-desktop-linux-[0-9]*.pkg.tar.zst | head -n 1)"
	test -n "$$pkg_file"
	if [[ "$(CONFIRM)" == "1" ]]; then
		sudo pacman -U --noconfirm "$$pkg_file"
	else
		echo "[dry-run] Would install $$pkg_file via: sudo pacman -U --noconfirm \"$$pkg_file\""
		echo "Run 'make all CONFIRM=1' or 'make deploy CONFIRM=1' to install locally."
	fi

ci: lint test build ## CI pipeline entry point (read-only checks, tests, and build)

fmt: ## Format Python, Go, and Rust sources
	@uv run ruff format scripts/
	gofmt -w gemini-desktop-bin/connector
	cargo fmt --manifest-path gemini-desktop-bin/Cargo.toml

lint: lint-js lint-sh lint-py ## Run all read-only static checks

lint-js: ## Check JavaScript/CommonJS syntax
	@node --check gemini-desktop-bin/prepare.cjs
	node --check gemini-desktop-bin/linux.cjs
	node --check gemini-desktop-bin/linux-auth.cjs
	node --check gemini-desktop-bin/linux-userscripts.cjs
	node --check gemini-desktop-bin/linux-settings-userscripts.js
	node --check scripts/patch-windows.mjs
	for f in userscripts/*.js; do
		[[ -f "$$f" ]] || continue
		node --check "$$f"
	done

lint-sh: ## Check shell script syntax
	@bash -n scripts/*.sh

lint-py: ## Lint Python scripts with ruff
	@uv run ruff check scripts/

test: test-app test-scripts ## Run all test suites

test-app: ## Run JS unit tests, Go connector tests, and Rust cargo check
	@bash scripts/build.sh test

test-scripts: ## Run Python unit tests for helper scripts
	@uv run python -m unittest discover -s scripts -p 'test_*.py'

dev: ## Stage debug build and launch Electron
	@DEV_DEBUG_PORT="$(DEV_DEBUG_PORT)" \
	DEV_INSPECT_PORT="$(DEV_INSPECT_PORT)" \
	DEV_ISOLATED="$(DEV_ISOLATED)" \
	DEV_TOOL_LOG="$(DEV_TOOL_LOG)" \
	DEV_TAIL_LOGS="$(DEV_TAIL_LOGS)" \
	DEV_LOG_LEVEL="$(DEV_LOG_LEVEL)" \
	DEV_CHROMIUM_LOG="$(DEV_CHROMIUM_LOG)" \
	DEV_PREPARE_ONLY="$(DEV_PREPARE_ONLY)" \
	DEV_ARGS="$(DEV_ARGS)" \
	bash scripts/build.sh dev

check-upstream: ## Check for Windows and macOS upstream updates
	@uv run python scripts/check_upstream.py

build: ## Build .pkg.tar.zst, .deb, .rpm, and AppImage into dist/
	@ELECTRON_VERSION="$(ELECTRON_VERSION)" FROM_TAG="$(FROM_TAG)" bash scripts/build.sh all

build-arch: ## Build Arch Linux package (.pkg.tar.zst) into dist/
	@FROM_TAG="$(FROM_TAG)" bash scripts/build.sh arch

build-deb: ## Build Debian/Ubuntu package (.deb) into dist/
	@ELECTRON_VERSION="$(ELECTRON_VERSION)" bash scripts/build.sh deb

build-rpm: ## Build Fedora/RHEL package (.rpm) into dist/
	@ELECTRON_VERSION="$(ELECTRON_VERSION)" bash scripts/build.sh rpm

build-appimage: ## Build standalone AppImage into dist/
	@ELECTRON_VERSION="$(ELECTRON_VERSION)" bash scripts/build.sh appimage

WIN_REMOTE_ADDR ?= 127.0.0.1:18710

build-win-bridge: ## Cross-compile Windows GeminiConnector.exe (Named Pipe <-> TCP bridge) into dist/
	@mkdir -p dist
	cd gemini-desktop-bin/connector
	GOCACHE="$(CURDIR)/.tmp/cache/go-cache" \
	GOMODCACHE="$(CURDIR)/.tmp/cache/go-mod" \
	CGO_ENABLED=0 GOOS=windows GOARCH=amd64 \
	go build -trimpath -ldflags="-s -w -H=windowsgui" -o "$(CURDIR)/dist/GeminiConnector.exe" ./cmd/gemini-connector-winbridge
	ls -lh "$(CURDIR)/dist/GeminiConnector.exe"

build-win-portable: build-win-bridge ## Package portable Windows client zip with bridged GeminiConnector.exe into dist/
	@pkgver="$$(awk -F= '/^pkgver=/{print $$2; exit}' gemini-desktop-bin/PKGBUILD)"
	crx=".tmp/cache/srcdest/Gemini-$${pkgver}.crx3"
	test -f "$$crx" || { echo "Missing $$crx; run 'make dev DEV_PREPARE_ONLY=1' or 'make build-arch' first." >&2; exit 1; }
	work=".tmp/build/win-portable"
	rm -rf "$$work"
	mkdir -p "$$work/installer" "$$work/payload"
	7z x -y "$$crx" "-o$$work/installer" "GeminiSetup-teamfood-$${pkgver}_uncompressed.exe" >/dev/null
	7z x -y "$$work/installer/GeminiSetup-teamfood-$${pkgver}_uncompressed.exe" "-o$$work/payload" "app-$${pkgver}/*" >/dev/null
	cp -f dist/GeminiConnector.exe "$$work/payload/app-$${pkgver}/GeminiConnector.exe"
	printf '# Remote Linux gemini-connector TCP endpoint (via ssh -L)\n%s\n' "$(WIN_REMOTE_ADDR)" > "$$work/payload/app-$${pkgver}/gemini-connector-bridge.txt"
	out="$(CURDIR)/dist/Gemini-Desktop-win-remote-$${pkgver}.zip"
	rm -f "$$out"
	(cd "$$work/payload" && 7z a -tzip -mx=5 "$$out" "app-$${pkgver}" >/dev/null)
	rm -rf "$$work"
	ls -lh "$$out"

deploy-dry-run: build-arch ## Verify Arch package and preview local deployment
	@pkg_file="$$(ls -1t dist/gemini-desktop-linux-[0-9]*.pkg.tar.zst | head -n 1)"
	test -n "$$pkg_file"
	echo "[dry-run] Would install $$pkg_file via: sudo pacman -U --noconfirm \"$$pkg_file\""

deploy: build-arch ## Build Arch package and install locally (requires CONFIRM=1)
	@if [[ "$(CONFIRM)" != "1" ]]; then
		echo "Error: deploy requires CONFIRM=1 (or run 'make deploy-dry-run')." >&2
		exit 1
	fi
	pkg_file="$$(ls -1t dist/gemini-desktop-linux-[0-9]*.pkg.tar.zst | head -n 1)"
	test -n "$$pkg_file"
	sudo pacman -U --noconfirm "$$pkg_file"

bump: ## Update PKGBUILD/.SRCINFO version, commit, and create git tag
	@PKGVER_OVERRIDE="$(PKGVER)" \
	PKGREL_OVERRIDE="$(PKGREL)" \
	CRX_URL_OVERRIDE="$(CRX_URL)" \
	CRX_SHA256_OVERRIDE="$(CRX_SHA256)" \
	MSG="$(MSG)" \
	bash scripts/release.sh bump

publish: ## Push main + tag so CI builds GitHub Release and syncs AUR
	@MSG="$(MSG)" bash scripts/release.sh publish

publish-aur: ## Manually generate, verify, and push all AUR packages
	@MSG="$(MSG)" bash scripts/release.sh publish-aur

clean: ## Remove dist/, .tmp/dev/, and .tmp/build/ (keep .tmp/cache/)
	@chmod -R u+w .tmp/build 2>/dev/null || true
	rm -rf dist .tmp/dev .tmp/build

clean-all: clean ## Remove dist/ and all .tmp/ build & download caches
	@chmod -R u+w .tmp/cache 2>/dev/null || true
	rm -rf .tmp/cache
