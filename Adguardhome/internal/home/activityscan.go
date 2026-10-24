package home

import (
	"encoding/json"

	"github.com/miekg/dns"
	"go.etcd.io/bbolt"
)

// activityScanMax bounds how many records one analysis reads, so a long
// retention cannot make an endpoint slow or memory hungry.
const activityScanMax = 200_000

// answerRcode returns the response code name of a packed DNS answer.  A
// successful answer without records is "NODATA", and a missing answer for a
// query that was not blocked is "NONE" (no response was recorded).
func answerRcode(packed []byte, blocked bool) string {
	if len(packed) == 0 {
		if blocked {
			return "BLOCKED"
		}

		return "NONE"
	}

	msg := &dns.Msg{}
	if msg.Unpack(packed) != nil {
		return "NONE"
	}

	if msg.Rcode == dns.RcodeSuccess && len(msg.Answer) == 0 {
		return "NODATA"
	}

	if name, ok := dns.RcodeToString[msg.Rcode]; ok {
		return name
	}

	return "OTHER"
}

// since returns the stored records newer than from (Unix milliseconds), most
// recent first, up to activityScanMax.
func (s *activityStore) since(from int64) (recs []*activityRecord) {
	_ = s.view(func(tx *bbolt.Tx) error {
		c := tx.Bucket(activityBucketEntries).Cursor()
		for k, v := c.Last(); k != nil && len(recs) < activityScanMax; k, v = c.Prev() {
			var rec activityRecord
			if json.Unmarshal(v, &rec) != nil {
				continue
			}

			if rec.At < from {
				break
			}

			recs = append(recs, &rec)
		}

		return nil
	})

	return recs
}
