package client

import (
	"testing"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/schedule"
	"github.com/stretchr/testify/assert"
)

func TestFilteringEnabledAt(t *testing.T) {
	now := time.Date(2026, 10, 22, 22, 0, 0, 0, time.UTC)

	testCases := []struct {
		name    string
		enabled bool
		sched   *schedule.Weekly
		want    bool
	}{{
		name:    "own_setting_on_no_schedule",
		enabled: true,
		sched:   nil,
		want:    true,
	}, {
		name:    "own_setting_off_no_schedule",
		enabled: false,
		sched:   nil,
		want:    false,
	}, {
		name:    "own_setting_off_empty_schedule",
		enabled: false,
		sched:   schedule.EmptyWeekly(),
		want:    false,
	}, {
		name:    "own_setting_off_schedule_contains_now",
		enabled: false,
		sched:   schedule.FullWeekly(),
		want:    true,
	}, {
		name:    "own_setting_on_schedule_contains_now",
		enabled: true,
		sched:   schedule.FullWeekly(),
		want:    true,
	}}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, filteringEnabledAt(tc.enabled, tc.sched, now))
		})
	}
}
