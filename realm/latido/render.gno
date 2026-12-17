package latido

import (
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Encode punctuation as character references before Markdown parsing.
// Keep arbitrary names out of links and bound display work only.
func displayName(name string) string {
	var out strings.Builder
	for i, r := range name {
		if i >= 160 {
			out.WriteString("…")
			break
		}
		if !unicode.IsPrint(r) {
			out.WriteString(" ")
		} else if r == ' ' || unicode.IsLetter(r) || unicode.IsDigit(r) {
			out.WriteString(string(r))
		} else {
			out.WriteString("&#" + strconv.Itoa(int(r)) + ";")
		}
	}
	return out.String()
}

func status(c Challenge) string {
	if c.Expires <= blockTime() {
		return "Expired"
	}
	if !c.Active {
		return "Inactive"
	}
	return "Active"
}

func Render(cur realm, path string) string {
	return render("/"+strings.SplitN(cur.PkgPath(), "/", 2)[1]+":", path)
}

func render(base, path string) string {
	const missing = "# LATIDO\n\nPage not found."
	if path == "" {
		var out strings.Builder
		out.WriteString("# LATIDO\n\nAccepted proofs: " + strconv.Itoa(ProofCount()) + " · Challenges: " + strconv.Itoa(ChallengeCount()) + "\n\n## Challenges\n\n")
		for _, c := range Challenges(0, 10) {
			out.WriteString("- [" + c.ID + "](" + base + "challenge/" + c.ID + ") · " + displayName(c.Name) + " · " + status(c) + "\n")
		}
		offset := ProofCount() - 10
		if offset < 0 {
			offset = 0
		}
		out.WriteString("\n## Recent proofs\n\n" + proofLinks(base, History(offset, 10)))
		return out.String()
	}
	parts := strings.SplitN(path, "/", 2)
	if len(parts) != 2 {
		return missing
	}
	id := parts[1]
	switch parts[0] {
	case "challenge":
		if validID(id) {
			if c, ok := ChallengeByID(id); ok {
				return "# Challenge " + id + "\n\n" + displayName(c.Name) + "\n\n" + status(c) + " · Expires at " + strconv.FormatInt(c.Expires, 10) + " (Unix UTC)"
			}
		}
	case "user":
		if validUser(id) {
			offset := ProofCountOf(id) - 10
			if offset < 0 {
				offset = 0
			}
			return "# Account " + id + "\n\n" + strconv.FormatInt(PointsOf(id), 10) + " points · " + strconv.Itoa(StreakOf(id)) + "-day streak · Proofs: " + strconv.Itoa(ProofCountOf(id)) + "\n\n" + proofLinks(base, HistoryOf(id, offset, 10))
		}
	case "proof":
		if validHash(id) {
			if p, ok := ProofByHash(id); ok {
				return "# Proof " + strconv.Itoa(p.Number) + "\n\n" + p.SessionHash + "\n\n[" + p.User + "](" + base + "user/" + p.User + ") · [" + p.ChallengeID + "](" + base + "challenge/" + p.ChallengeID + ")\n\n" + strconv.Itoa(p.Score) + " points · " + time.Unix(p.Day*86400, 0).UTC().Format("2006-01-02") + " UTC"
			}
		}
	}
	return missing
}

func proofLinks(base string, page []Proof) string {
	var out strings.Builder
	for _, p := range page {
		out.WriteString("- [Proof " + strconv.Itoa(p.Number) + "](" + base + "proof/" + p.SessionHash + ") · " + p.ChallengeID + " · " + strconv.Itoa(p.Score) + " points\n")
	}
	return out.String()
}
