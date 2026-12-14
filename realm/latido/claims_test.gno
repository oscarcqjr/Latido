package latido

import (
	"strconv"
	"strings"
	"testing"
	"time"
)

const alice = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
const bob = "g15cuun2pke5kft24a3m5tpjm4l0wse25mk0zs7d"

func isolateClaims() func() {
	oldProofs, oldIndex, oldUsers := proofs, proofIndex, userIndex
	oldDays, oldStats := lastClaim, activities
	ctx := testing.GetContext()
	proofs = make(map[string]Proof)
	proofIndex = make(map[int]string)
	userIndex = make(map[string]string)
	lastClaim = make(map[string]int64)
	activities = make(map[string]activity)
	return func() {
		proofs, proofIndex, userIndex = oldProofs, oldIndex, oldUsers
		lastClaim, activities = oldDays, oldStats
		testing.SetContext(ctx)
	}
}

func at(second int64) {
	ctx := testing.GetContext()
	ctx.Time = time.Unix(second, 0)
	testing.SetContext(ctx)
}

func sample(user, id string, n int) Proof {
	s := strconv.Itoa(n)
	return Proof{User: user, ChallengeID: id, SessionHash: strings.Repeat("0", 64-len(s)) + s, Score: 85, Day: utcDay(blockTime())}
}

func TestUTCClaims(t *testing.T) {
	restore := isolateClaims()
	defer restore()
	const midnight = 20000 * 86400
	at(midnight - 1)
	if StreakOf(alice) != 0 || HasProof(alice, "race") || utcDay(-1) != -1 {
		t.Fatal("unexpected initial state")
	}
	recordProof(sample(alice, "race", 1))
	rejected(t, "latido: daily limit", func() { recordProof(sample(alice, "race", 2)) })
	rejected(t, "latido: session already claimed", func() { recordProof(sample(bob, "bike", 1)) })
	if ProofCount() != 1 || PointsOf(alice) != 85 || HasProof(bob, "bike") {
		t.Fatal("rejected claim changed state")
	}
	recordProof(sample(alice, "bike", 2))
	recordProof(sample(bob, "race", 3))
	if StreakOf(alice) != 1 || PointsOf(alice) != 170 || PointsOf(bob) != 85 {
		t.Fatal("same day or account isolation")
	}
	at(midnight)
	recordProof(sample(alice, "race", 4))
	if StreakOf(alice) != 2 || StreakOf(bob) != 1 || PointsOf(alice) != 255 {
		t.Fatal("UTC boundary")
	}
	at(midnight + 86400)
	if StreakOf(alice) != 2 || StreakOf(bob) != 0 {
		t.Fatal("yesterday should still count")
	}
	at(midnight + 2*86400)
	if StreakOf(alice) != 0 || !HasProof(alice, "bike") {
		t.Fatal("stale streak or lost historical proof")
	}
	rejected(t, "latido: session already claimed", func() { recordProof(sample(alice, "race", 1)) })
	recordProof(sample(alice, "race", 5))
	if StreakOf(alice) != 1 || PointsOf(alice) != 340 {
		t.Fatal("restart after gap")
	}
}

func TestHistoryPages(t *testing.T) {
	restore := isolateClaims()
	defer restore()
	for i := 1; i <= 55; i++ {
		recordProof(sample(alice, "c"+strconv.Itoa(i), i))
	}
	page := History(0, 500)
	if len(page) != 50 || len(History(50, 50)) != 5 || len(HistoryOf(alice, 0, 51)) != 50 ||
		len(History(-1, 1)) != 0 || len(History(55, 1)) != 0 || len(History(0, 0)) != 0 ||
		len(History(9223372036854775807, 50)) != 0 || len(HistoryOf(bob, 0, 50)) != 0 {
		t.Fatal("invalid page bounds")
	}
	for i, p := range page {
		if p.Number != i+1 || p.ChallengeID != "c"+strconv.Itoa(i+1) {
			t.Fatal("expected numeric order")
		}
	}
	hash := page[0].SessionHash
	page[0].Score = 0
	p, ok := ProofByHash(hash)
	if !ok || p.Score != 85 || HistoryOf(alice, 49, 2)[1].Number != 51 {
		t.Fatal("unexpected stored proof")
	}
	if _, ok := ProofByHash("absent"); ok {
		t.Fatal("unknown hash")
	}
}

// Near-limit counter states cannot be built economically by regular claims.
// A rejection must preserve existing entries as well as all five map sizes.
func TestClaimCounterLimits(t *testing.T) {
	restore := isolateClaims()
	defer restore()
	const max = 9223372036854775807
	first := sample(bob, "first", 1)
	recordProof(first)
	first.Number = 1
	attempt := sample(alice, "second", 2)
	for _, before := range []activity{
		{Points: max - 84, Count: 1, Streak: 1, LastDay: attempt.Day},
		{Points: 85, Count: max, Streak: 1, LastDay: attempt.Day},
	} {
		activities[alice] = before
		rejected(t, "latido: counter overflow", func() { recordProof(attempt) })
		if len(proofs) != 1 || proofs[first.SessionHash] != first ||
			len(proofIndex) != 1 || proofIndex[1] != first.SessionHash ||
			len(userIndex) != 1 || userIndex[bob+":1"] != first.SessionHash ||
			len(lastClaim) != 1 || lastClaim[bob+":first"] != first.Day ||
			len(activities) != 2 || activities[alice] != before ||
			activities[bob] != (activity{85, 1, 1, first.Day}) {
			t.Fatal("overflow mutated ledger")
		}
	}
	activities[alice] = activity{max - 85, max - 1, 1, attempt.Day}
	recordProof(attempt)
	if PointsOf(alice) != max || ProofCountOf(alice) != max || ProofCount() != 2 ||
		HistoryOf(alice, max-1, 50)[0].SessionHash != attempt.SessionHash {
		t.Fatal("maximum representable counters should be accepted")
	}
}
