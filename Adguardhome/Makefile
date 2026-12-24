# Keep the Makefile POSIX-compliant.  We currently allow hyphens in target
# names, but that may change in the future.
#
# See https://pubs.opengroup.org/onlinepubs/9799919799/utilities/make.html.
.POSIX:

# This comment is used to simplify checking local copies of the Makefile.  Bump
# this number every time a significant change is made to this Makefile.
#
# AdGuard-Project-Version: 12

# Don't name these macros "GO" etc., because GNU Make apparently makes them
# exported environment variables with the literal value of "${GO:-go}" and so
# on, which is not what we need.  Use a dot in the name to make sure that users
# don't have an environment variable with the same name.
#
# See https://unix.stackexchange.com/q/646255/105635.
GO.MACRO = $${GO:-go}
VERBOSE.MACRO = $${VERBOSE:-0}

CHANNEL = development
# The only web UI: ../adguard-next (SolidJS, pnpm).  embed-ui copies its build into build/static/.
UI_DIR = ../adguard-next
DIST_DIR = dist
GOAMD64 = v1
GOPROXY = https://proxy.golang.org|direct
GOTELEMETRY = off
GOTOOLCHAIN = go1.27.3
GPG_KEY = devteam@adguard.com
GPG_KEY_PASSPHRASE = not-a-real-password
PNPM = pnpm
RACE = 0
REVISION = $${REVISION:-$$(git rev-parse --short HEAD)}
SIGN = 1
VERSION = v1.2.0

NEXTAPI = 0

# Macros for the build-release target.  If FRONTEND_PREBUILT is 0, the default,
# the macro $(BUILD_RELEASE_DEPS_$(FRONTEND_PREBUILT)) expands into
# BUILD_RELEASE_DEPS_0, and so both frontend and backend dependencies are
# fetched and the frontend is built.  Otherwise, if FRONTEND_PREBUILT is 1, only
# backend dependencies are fetched and the frontend isn't rebuilt.
#
# TODO(a.garipov): We could probably do that from .../build-release.sh, but that
# would mean either calling make from inside make or duplicating commands in two
# places, both of which don't seem to me like nice solutions.
FRONTEND_PREBUILT = 0
BUILD_RELEASE_DEPS_0 = deps ui-build
BUILD_RELEASE_DEPS_1 = go-deps

# TODO(f.setrakov): Remove the bin directory from the paths, as it is no longer
# needed.
ENV = env \
	CHANNEL='$(CHANNEL)' \
	DIST_DIR='$(DIST_DIR)' \
	GO="$(GO.MACRO)" \
	GOAMD64='$(GOAMD64)' \
	GOPROXY='$(GOPROXY)' \
	GOTELEMETRY='$(GOTELEMETRY)' \
	GOTOOLCHAIN='$(GOTOOLCHAIN)' \
	GPG_KEY='$(GPG_KEY)' \
	GPG_KEY_PASSPHRASE='$(GPG_KEY_PASSPHRASE)' \
	NEXTAPI='$(NEXTAPI)' \
	PATH="$${PWD}/bin:$$("$(GO.MACRO)" env GOPATH)/bin:$${PATH}" \
	RACE='$(RACE)' \
	REVISION="$(REVISION)" \
	SIGN='$(SIGN)' \
	VERBOSE="$(VERBOSE.MACRO)" \
	VERSION="$(VERSION)" \

# Keep the line above blank.

ENV_MISC = env \
	PATH="$${PWD}/bin:$$("$(GO.MACRO)" env GOPATH)/bin:$${PATH}" \
	VERBOSE="$(VERBOSE.MACRO)" \

# Keep the line above blank.

# Keep this target first, so that a naked make invocation triggers a full build.
.PHONY: build
build: deps quick-build

.PHONY: init
init: ; git config core.hooksPath ./scripts/hooks

.PHONY: quick-build
quick-build: ui-build go-build

.PHONY: deps lint test
deps: ui-deps go-deps
lint: ui-typecheck go-lint
test: ui-test go-test

# Here and below, keep $(SHELL) in quotes, because on Windows this will expand
# to something like "C:/Program Files/Git/usr/bin/sh.exe".

.PHONY: build-release pack-release
build-release: $(BUILD_RELEASE_DEPS_$(FRONTEND_PREBUILT))
	$(ENV) "$(SHELL)" ./scripts/make/build-release.sh
pack-release:  ; $(ENV) "$(SHELL)" ./scripts/make/pack-release.sh

.PHONY: ui-build ui-deps ui-typecheck ui-test
ui-deps:      ; $(PNPM) --dir $(UI_DIR) install --frozen-lockfile
ui-typecheck: ; $(PNPM) --dir $(UI_DIR) typecheck
ui-test:      ; $(PNPM) --dir $(UI_DIR) test
ui-build:     ; $(PNPM) --dir $(UI_DIR) build && $(MAKE) embed-ui UI_DIST="$(abspath $(UI_DIR))/apps/web/dist"

# TODO(a.garipov): Think about making RACE='1' the default for all targets.
.PHONY: go-bench go-build go-deps go-env go-fuzz go-lint go-test go-upd-tools
go-bench:     ; $(ENV)          "$(SHELL)"    ./scripts/make/go-bench.sh
go-build:     ; $(ENV)          "$(SHELL)"    ./scripts/make/go-build.sh
go-deps:      ; $(ENV)          "$(SHELL)"    ./scripts/make/go-deps.sh
go-env:       ; $(ENV)          "$(GO.MACRO)" env
go-fuzz:      ; $(ENV)          "$(SHELL)"    ./scripts/make/go-fuzz.sh
go-lint:      ; $(ENV)          "$(SHELL)"    ./scripts/make/go-lint.sh
go-test:      ; $(ENV) RACE='1' "$(SHELL)"    ./scripts/make/go-test.sh
go-upd-tools: ; $(ENV)          "$(SHELL)"    ./scripts/make/go-upd-tools.sh

.PHONY: go-check
go-check: go-lint go-test

# A quick check to make sure that all operating systems relevant to the
# development of the project can be typechecked and built successfully.
#
# NOTE: It is also important to check on both 32- and 64-bit systems.
.PHONY: go-os-check
go-os-check:
	$(ENV) GOOS='darwin'  "$(GO.MACRO)" vet ./...
	$(ENV) GOOS='freebsd' "$(GO.MACRO)" vet ./...
	$(ENV) GOOS='openbsd' "$(GO.MACRO)" vet ./...
	$(ENV) GOOS='windows' "$(GO.MACRO)" vet ./...

	$(ENV) GOARCH='amd64' GOOS='linux' "$(GO.MACRO)" vet ./...
	$(ENV) GOARCH='386'   GOOS='linux' "$(GO.MACRO)" vet ./...

.PHONY: txt-lint
txt-lint: ; $(ENV) "$(SHELL)" ./scripts/make/txt-lint.sh

.PHONY: md-lint sh-lint
md-lint: ; $(ENV_MISC) "$(SHELL)" ./scripts/make/md-lint.sh
sh-lint: ; $(ENV_MISC) "$(SHELL)" ./scripts/make/sh-lint.sh

# TODO(a.garipov):  Re-add openapi-lint.

# embed-ui copies a prebuilt web UI into build/static/, the directory that main.go
# embeds (see internal/home/home.go, fs.Sub of "build/static").
# The UI in build/ is generated and not tracked.  Usage:
#   make embed-ui UI_DIST=/path/to/dist
embed-ui:
	test -n "$(UI_DIST)" && test -f "$(UI_DIST)/index.html"
	find build -mindepth 1 ! -name gitkeep -delete
	mkdir -p build/static
	cp -r "$(UI_DIST)"/. build/static/
	cp build/static/index.html build/static/login.html
	cp build/static/index.html build/static/install.html
