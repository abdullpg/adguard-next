// Package featuremode defines operating modes that decide which optional
// features are enabled.  A mode is chosen once in the configuration file and
// is read at start.
//
// The modes are:
//
//   - [Safe]: only the features that are needed for the core service.  Use this
//     mode when a new feature misbehaves.
//   - [Standard]: the default.  Every feature that has been tested is enabled.
//   - [Lab]: the same as [Standard].  Reserved for experimental features that
//     are not yet enabled by default.
package featuremode

import (
	"fmt"
)

// Mode is an operating mode of the service.
type Mode string

// Operating modes.
const (
	Safe     Mode = "safe"
	Standard Mode = "standard"
	Lab      Mode = "lab"
)

// Feature is the name of an optional feature.
type Feature string

// Optional features.
const (
	// QueryLogLiveStream is the GET /control/querylog/stream endpoint.
	QueryLogLiveStream Feature = "querylog_live_stream"

	// UpstreamDiagnostics is the POST /control/diagnostics/upstream endpoint.
	UpstreamDiagnostics Feature = "upstream_diagnostics"

	// ClientFilteringSchedule is the filtering_schedule setting of clients.
	ClientFilteringSchedule Feature = "client_filtering_schedule"

	// ConfigSnapshots is the config export and snapshot rollback endpoints.  The
	// snapshots themselves are always taken, see home.takeConfigSnapshot.
	ConfigSnapshots Feature = "config_snapshots"

	// ConfigImpact is the POST /control/config/impact endpoint, which compares a
	// proposed configuration with the current one without applying it.
	ConfigImpact Feature = "config_impact"

	// StatsCompare is the GET /control/stats/compare endpoint, which compares
	// the current statistics window with the previous one.
	StatsCompare Feature = "stats_compare"

	// PolicyProfiles is the policy profile store and the preview of applying a
	// profile to clients.
	PolicyProfiles Feature = "policy_profiles"
)

// Parse returns the mode for s.  An empty s means [Standard].  It returns an
// error for an unknown mode.
func Parse(s string) (m Mode, err error) {
	switch m = Mode(s); m {
	case "":
		return Standard, nil
	case Safe, Standard, Lab:
		return m, nil
	default:
		return "", fmt.Errorf("unknown feature mode %q: want %q, %q, or %q", s, Safe, Standard, Lab)
	}
}

// Enabled reports whether feature f is enabled in mode m.  An unknown feature
// is never enabled, so that a typo cannot switch on an untested code path.
func (m Mode) Enabled(f Feature) (ok bool) {
	switch f {
	case QueryLogLiveStream, UpstreamDiagnostics, ClientFilteringSchedule, ConfigSnapshots, ConfigImpact, StatsCompare, PolicyProfiles:
		return m != Safe
	default:
		return false
	}
}
