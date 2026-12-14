package latido

import (
	"strings"
	"testing"
)

func TestSignedSyntax(t *testing.T) {
	if !validDomain("Dev_1.2-0", "gno.land/r/dev/latido") || !validUser(alice) ||
		!validHash(strings.Repeat("a0", 32)) {
		t.Fatal("valid syntax rejected")
	}
	for _, network := range []string{"", "-chain", "dev|a", strings.Repeat("x", 49)} {
		if validDomain(network, "gno.land/r") {
			t.Fatal(network)
		}
	}
	for _, path := range []string{"gno.land", "gno.land/R", "a//b", "gno.land/", "a/-x", "a/" + strings.Repeat("x", 65)} {
		if validDomain("dev", path) {
			t.Fatal(path)
		}
	}
	if validUser("g1"+strings.Repeat("b", 38)) || validUser("x1"+alice[2:]) ||
		validHash(strings.Repeat("A", 64)) || validHash(strings.Repeat("1", 63)+"|") {
		t.Fatal("malformed field accepted")
	}
}

func TestVerifyLimits(t *testing.T) {
	old, key, index := challenges, oracleKey, challengeIndex
	defer func() { challenges, oracleKey, challengeIndex = old, key, index }()
	challengeIndex = make(map[int]string)
	challenges = make(map[string]Challenge)
	oracleKey = nil
	p := sample(alice, "race", 1)
	now := blockTime()
	createChallenge("race", "Race", now+20)
	check := func(err string, at, until int64) {
		rejected(t, "latido: "+err, func() {
			verifyProof(p, "dev", "gno.land/r/dev/latido", at, until, "")
		})
	}
	check("oracle not configured", now, now+1)
	check("attestation expired", now, now)
	check("attestation expired", now, now-1)
	check("challenge expired", now+20, now+21)
	check("challenge expired", now+21, now+22)
	p.ChallengeID = "a|b"
	check("invalid challenge", now, now+1)
}

func TestPublicViews(t *testing.T) {
	restore := isolateClaims()
	defer restore()
	old, index := challenges, challengeIndex
	defer func() { challenges, challengeIndex = old, index }()
	challenges = make(map[string]Challenge)
	challengeIndex = make(map[int]string)
	const base = "/r/dev/latido:"
	const attack = "<img src=x>\n[link](javascript:bad)&amp;|" + string(0x202e)
	createChallenge("z", attack, blockTime()+5)
	createChallenge("a", "Carrera", blockTime()+10)
	page := Challenges(0, 50)
	if len(page) != 2 || page[0].ID != "z" || page[1].ID != "a" {
		t.Fatal("creation order")
	}
	page[0].Name = "changed"
	if c, ok := ChallengeByID("z"); !ok || c.Name != attack {
		t.Fatal("stored challenge changed")
	}
	for _, path := range []string{"", "challenge/z"} {
		s := render(base, path)
		if strings.Contains(s, "<img") || strings.Contains(s, "[link]") ||
			strings.Contains(s, "javascript:") || strings.Contains(s, string(0x202e)) ||
			!strings.Contains(s, "&#60;img") {
			t.Fatal("unexpected public markup: " + s)
		}
	}
	for _, path := range []string{"unknown", "proof/invalid", "user/<img>", "challenge/missing", "challenge/z/extra"} {
		if !strings.Contains(render(base, path), "Página no encontrada") {
			t.Fatal(path)
		}
	}
	testing.SkipHeights(1)
	if !strings.Contains(render(base, "challenge/z"), "Vencido") {
		t.Fatal("stale challenge view")
	}
}
