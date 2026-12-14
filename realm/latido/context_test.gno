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
}
