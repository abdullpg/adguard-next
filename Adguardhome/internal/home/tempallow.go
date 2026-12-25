package home

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// maxTempAllow is the longest temporary allow.
const maxTempAllow = 24 * time.Hour

var hostnameRe = regexp.MustCompile(`^[a-z0-9_]([a-z0-9_-]{0,62})(\.[a-z0-9_]([a-z0-9_-]{0,62}))*$`)

// tempAllowStore holds the allow rules that expire.  They are ordinary custom
// rules, saved here so that they are also removed after a restart.
type tempAllowStore struct {
	mu    sync.Mutex
	once  sync.Once
	path  string
	until map[string]time.Time
	// update changes the custom rules.
	update func(ctx context.Context, f func(rules []string) []string)
}

var tempAllows = &tempAllowStore{until: map[string]time.Time{}}

func tempRule(domain string) (rule string) { return "@@||" + domain + "^" }

func (s *tempAllowStore) start(dir string, l *slog.Logger) {
	s.once.Do(func() {
		s.path = filepath.Join(dir, "temp-allow.json")
		s.update = func(ctx context.Context, f func([]string) []string) {
			globalContext.filters.UpdateUserRules(ctx, f)
		}

		if b, err := os.ReadFile(s.path); err == nil {
			if err = json.Unmarshal(b, &s.until); err != nil {
				l.Warn("reading temporary allows", "err", err)
			}
		}

		go func() {
			for range time.Tick(15 * time.Second) {
				if globalContext.filters != nil {
					s.expire(context.Background(), time.Now())
				}
			}
		}()
	})
}

// save must be called with s.mu locked.
func (s *tempAllowStore) save() {
	b, err := json.Marshal(s.until)
	if err == nil && s.path != "" {
		_ = os.WriteFile(s.path, b, 0o600)
	}
}

// add allows domain for d.  A rule the user already has is left alone, so that
// it isn't removed later; ok is false in that case.
func (s *tempAllowStore) add(ctx context.Context, domain string, d time.Duration, now time.Time) (ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	_, ours := s.until[domain]
	ok = true
	s.update(ctx, func(rules []string) []string {
		if slices.Contains(rules, tempRule(domain)) {
			ok = ours

			return rules
		}

		return append(rules, tempRule(domain))
	})

	if ok {
		s.until[domain] = now.Add(d)
		s.save()
	}

	return ok
}

// expire removes the rules whose time is over.
func (s *tempAllowStore) expire(ctx context.Context, now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var over []string
	for domain, t := range s.until {
		if !now.Before(t) {
			over = append(over, tempRule(domain))
			delete(s.until, domain)
		}
	}

	if len(over) == 0 {
		return
	}

	s.update(ctx, func(rules []string) []string {
		return slices.DeleteFunc(rules, func(r string) bool { return slices.Contains(over, r) })
	})
	s.save()
}

// handleTempAllow is the handler for the POST /control/filtering/temp_allow
// HTTP API.
func (web *webAPI) handleTempAllow(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	req := struct {
		Domain  string `json:"domain"`
		Minutes int    `json:"minutes"`
	}{}

	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req)
	d := time.Duration(req.Minutes) * time.Minute
	if err != nil || !hostnameRe.MatchString(req.Domain) || d <= 0 || d > maxTempAllow {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "temp allow: need a domain and 1 to 1440 minutes")

		return
	}

	if !tempAllows.add(ctx, req.Domain, d, time.Now()) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusConflict, "temp allow: %s is already allowed by your own rule", req.Domain)
	}
}
