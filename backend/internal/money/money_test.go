package money

import (
	"encoding/json"
	"testing"
)

func TestParseAndFormat(t *testing.T) {
	valid := map[string]string{
		"0":                      "0.0000",
		"0.00":                   "0.0000",
		"-0.0000":                "0.0000",
		"1":                      "1.0000",
		"10.5":                   "10.5000",
		"0.3333":                 "0.3333",
		"-12.3456":               "-12.3456",
		"999999999999999.9999":   "999999999999999.9999",
		"-999999999999999.9999":  "-999999999999999.9999",
	}
	for input, want := range valid {
		got, err := Parse(input)
		if err != nil {
			t.Fatalf("Parse(%q) unexpected error: %v", input, err)
		}
		if got.String() != want {
			t.Errorf("Parse(%q).String() = %q, want %q", input, got.String(), want)
		}
	}

	invalid := []string{
		"", " ", " 1.00", "1.00 ", "+1.00", "01", "-01", ".5", "1.", "1.23456",
		"1e2", "1,50", "abc", "--1", "1.2.3", "1000000000000000",
	}
	for _, input := range invalid {
		if _, err := Parse(input); err == nil {
			t.Errorf("Parse(%q) succeeded, want error", input)
		}
	}

	if _, err := ParseNonNegative("-0.01"); err == nil {
		t.Error("ParseNonNegative accepted negative value")
	}
	if _, err := ParseNonNegative("-0"); err == nil {
		t.Error("ParseNonNegative accepted -0")
	}
	if _, err := ParsePositive("0"); err == nil {
		t.Error("ParsePositive accepted 0")
	}
	if _, err := ParsePositive("0.0000"); err == nil {
		t.Error("ParsePositive accepted 0.0000")
	}
	if m, err := ParsePositive("0.0001"); err != nil || m.String() != "0.0001" {
		t.Errorf("ParsePositive(0.0001) = %v, %v", m, err)
	}
}

func TestArithmeticAndHalfUpRounding(t *testing.T) {
	a, _ := Parse("0.3333")
	b, _ := Parse("0.0017")
	sum := a.Add(b)
	if sum.String() != "0.3350" {
		t.Fatalf("0.3333 + 0.0017 = %s, want 0.3350", sum)
	}
	// Half-away-from-zero (not banker's rounding): 0.3350 -> 0.34, 10.0050 -> 10.01.
	if got := sum.FormatCurrency("ARS"); got != "0.34" {
		t.Errorf("0.3350.FormatCurrency(ARS) = %q, want 0.34", got)
	}
	for _, tc := range []struct {
		in, currency, want string
	}{
		{"0.0049", "ARS", "0.00"},
		{"0.0050", "ARS", "0.01"},
		{"0.0250", "ARS", "0.03"},
		{"10.0050", "ARS", "10.01"},
		{"-0.0049", "ARS", "0.00"},
		{"-0.0050", "ARS", "-0.01"},
		{"-0.0250", "ARS", "-0.03"},
		{"10.5000", "CLP", "11"},
		{"10.4999", "CLP", "10"},
		{"1.2345", "KWD", "1.235"},
	} {
		m, err := Parse(tc.in)
		if err != nil {
			t.Fatalf("Parse(%q): %v", tc.in, err)
		}
		if got := m.FormatCurrency(tc.currency); got != tc.want {
			t.Errorf("FormatCurrency(%q, %s) = %q, want %q", tc.in, tc.currency, got, tc.want)
		}
		if got := m.RoundCurrency(tc.currency).FormatCurrency(tc.currency); got != tc.want {
			t.Errorf("RoundCurrency(%q, %s) = %q, want %q", tc.in, tc.currency, got, tc.want)
		}
	}
}

func TestMulDecimalMatchesPostgresRoundHalfUp(t *testing.T) {
	for _, tc := range []struct {
		unit, qty, want string
	}{
		{"0.3333", "3", "0.9999"},
		{"0.1", "3", "0.3000"},
		{"0.2", "0.5", "0.1000"},
		{"0.0001", "0.5", "0.0001"},
		{"0.0003", "0.5", "0.0002"},
		{"0.0001", "0.499999", "0.0000"},
		{"0.0001", "0.500000", "0.0001"},
		{"-0.0001", "0.5", "-0.0001"},
	} {
		u, err := Parse(tc.unit)
		if err != nil {
			t.Fatalf("Parse(%q): %v", tc.unit, err)
		}
		got, err := u.MulDecimal(tc.qty)
		if err != nil {
			t.Fatalf("MulDecimal(%q, %q): %v", tc.unit, tc.qty, err)
		}
		if got.String() != tc.want {
			t.Errorf("%s * %s = %s, want %s", tc.unit, tc.qty, got, tc.want)
		}
	}
	// Three units of 0.3333 stay exact at scale 4 (0.9999) and round to 1.00 when charged in ARS.
	price, _ := Parse("0.3333")
	line, _ := price.MulDecimal("3")
	if line.String() != "0.9999" || line.FormatCurrency("ARS") != "1.00" {
		t.Errorf("3 * 0.3333 = %s (ARS %s), want 0.9999 (ARS 1.00)", line, line.FormatCurrency("ARS"))
	}
}

func TestJSONRoundTripAsString(t *testing.T) {
	m, _ := Parse("123.4567")
	raw, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != `"123.4567"` {
		t.Fatalf("MarshalJSON = %s, want %q", raw, `"123.4567"`)
	}
	var decoded Money
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatal(err)
	}
	if !decoded.Equal(m) {
		t.Errorf("decoded %s != %s", decoded, m)
	}
	if err := json.Unmarshal([]byte(`123.45`), &decoded); err == nil {
		t.Error("UnmarshalJSON accepted raw JSON number, want string only")
	}
}
