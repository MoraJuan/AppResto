package orders

import "testing"

func TestValidQty(t *testing.T) {
	for _, value := range []string{"1", "0.000001", "99999999999999.999999", "10.5"} {
		if !validQty(value) {
			t.Errorf("valid quantity rejected: %s", value)
		}
	}
	for _, value := range []string{"0", "0.000000", "-1", "1.0000001", "01", "1e2", "", ".5"} {
		if validQty(value) {
			t.Errorf("invalid quantity accepted: %s", value)
		}
	}
}
