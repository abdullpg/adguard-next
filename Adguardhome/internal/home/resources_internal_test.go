package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestProcParsing(t *testing.T) {
	assert.EqualValues(t, 2048, statusBytes("Name:\tx\nVmRSS:\t       2 kB\n", "VmRSS"))
	assert.EqualValues(t, 30, statTicks("1 (a b) S 1 1 1 0 -1 0 0 0 0 0 10 20 0 0"))
}
