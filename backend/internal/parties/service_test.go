package parties

import "testing"

func TestPurchaseMoneyUsesExactDecimalArithmetic(t *testing.T) {
	got, err := MoneyTotal([]PurchaseLine{{Quantity: "3", UnitCost: "0.1"}, {Quantity: "0.5", UnitCost: "0.2"}})
	if err != nil {
		t.Fatal(err)
	}
	if got != "0.4000" {
		t.Fatalf("MoneyTotal()=%s", got)
	}
}

func TestPurchaseDecimalValidation(t *testing.T) {
	for _, value := range []string{"0.000001", "12.5"} {
		if !positiveDecimal(value) {
			t.Fatalf("quantity %q rejected", value)
		}
	}
	for _, value := range []string{"0", "-1", "1.0000001", "abc"} {
		if positiveDecimal(value) {
			t.Fatalf("quantity %q accepted", value)
		}
	}
	for _, value := range []string{"0", "1.2500"} {
		if !nonnegativeDecimal(value) {
			t.Fatalf("cost %q rejected", value)
		}
	}
}
