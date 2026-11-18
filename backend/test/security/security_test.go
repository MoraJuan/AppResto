package security_test

import . "app-resto/backend/internal/security"

import (
	"encoding/binary"
	"testing"
	"time"
)

func TestPassword(t *testing.T) {
	a, err := HashPassword("correct-password-123")
	if err != nil {
		t.Fatal(err)
	}
	b, err := HashPassword("correct-password-123")
	if err != nil {
		t.Fatal(err)
	}
	if a == b || !VerifyPassword(a, "correct-password-123") || VerifyPassword(a, "wrong") || VerifyPassword("broken", "correct-password-123") {
		t.Fatal("password verification or salt failed")
	}
	if _, err := HashPassword("short"); err == nil {
		t.Fatal("short password accepted")
	}
}
func TestUUIDAndTokens(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 1000; i++ {
		id, err := UUID()
		if err != nil {
			t.Fatal(err)
		}
		s := String(id)
		if seen[s] {
			t.Fatal("duplicate UUID")
		}
		seen[s] = true
		if id.Bytes[6]>>4 != 7 || id.Bytes[8]>>6 != 2 {
			t.Fatal("not UUIDv7")
		}
		var padded [8]byte
		copy(padded[2:], id.Bytes[:6])
		stamp := int64(binary.BigEndian.Uint64(padded[:]))
		if delta := time.Now().UnixMilli() - stamp; delta < 0 || delta > 1000 {
			t.Fatal("wrong UUID timestamp")
		}
		parsed, err := ID(s)
		if err != nil || parsed != id {
			t.Fatal("UUID round trip failed")
		}
	}
	token, hash, err := Token()
	if err != nil {
		t.Fatal(err)
	}
	other, _, _ := Token()
	if len(hash) != 32 || !CSRFValid(token, CSRF(token)) || CSRFValid(other, CSRF(token)) || CSRFValid(token, token) {
		t.Fatal("invalid session/CSRF behavior")
	}
	if _, err := TokenHash("broken"); err == nil {
		t.Fatal("malformed token accepted")
	}
}
func TestInputs(t *testing.T) {
	if email, err := Email(" OWNER@EXAMPLE.COM "); err != nil || email != "owner@example.com" {
		t.Fatal("email normalization failed")
	}
	if _, err := Email("Name <owner@example.com>"); err == nil {
		t.Fatal("display email accepted")
	}
	if _, err := Clock("24:00"); err == nil {
		t.Fatal("bad time accepted")
	}
	if _, err := Clock("04:30"); err != nil {
		t.Fatal(err)
	}
	if !Zone("America/Argentina/Buenos_Aires") || Zone("invalid/zone") || Zone("Local") {
		t.Fatal("zone validation failed")
	}
}
