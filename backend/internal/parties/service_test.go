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
	// Half-up rounding at scale 4 matches PostgreSQL round(cantidad*costo_unitario, 4).
	halfUp, err := MoneyTotal([]PurchaseLine{{Quantity: "0.5", UnitCost: "0.0001"}})
	if err != nil {
		t.Fatal(err)
	}
	if halfUp != "0.0001" {
		t.Fatalf("MoneyTotal(half-up)=%s, want 0.0001", halfUp)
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
