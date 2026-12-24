Copy of github.com/AdguardTeam/urlfilter v0.23.4 (GPL-3.0) with one change in
internal/lookup/shortcut.go: the shortcut index uses array keys and stores a
single rule inline, which saves about 60 MB with 1.2 million rules.  When the
module is upgraded, copy the new version here and apply the change again.

The upstream testdata (11 MB) is left out; copy it back to run the module tests.
