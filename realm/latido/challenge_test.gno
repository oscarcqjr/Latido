package latido

import (
	"strings"
	"testing"
)

func TestChallengeIDs(t *testing.T) {
	for _, id := range []string{"a", "0", "cardio-30", "a--", strings.Repeat("z", 32)} {
		if !validID(id) {
			t.Fatal(id)
		}
	}
	for _, id := range []string{"", "-a", "A", "a_b", "a|b", "á", "a\n", strings.Repeat("z", 33)} {
		if validID(id) {
			t.Fatal(id)
		}
	}
}

func TestChallengeLifecycle(t *testing.T) {
	previous := challenges
	oldIndex := challengeIndex
	challengeIndex = make(map[int]string)
	defer func() { challengeIndex = oldIndex }()
	challenges = make(map[string]Challenge)
	defer func() { challenges = previous }()
	now := blockTime()
	createChallenge("test", "Test", now+60)
	want := Challenge{"test", "Test", true, now + 60, now}
	check := func() {
		if len(challenges) != 1 || challenges["test"] != want {
			t.Fatal("unexpected challenge state")
		}
	}
	check()
	rejected(t, "latido: duplicate challenge", func() { createChallenge("test", "Other", now+3) })
	check()
	rejected(t, "latido: invalid challenge", func() { createChallenge("x", "", now+60) })
	check()
	rejected(t, "latido: invalid challenge", func() { createChallenge("x|", "X", now+60) })
	check()
	for _, expires := range []int64{now - 1, now} {
		rejected(t, "latido: expiration must be in the future", func() { createChallenge("x", "X", expires) })
		check()
	}
	rejected(t, "latido: unknown challenge", func() { setChallengeActive("unknown", false) })
	check()
	for _, active := range []bool{false, true} {
		setChallengeActive("test", active)
		want.Active = active
		check()
	}
}

func TestActivationExpiry(t *testing.T) {
	ctx := testing.GetContext()
	defer testing.SetContext(ctx)
	previous := challenges
	oldIndex := challengeIndex
	challengeIndex = make(map[int]string)
	defer func() { challengeIndex = oldIndex }()
	challenges = make(map[string]Challenge)
	defer func() { challenges = previous }()
	now := blockTime()
	expires := now + 10
	createChallenge("first", "Race|One", expires)
	createChallenge("second", "Race Two", expires)
	check := func(first, second bool) {
		if len(challenges) != 2 ||
			challenges["first"] != (Challenge{"first", "Race|One", first, expires, now}) ||
			challenges["second"] != (Challenge{"second", "Race Two", second, expires, now}) {
			t.Fatal("unexpected challenge state or expiry")
		}
	}
	setChallengeActive("first", false)
	testing.SkipHeights(1)
	if blockTime() >= expires {
		t.Fatal("expected a live challenge")
	}
	setChallengeActive("first", true)
	check(true, true)
	setChallengeActive("first", false)
	for _, at := range []int64{expires, expires + 5} {
		testing.SkipHeights(1)
		if blockTime() != at {
			t.Fatal("unexpected block time")
		}
		rejected(t, "latido: challenge expired", func() { setChallengeActive("first", true) })
		check(false, true)
		rejected(t, "latido: challenge expired", func() { setChallengeActive("second", true) })
		check(false, true)
	}
	setChallengeActive("second", false)
	check(false, false)
}
