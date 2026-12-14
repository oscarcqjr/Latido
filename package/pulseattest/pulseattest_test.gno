package pulseattest

import (
	"crypto/ed25519"
	"encoding/hex"
	"strings"
	"testing"
)

func mustDecode(t *testing.T, h string) []byte {
	t.Helper()
	b, err := hex.DecodeString(h)
	if err != nil {
		t.Fatal("bad hex in test data: " + h)
	}
	return b
}

// --- Message: specification checks that do not depend on the vector --------

func TestMessageFieldOrderAndSeparators(t *testing.T) {
	// Seven distinct sentinels make any reordering visible.
	got := Message("chain", "realm", "challenge", "user", "hash", 6, 7)
	want := "latido:v1|chain|realm|challenge|user|hash|6|7"
	if got != want {
		t.Fatal("got " + got + ", want " + want)
	}
}

func TestMessageIntegerRendering(t *testing.T) {
	cases := []struct {
		score   int
		expires int64
		suffix  string
	}{
		{70, 1, "|70|1"},
		{85, 1797148800, "|85|1797148800"},
		{100, 9223372036854775807, "|100|9223372036854775807"}, // int64 max
		{0, 0, "|0|0"},
	}
	for _, c := range cases {
		got := Message("c", "r", "i", "u", "h", c.score, c.expires)
		if !strings.HasSuffix(got, c.suffix) {
			t.Error("message " + got + " does not end with " + c.suffix)
		}
	}
}

// Message documents (and tests) that it does NOT validate: a separator in a
// field yields a message with the wrong number of fields. Validation is the
// caller's job; such a message can never verify.
func TestMessagePerformsNoValidation(t *testing.T) {
	got := Message("c", "r", "a|b", "u", "h", 85, 1)
	if n := len(strings.Split(got, "|")); n != 9 {
		t.Fatal("expected 9 fields when a field contains the separator, got a different count")
	}
}

// --- Message against the frozen Block 1 vector -------------------------------

func TestMessageMatchesVector(t *testing.T) {
	if len(vectorPositives) < 3 {
		t.Fatal("vector not loaded")
	}
	for _, c := range vectorPositives {
		got := Message(c.chainID, c.realmPath, c.challengeID, c.user, c.sessionHash, c.score, c.expires)
		if got != c.message {
			t.Error(c.name + ": got " + got + ", want " + c.message)
		}
	}
}

// --- Verify -----------------------------------------------------------------

func TestVerifyAcceptsVector(t *testing.T) {
	pub := mustDecode(t, vectorPublicKeyHex)
	for _, c := range vectorPositives {
		if !Verify(pub, c.message, c.signatureHex) {
			t.Error(c.name + ": valid signature rejected")
		}
		// End to end: rebuild the message from the fields, then verify.
		rebuilt := Message(c.chainID, c.realmPath, c.challengeID, c.user, c.sessionHash, c.score, c.expires)
		if !Verify(pub, rebuilt, c.signatureHex) {
			t.Error(c.name + ": signature does not verify over the rebuilt message")
		}
	}
}

func TestVerifyRejectsMessageMutations(t *testing.T) {
	if len(vectorMutations) < 20 {
		t.Fatal("mutations not loaded")
	}
	pub := mustDecode(t, vectorPublicKeyHex)
	original := vectorPositives[0].message
	for _, c := range vectorMutations {
		if c.message == original {
			t.Fatal(c.name + ": mutation equals the original message")
		}
		if Verify(pub, c.message, vectorMutationSignatureHex) {
			t.Error(c.name + ": mutated message must not verify")
		}
	}
}

func TestVerifyRejectsSingleFieldChanges(t *testing.T) {
	pub := mustDecode(t, vectorPublicKeyHex)
	c := vectorPositives[0]
	variants := map[string]string{
		"chainID":     Message("gnoland-1", c.realmPath, c.challengeID, c.user, c.sessionHash, c.score, c.expires),
		"realmPath":   Message(c.chainID, "gno.land/r/other/latido", c.challengeID, c.user, c.sessionHash, c.score, c.expires),
		"challengeID": Message(c.chainID, c.realmPath, "cardio-31", c.user, c.sessionHash, c.score, c.expires),
		"user":        Message(c.chainID, c.realmPath, c.challengeID, "g1"+strings.Repeat("q", 38), c.sessionHash, c.score, c.expires),
		"sessionHash": Message(c.chainID, c.realmPath, c.challengeID, c.user, strings.Repeat("0", 64), c.score, c.expires),
		"score":       Message(c.chainID, c.realmPath, c.challengeID, c.user, c.sessionHash, c.score+1, c.expires),
		"expires":     Message(c.chainID, c.realmPath, c.challengeID, c.user, c.sessionHash, c.score, c.expires+1),
	}
	for field, msg := range variants {
		if msg == c.message {
			t.Fatal(field + ": variant equals the original")
		}
		if Verify(pub, msg, c.signatureHex) {
			t.Error("changing " + field + " must break verification")
		}
	}
}

func TestVerifyRejectsMalformedKeysAndSignatures(t *testing.T) {
	if len(vectorRejects) < 11 {
		t.Fatal("reject cases not loaded")
	}
	for _, c := range vectorRejects {
		pub := mustDecode(t, c.publicKeyHex)
		if Verify(pub, c.message, c.signatureHex) {
			t.Error(c.name + ": must not verify")
		}
	}
}

// PA-02: Node crypto.sign(null, ...) with one ephemeral Ed25519 key
// over zero bytes and the UTF-8 bytes of "latido", respectively.
func TestVerifyRejectsAuthenticEmptyMessage(t *testing.T) {
	pub := mustDecode(t, "62928104a626388bf4f4a1d42c020667b3ccfadbde636e787fa017aad593e9b4")
	const emptySig = "e0d2c442b554ca8d804d5ef6925843580804db8fb61a4292b915e9ab994a4628edcace0a8ab7aed70f47bbad1738994ac06b1466e9e9837f33d9fdc7504d0f0f"
	const otherSig = "9bc363b615e9802ac2328c17c3adecbbd07da0e337ad23255aa3af86d1b78393a931586341068993b72bc2761bbc31272b8d53f0a4cd69e8618baa380adea503"
	if !ed25519.Verify(pub, []byte(""), mustDecode(t, emptySig)) {
		t.Fatal("invalid Ed25519 fixture for zero bytes")
	}
	if !Verify(pub, "latido", otherSig) || Verify(pub, "", otherSig) {
		t.Fatal("invalid control for a different message")
	}
	if Verify(pub, "", emptySig) {
		t.Error("PA-02: Verify accepted a valid Ed25519 signature over an empty message")
	}
}

func TestVerifyHandlesNilAndEmptyInputs(t *testing.T) {
	pub := mustDecode(t, vectorPublicKeyHex)
	c := vectorPositives[0]
	if Verify(nil, c.message, c.signatureHex) {
		t.Error("nil public key must not verify")
	}
	if Verify([]byte{}, c.message, c.signatureHex) {
		t.Error("empty public key must not verify")
	}
	if Verify(pub, c.message, "") {
		t.Error("empty signature must not verify")
	}
	if Verify(pub, "", c.signatureHex) {
		t.Error("empty message must not verify with a signature for another message")
	}
	if Verify(nil, "", "") {
		t.Error("all-empty inputs must not verify")
	}
}

// Realms authenticate with a key they may receive from outside. Gno's native
// verifier rejects small-order keys; this test pins that behaviour because
// Verify's security relies on it. Encodings are from libsodium's list, also
// used in Gno's own ed25519 tests.
func TestVerifyRejectsSmallOrderKeys(t *testing.T) {
	sig := "01" + strings.Repeat("00", 63) // R = identity, S = 0
	keys := []string{
		strings.Repeat("00", 32),
		"01" + strings.Repeat("00", 31),
		"ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
	}
	for _, k := range keys {
		if Verify(mustDecode(t, k), "hello", sig) {
			t.Error("small-order key verified a forged signature: " + k)
		}
	}
}

// --- decodeSignature --------------------------------------------------------

func TestDecodeSignature(t *testing.T) {
	good := vectorPositives[0].signatureHex
	sig, err := decodeSignature(good)
	if err != nil || len(sig) != 64 {
		t.Fatal("valid 128-char signature must decode to 64 bytes")
	}
	if hex.EncodeToString(sig) != good {
		t.Error("decoded bytes do not round-trip")
	}

	bad := map[string]string{
		"empty":             "",
		"127 chars":         good[:127],
		"129 chars":         good + "0",
		"non-hex last":      good[:127] + "g",
		"non-hex first":     "z" + good[1:],
		"whitespace":        " " + good[1:],
		"0x prefix":         "0x" + good[2:],
		"256 chars":         good + good,
		"64 chars (key)":    vectorPublicKeyHex,
		"unicode lookalike": "\u0430" + good[1:], // Cyrillic 'a' replaces the first char
	}
	for name, s := range bad {
		if _, err := decodeSignature(s); err == nil {
			t.Error(name + ": must be rejected")
		}
	}
}
