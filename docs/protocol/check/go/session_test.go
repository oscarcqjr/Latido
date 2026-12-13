package protocolcheck

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

type session struct {
	Start   string `json:"start"`
	End     string `json:"end"`
	Samples []struct {
		T   string `json:"t"`
		Bpm int    `json:"bpm"`
	} `json:"samples"`
}

// unixStrict parses ONLY YYYY-MM-DDTHH:MM:SSZ (no offsets, no fractions).
func unixStrict(s string) (int64, error) {
	t, err := time.Parse("2006-01-02T15:04:05Z", s)
	if err != nil || t.UTC().Format("2006-01-02T15:04:05Z") != s {
		return 0, fmt.Errorf("invalid timestamp %q", s)
	}
	return t.Unix(), nil
}

// sessionHash is an independent Go implementation of option C1.
func sessionHash(s session) (preimage, hash string, err error) {
	var b strings.Builder
	b.WriteString("latido:session:v1\n")
	for _, ts := range []string{s.Start, s.End} {
		u, err := unixStrict(ts)
		if err != nil {
			return "", "", err
		}
		fmt.Fprintf(&b, "%d\n", u)
	}
	for _, sm := range s.Samples {
		u, err := unixStrict(sm.T)
		if err != nil {
			return "", "", err
		}
		fmt.Fprintf(&b, "%d,%d\n", u, sm.Bpm)
	}
	sum := sha256.Sum256([]byte(b.String()))
	return b.String(), hex.EncodeToString(sum[:]), nil
}

func TestSessionHashVectors(t *testing.T) {
	raw, err := os.ReadFile("../../session-v1.vector.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		SessionHash []struct {
			Name        string  `json:"name"`
			Session     session `json:"session"`
			Preimage    string  `json:"preimage"`
			SessionHash string  `json:"sessionHash"`
		} `json:"sessionHash"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	if len(v.SessionHash) == 0 {
		t.Fatal("no session hash vectors loaded")
	}
	for _, c := range v.SessionHash {
		t.Run(c.Name, func(t *testing.T) {
			pre, h, err := sessionHash(c.Session)
			if err != nil {
				t.Fatal(err)
			}
			if pre != c.Preimage {
				t.Fatalf("preimage differs:\n got %q\nwant %q", pre, c.Preimage)
			}
			if h != c.SessionHash {
				t.Fatalf("hash differs: got %s want %s", h, c.SessionHash)
			}
		})
	}
}

func TestSessionHashRejectsInvalidTimestamps(t *testing.T) {
	for _, bad := range []string{"2026-02-30T07:02:10Z", "2026-12-13T07:02:10.000Z", "2026-12-13T07:02:10+00:00", ""} {
		if _, _, err := sessionHash(session{Start: bad, End: "2026-12-13T07:02:10Z"}); err == nil {
			t.Errorf("start %q should be rejected", bad)
		}
	}
}
