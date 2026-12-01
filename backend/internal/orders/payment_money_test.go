package orders

import (
	"context"
	"encoding/json"
	"testing"
)

func TestProcessPaymentsCashValidationWithFourDecimalsAndTip(t *testing.T) {
	const customCashMedium = "00000000-0000-4000-8000-000000000006"

	cases := []struct {
		name     string
		medium   string
		mediumID string
		amount   string
		tip      string
		cash     string
		wantOK   bool
	}{
		// Exact sum 0.3333 + 0.1667 = 0.5000
		{name: "four-decimal plus tip exact", medium: "efectivo", amount: "0.3333", tip: "0.1667", cash: "0.50", wantOK: true},
		{name: "four-decimal plus tip one cent short", medium: "efectivo", amount: "0.3333", tip: "0.1667", cash: "0.49", wantOK: false},
		// Exact sum 0.3333 + 0.0011 = 0.3344 (previously FloatString(2) rounded down to 0.33 and wrongly accepted 0.33)
		{name: "four-decimal sum below half cent rejects truncated cash", medium: "efectivo", amount: "0.3333", tip: "0.0011", cash: "0.33", wantOK: false},
		{name: "four-decimal sum below half cent accepts exact", medium: "efectivo", amount: "0.3333", tip: "0.0011", cash: "0.3344", wantOK: true},
		{name: "four-decimal sum below half cent accepts next cent", medium: "efectivo", amount: "0.3333", tip: "0.0011", cash: "0.34", wantOK: true},
		// Exact sum 0.3333 + 0.0050 = 0.3383
		{name: "four-decimal plus half-cent tip exact", medium: "efectivo", amount: "0.3333", tip: "0.0050", cash: "0.3383", wantOK: true},
		{name: "four-decimal plus half-cent tip one cent short", medium: "efectivo", amount: "0.3333", tip: "0.0050", cash: "0.3283", wantOK: false},
		{name: "four-decimal plus half-cent tip rounded down cent short", medium: "efectivo", amount: "0.3333", tip: "0.0050", cash: "0.33", wantOK: false},
		// Banker's rounding trap: 10.0050 (FloatString(2) turned 10.005 into 10.00)
		{name: "half-cent tie rejects lower cent", medium: "efectivo", amount: "10.0050", cash: "10.00", wantOK: false},
		{name: "half-cent tie accepts exact", medium: "efectivo", amount: "10.0050", cash: "10.0050", wantOK: true},
		{name: "half-cent tie accepts upper cent", medium: "efectivo", amount: "10.0050", cash: "10.01", wantOK: true},
		// Custom cash medium by ID
		{name: "custom cash medium exact four-decimal plus tip", mediumID: customCashMedium, amount: "0.3333", tip: "0.1667", cash: "0.50", wantOK: true},
		{name: "custom cash medium one cent short", mediumID: customCashMedium, amount: "0.3333", tip: "0.1667", cash: "0.49", wantOK: false},
		{name: "custom cash medium rejects truncated cash", mediumID: customCashMedium, amount: "0.3333", tip: "0.0011", cash: "0.33", wantOK: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cash := tc.cash
			repo := &auditRepo{classes: map[string]string{"efectivo": "efectivo", customCashMedium: "efectivo"}, payments: json.RawMessage(`{"pagos":[{"id":"` + testPayment + `","importe":"` + tc.amount + `"}]}`)}
			in := []PaymentInput{{
				ID:           testPayment,
				Medium:       tc.medium,
				MediumID:     tc.mediumID,
				Amount:       tc.amount,
				Tip:          tc.tip,
				CashReceived: &cash,
			}}
			_, err := operation(repo, "cajero").ProcessPayments(context.Background(), testOrder, "", 1, in, false)
			if (err == nil) != tc.wantOK {
				t.Fatalf("amount=%s tip=%s cash=%s: err=%v, wantOK=%v", tc.amount, tc.tip, tc.cash, err, tc.wantOK)
			}
		})
	}
}
