package idempotency

import (
	"strings"
	"testing"
)

func TestValidKey(t *testing.T) {
	for _, tc := range []struct {
		key   string
		valid bool
	}{
		{"a", true}, {strings.Repeat("~", 128), true}, {"", false},
		{strings.Repeat("a", 129), false}, {"a b", false}, {"a\n", false}, {"é", false},
	} {
		if got := ValidKey(tc.key); got != tc.valid {
			t.Errorf("ValidKey(%q) = %v", tc.key, got)
		}
	}
}

func TestFingerprint(t *testing.T) {
	first, err := Fingerprint([]byte(`{"b": [1, {"x":true}], "a": 12345678901234567890}`))
	if err != nil {
		t.Fatal(err)
	}
	second, err := Fingerprint([]byte(` { "a":12345678901234567890,"b":[1,{"x":true}]} `))
	if err != nil || first != second {
		t.Fatal("equivalent JSON must have equal fingerprints", err)
	}
	third, err := Fingerprint([]byte(`{"a":12345678901234567891,"b":[1,{"x":true}]}`))
	if err != nil || first == third {
		t.Fatal("different content must have different fingerprints", err)
	}
	for _, body := range []string{`null`, `[]`, `{ } { }`, `{"a":`} {
		if _, err := Fingerprint([]byte(body)); err == nil {
			t.Errorf("accepted invalid body %q", body)
		}
	}
}
