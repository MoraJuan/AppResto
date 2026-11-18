package inventory

import "testing"

func TestAmountValidation(t *testing.T) {
	for _, value := range []string{"1", "0.000001", "12345678901234.123456"} {
		if !amount(value) {
			t.Fatalf("amount(%q) rejected", value)
		}
	}
	for _, value := range []string{"0", "0.000000", "-1", "+1", "01", "1.1234567", ""} {
		if amount(value) {
			t.Fatalf("amount(%q) accepted", value)
		}
	}
}
