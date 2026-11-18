package orders

import (
	"context"
	"encoding/json"
	"testing"
)

const testMedium = "00000000-0000-4000-8000-000000000006"

// Payment media come from medio_pago: an owner-created code or id is valid and
// its class, not a fixed list, decides whether cash received is required.
func TestProcessPaymentsUsesMediumClass(t *testing.T) {
	classes := map[string]string{
		"custom:qr": "otro",
		testMedium:  "efectivo",
		"efectivo":  "efectivo",
		"debito":    "otro",
	}
	cash := "20.00"
	for _, c := range []struct {
		name string
		in   PaymentInput
		ok   bool
	}{
		{"custom code", PaymentInput{Medium: "custom:qr", Amount: "10.00"}, true},
		{"custom cash by id", PaymentInput{MediumID: testMedium, Amount: "10.00", CashReceived: &cash}, true},
		{"custom cash without cash received", PaymentInput{MediumID: testMedium, Amount: "10.00"}, false},
		{"other class with cash received", PaymentInput{Medium: "custom:qr", Amount: "10.00", CashReceived: &cash}, false},
		{"unknown or inactive", PaymentInput{Medium: "cheque", Amount: "10.00"}, false},
		{"no medium", PaymentInput{Amount: "10.00"}, false},
	} {
		c.in.ID = testPayment
		repo := &auditRepo{classes: classes, payments: json.RawMessage(`{"pagos":[{"id":"` + testPayment + `","importe":"10.00"}]}`)}
		_, e := operation(repo, "cajero").ProcessPayments(context.Background(), testOrder, "", 1, []PaymentInput{c.in}, false)
		if (e == nil) != c.ok {
			t.Errorf("%s: err=%v, want ok=%v", c.name, e, c.ok)
		}
	}
}
