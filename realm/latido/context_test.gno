package latido

import (
	"encoding/hex"
	"testing"

	"gno.land/p/example/pulseattest"
)

func TestLocalImport(t *testing.T) {
	msg := pulseattest.Message("dev", "gno.land/r/dev/latido", "a", "user", "hash", 70, 1)
	if msg != "latido:v1|dev|gno.land/r/dev/latido|a|user|hash|70|1" || pulseattest.Verify(nil, msg, "") {
		t.Fatal("unexpected local pulseattest behavior")
	}
}

// The integration runner supplies the frozen JSON cases in a temporary
// _test.gno file. No signing data is maintained here.
func checkImportedVector(t *testing.T, key, chain, path, id, user, hash string, score int, expires int64, message, signature string) {
	pub, err := hex.DecodeString(key)
	msg := pulseattest.Message(chain, path, id, user, hash, score, expires)
	if err != nil || msg != message || !pulseattest.Verify(pub, msg, signature) {
		t.Fatal("imported pulseattest rejected frozen vector")
	}

	// Use a synthetic block just before expiration, independent of the
	// wall clock and the provisional local namespace.
	old, oldKey := challenges, oracleKey
	defer func() { challenges, oracleKey = old, oldKey }()
	challenges = make(map[string]Challenge)
	challenges[id] = Challenge{id, "Vector", true, expires + 100, expires - 1000}
	oracleKey = pub
	p := Proof{User: user, ChallengeID: id, SessionHash: hash, Score: score}
	verifyProof(p, chain, path, expires-1, expires, signature)
	rejected(t, "latido: attestation expired", func() {
		verifyProof(p, chain, path, expires, expires, signature)
	})
}
