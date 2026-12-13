// Independent check of the frozen LATIDO v1 vector using only Go's standard
// library. Run: go test ./...   (from docs/protocol/check/go)
//
// This is NOT Gno: it proves the vector is consistent with Go's
// crypto/ed25519. Compatibility with Gno's own crypto/ed25519 is verified
// in the pulseattest block.
package protocolcheck

import (
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"
)

type fields struct {
	ChainID     string `json:"chainId"`
	RealmPath   string `json:"realmPath"`
	ChallengeID string `json:"challengeId"`
	User        string `json:"user"`
	SessionHash string `json:"sessionHash"`
	Score       int    `json:"score"`
	Expires     int64  `json:"expires"`
}

type vectorFile struct {
	OraclePublicKeyHex string            `json:"oraclePublicKeyHex"`
	FieldPatterns      map[string]string `json:"fieldPatterns"`
	ShouldVerify       []struct {
		Name         string `json:"name"`
		Fields       fields `json:"fields"`
		Message      string `json:"message"`
		MessageHex   string `json:"messageHex"`
		SignatureHex string `json:"signatureHex"`
	} `json:"shouldVerify"`
	Mutations struct {
		SignatureHex string `json:"signatureHex"`
		PublicKeyHex string `json:"publicKeyHex"`
		Cases        []struct{ Name, Message string } `json:"cases"`
	} `json:"messageMutationsShouldNotVerify"`
	ShouldNotVerify []struct {
		Name         string `json:"name"`
		PublicKeyHex string `json:"publicKeyHex"`
		Message      string `json:"message"`
		SignatureHex string `json:"signatureHex"`
	} `json:"shouldNotVerify"`
}

// buildMessage is the reference layout for PA-01.
func buildMessage(f fields) string {
	return fmt.Sprintf("latido:v1|%s|%s|%s|%s|%s|%d|%d",
		f.ChainID, f.RealmPath, f.ChallengeID, f.User, f.SessionHash, f.Score, f.Expires)
}

// verify mirrors the contract of PA-02: malformed input returns false.
// NOTE: Go's ed25519.Verify PANICS if the public key is not 32 bytes, so the
// length guard below is mandatory, not cosmetic.
func verify(pubHex, msg, sigHex string) bool {
	pub, err := hex.DecodeString(pubHex)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return false
	}
	sig, err := hex.DecodeString(sigHex)
	if err != nil || len(sig) != ed25519.SignatureSize {
		return false
	}
	return ed25519.Verify(pub, []byte(msg), sig)
}

func load(t *testing.T) vectorFile {
	t.Helper()
	raw, err := os.ReadFile("../../attestation-v1.vector.json")
	if err != nil {
		t.Fatal(err)
	}
	var v vectorFile
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestPositiveVectors(t *testing.T) {
	v := load(t)
	if len(v.ShouldVerify) == 0 {
		t.Fatal("no positive vectors loaded")
	}
	for _, c := range v.ShouldVerify {
		t.Run(c.Name, func(t *testing.T) {
			if got := buildMessage(c.Fields); got != c.Message {
				t.Fatalf("rebuilt message differs:\n got %q\nwant %q", got, c.Message)
			}
			if hex.EncodeToString([]byte(c.Message)) != c.MessageHex {
				t.Fatal("messageHex does not match the UTF-8 bytes of message")
			}
			if len(strings.Split(c.Message, "|")) != 8 {
				t.Fatal("message must have exactly 8 fields")
			}
			for name, val := range map[string]string{
				"chainId": c.Fields.ChainID, "realmPath": c.Fields.RealmPath,
				"challengeId": c.Fields.ChallengeID, "user": c.Fields.User,
				"sessionHash": c.Fields.SessionHash,
				"score":       fmt.Sprint(c.Fields.Score), "expires": fmt.Sprint(c.Fields.Expires),
			} {
				if !regexp.MustCompile(v.FieldPatterns[name]).MatchString(val) {
					t.Errorf("field %s=%q violates its pattern", name, val)
				}
			}
			if !verify(v.OraclePublicKeyHex, c.Message, c.SignatureHex) {
				t.Fatal("signature does not verify with Go crypto/ed25519")
			}
		})
	}
}

func TestMessageMutationsDoNotVerify(t *testing.T) {
	v := load(t)
	if len(v.Mutations.Cases) == 0 {
		t.Fatal("no mutations loaded")
	}
	original := v.ShouldVerify[0].Message
	for _, c := range v.Mutations.Cases {
		t.Run(c.Name, func(t *testing.T) {
			if c.Message == original {
				t.Fatal("mutation equals the original message")
			}
			if verify(v.Mutations.PublicKeyHex, c.Message, v.Mutations.SignatureHex) {
				t.Fatal("mutated message must not verify")
			}
		})
	}
}

func TestSignatureAndKeyCasesDoNotVerifyOrPanic(t *testing.T) {
	v := load(t)
	if len(v.ShouldNotVerify) == 0 {
		t.Fatal("no cases loaded")
	}
	for _, c := range v.ShouldNotVerify {
		t.Run(c.Name, func(t *testing.T) {
			if verify(c.PublicKeyHex, c.Message, c.SignatureHex) {
				t.Fatal("must not verify")
			}
		})
	}
}

func TestSingleFieldChangesBreakVerification(t *testing.T) {
	v := load(t)
	base := v.ShouldVerify[0]
	changes := map[string]func(f *fields){
		"chainId":     func(f *fields) { f.ChainID = "gnoland-1" },
		"realmPath":   func(f *fields) { f.RealmPath = "gno.land/r/other/latido" },
		"challengeId": func(f *fields) { f.ChallengeID = "cardio-31" },
		"user":        func(f *fields) { f.User = strings.Replace(f.User, "g1", "g1q", 1)[:40] },
		"sessionHash": func(f *fields) { f.SessionHash = strings.Repeat("0", 64) },
		"score":       func(f *fields) { f.Score++ },
		"expires":     func(f *fields) { f.Expires++ },
	}
	for name, mutate := range changes {
		f := base.Fields
		mutate(&f)
		msg := buildMessage(f)
		if msg == base.Message {
			t.Fatalf("%s: change was a no-op", name)
		}
		if verify(v.OraclePublicKeyHex, msg, base.SignatureHex) {
			t.Errorf("%s: verification should fail after changing the field", name)
		}
	}
}
