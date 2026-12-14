package latido

import (
	"encoding/hex"
	"strings"
	"testing"
)

// Recover in the same VM. These assertions check validation before writes,
// not the rollback of a failed transaction (see tests/integration.py).
func rejected(t *testing.T, expected string, fn func()) {
	defer func() {
		if recover() != expected {
			t.Fatal("expected panic: " + expected)
		}
	}()
	fn()
}

func TestKeyConfiguration(t *testing.T) {
	previous := oracleKey
	defer func() { oracleKey = previous }()
	const key = "62928104a626388bf4f4a1d42c020667b3ccfadbde636e787fa017aad593e9b4"
	setOracleKey(key)
	for _, bad := range []string{"", key[:63], key + "a", strings.Repeat("z", 64)} {
		err := "latido: expected 64 hex characters"
		if len(bad) == 64 {
			err = "latido: invalid public key hex"
		}
		rejected(t, err, func() { setOracleKey(bad) })
		if hex.EncodeToString(oracleKey) != key {
			t.Fatal("key changed after rejection")
		}
	}
	const replacement = "ccb5ddc4ea501db6d1364172dfe5c456156b51ad56277d3d599737710c77064e"
	setOracleKey(replacement)
	if hex.EncodeToString(oracleKey) != replacement {
		t.Fatal("key replacement failed")
	}
}
