package filtering

// dedupe.go: aturan yang tidak menambah apa-apa tidak ikut dimuat, supaya
// indeks mesin filter lebih kecil.  File daftar asli tidak diubah.

import (
	"bufio"
	"bytes"
	"hash/maphash"
	"io"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
)

// dedupeSuffix is appended to a filter file path to name its deduplicated copy.
const dedupeSuffix = ".dedup"

// skippedRules is the number of rules left out by the last deduplication.
var skippedRules atomic.Int64

// dedupeMu keeps two initializations from writing the same copy at once.
var dedupeMu sync.Mutex

// isDedupeCopy reports whether path names a copy made by [deduper.dedupeFile].
func isDedupeCopy(path string) (ok bool) {
	return strings.HasSuffix(path, dedupeSuffix) || strings.HasSuffix(path, dedupeSuffix+"2")
}

// SkippedRules returns the number of redundant blocking rules that were not
// loaded into the filtering engine.
func SkippedRules() (n int64) { return skippedRules.Load() }

// plainDomain returns the domain of a rule that is either "||domain^" without
// modifiers, in which case adblock is true, or a single-host hosts line.
func plainDomain(line []byte) (domain []byte, adblock bool) {
	if rest, ok := bytes.CutPrefix(line, []byte("||")); ok {
		if d, found := bytes.CutSuffix(rest, []byte("^")); found && isDomain(d) {
			return d, true
		}

		return nil, false
	}

	fields := bytes.Fields(line)
	if len(fields) == 2 && (string(fields[0]) == "0.0.0.0" || string(fields[0]) == "127.0.0.1") && isDomain(fields[1]) {
		return fields[1], false
	}

	return nil, false
}

// isDomain reports whether d consists of hostname characters only.
func isDomain(d []byte) (ok bool) {
	for _, c := range d {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '.' || c == '_') {
			return false
		}
	}

	return len(d) > 0
}

// eachRule calls f for every rule line of r, skipping blanks and comments.
func eachRule(r io.Reader, f func(line []byte)) (err error) {
	sc := bufio.NewScanner(r)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) > 0 && line[0] != '!' && line[0] != '#' {
			f(line)
		}
	}

	return sc.Err()
}

// deduper remembers the rules of all block lists by their hashes.
type deduper struct {
	seed    maphash.Seed
	blocked map[uint64]struct{}
	seen    map[uint64]struct{}
	// disabled are domains named in $badfilter rules.  Their "||domain^" may be
	// switched off, so it must not be treated as covering anything.
	disabled map[uint64]struct{}
	skipped  int64
}

// collect records the "||domain^" rules of one list.
func (dd *deduper) collect(r io.Reader) (err error) {
	return eachRule(r, func(line []byte) {
		if d, adblock := plainDomain(line); adblock {
			dd.blocked[maphash.Bytes(dd.seed, d)] = struct{}{}
		} else if bytes.HasSuffix(line, []byte("badfilter")) {
			s, _, _ := strings.Cut(strings.TrimPrefix(string(line), "||"), "^")
			dd.disabled[maphash.String(dd.seed, s)] = struct{}{}
		}
	})
}

// covered reports whether a "||parent^" rule already blocks d.  With self set,
// a rule for d itself counts too.  Bare top-level domains are not considered.
func (dd *deduper) covered(d []byte, self bool) (ok bool) {
	for first := true; bytes.IndexByte(d, '.') >= 0; first = false {
		h := maphash.Bytes(dd.seed, d)
		if _, found := dd.blocked[h]; found && (self || !first) {
			if _, off := dd.disabled[h]; !off {
				return true
			}
		}

		d = d[bytes.IndexByte(d, '.')+1:]
	}

	return false
}

// write copies the rules of r that still add something to w.
func (dd *deduper) write(w *bufio.Writer, r io.Reader) (err error) {
	return eachRule(r, func(line []byte) {
		h := maphash.Bytes(dd.seed, line)
		_, dup := dd.seen[h]
		if !dup {
			dd.seen[h] = struct{}{}
			if d, adblock := plainDomain(line); d != nil {
				dup = dd.covered(d, !adblock)
			}
		}

		if dup {
			dd.skipped++

			return
		}

		_, _ = w.Write(line)
		_ = w.WriteByte('\n')
	})
}

// dedupeFile writes the deduplicated copy of the list at path and returns its
// path.  The rename keeps the copy that the running engine has open intact.
func (dd *deduper) dedupeFile(path string) (out string, err error) {
	src, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer func() { _ = src.Close() }()

	tmp := path + dedupeSuffix + ".tmp"
	dst, err := os.Create(tmp)
	if err != nil {
		return "", err
	}
	defer func() { _ = dst.Close() }()

	w := bufio.NewWriter(dst)
	if err = dd.write(w, src); err != nil {
		return "", err
	}

	if err = w.Flush(); err != nil {
		return "", err
	}

	// Windows cannot rename an open file.
	if err = dst.Close(); err != nil {
		return "", err
	}

	// Windows also cannot replace the copy that the running engine holds open,
	// so the second name is used then.  The engine holds only one of the two.
	for _, out = range []string{path + dedupeSuffix, path + dedupeSuffix + "2"} {
		if err = os.Rename(tmp, out); err == nil {
			return out, nil
		}
	}

	return "", err
}

// dedupeFilters returns filters with file paths replaced by deduplicated
// copies.  A list that cannot be processed is loaded as it is.
func dedupeFilters(filters []Filter) (res []Filter) {
	dedupeMu.Lock()
	defer dedupeMu.Unlock()

	dd := &deduper{
		seed:     maphash.MakeSeed(),
		blocked:  map[uint64]struct{}{},
		seen:     map[uint64]struct{}{},
		disabled: map[uint64]struct{}{},
	}

	for _, f := range filters {
		if len(f.Data) != 0 {
			_ = dd.collect(bytes.NewReader(f.Data))
		} else if file, err := os.Open(f.FilePath); err == nil {
			_ = dd.collect(file)
			_ = file.Close()
		}
	}

	res = slices.Clone(filters)
	for i, f := range res {
		if len(f.Data) != 0 || f.FilePath == "" {
			continue
		}

		if out, err := dd.dedupeFile(f.FilePath); err == nil {
			res[i].FilePath = out
		}
	}

	skippedRules.Store(dd.skipped)

	return res
}
