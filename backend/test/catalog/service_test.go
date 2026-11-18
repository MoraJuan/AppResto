package catalog_test

import . "app-resto/backend/internal/catalog"

import "testing"

func TestPriceBoundary(t *testing.T) {
	for _, s := range []string{"0.0001", "1", "1234.5678", "999999999999999.9999"} {
		if !ValidPrice(s) {
			t.Errorf("valid price rejected: %s", s)
		}
	}
	for _, s := range []string{"", "0", "0.0000", "-1", "01", "1.12345", "1000000000000000", "1e3", "NaN", "1,50", " 1", ".5", "1."} {
		if ValidPrice(s) {
			t.Errorf("invalid price accepted: %s", s)
		}
	}
}
