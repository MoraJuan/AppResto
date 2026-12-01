package orders

import (
	"context"
	"encoding/json"
	"testing"

	"app-resto/backend/internal/organization"
)

const (
	testCommerce = "00000000-0000-4000-8000-000000000001"
	testBranch   = "00000000-0000-4000-8000-000000000002"
	testActor    = "00000000-0000-4000-8000-000000000003"
	testOrder    = "00000000-0000-4000-8000-000000000004"
	testPayment  = "00000000-0000-4000-8000-000000000005"
)

// auditRepo serves the calls ConfirmRound and ProcessPayments make and records
// every audit entry. Any other Repository method panics through the nil embed.
type auditRepo struct {
	Repository
	command  json.RawMessage
	payments json.RawMessage
	classes  map[string]string
	audits   []string
}

func (r *auditRepo) Order(context.Context, string, string, string) (json.RawMessage, error) {
	return json.RawMessage(`{"id":"` + testOrder + `"}`), nil
}
func (r *auditRepo) ValidateDraftPrices(context.Context, string, string, string) (bool, error) {
	return false, nil
}
func (r *auditRepo) ConfirmRound(context.Context, string, string, string, string, int64) (json.RawMessage, error) {
	return r.command, nil
}
func (r *auditRepo) ProcessPayments(context.Context, string, string, string, string, string, int64, []byte, bool) (json.RawMessage, error) {
	return r.payments, nil
}
func (r *auditRepo) PaymentMediumClass(_ context.Context, _, id, code string) (string, error) {
	return r.classes[id+code], nil
}
func (r *auditRepo) AccountSummary(context.Context, string, string, string, string) (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}
func (r *auditRepo) AuditOrder(_ context.Context, p organization.AuditParams, _ string) error {
	r.audits = append(r.audits, p.Accion)
	return nil
}

func operation(repo *auditRepo, role string) *Operation {
	return &Operation{repo, organization.Actor{ID: testActor, Rol: role}, testCommerce, testBranch}
}

func TestConfirmRoundFailsOnMalformedCommand(t *testing.T) {
	for _, cmd := range []string{`[]`, `{"id":7}`, `{`} {
		repo := &auditRepo{command: json.RawMessage(cmd)}
		if _, e := operation(repo, "mozo").ConfirmRound(context.Background(), testOrder, 1); e == nil {
			t.Errorf("command %s: round confirmed without a readable command", cmd)
		}
	}
}

func TestConfirmRoundAuditsCommand(t *testing.T) {
	for cmd, want := range map[string]int{`{"id":"` + testPayment + `"}`: 2, `null`: 1} {
		repo := &auditRepo{command: json.RawMessage(cmd)}
		if _, e := operation(repo, "mozo").ConfirmRound(context.Background(), testOrder, 1); e != nil {
			t.Fatalf("command %s: %v", cmd, e)
		}
		if len(repo.audits) != want {
			t.Errorf("command %s: audits %v, want %d entries", cmd, repo.audits, want)
		}
	}
}

func TestProcessPaymentsFailsOnMalformedResult(t *testing.T) {
	for _, result := range []string{
		`{`,
		`{"pagos":{"id":"x"}}`,
		`{"payments":[{"id":"` + testPayment + `","importe":"10.00"}]}`,
		`{"pagos":[]}`,
		`{"pagos":[{"id":"","importe":"10.00"}]}`,
		`{"pagos":[{"id":"` + testPayment + `"}]}`,
	} {
		repo := &auditRepo{payments: json.RawMessage(result), classes: map[string]string{"debito": "otro"}}
		in := []PaymentInput{{ID: testPayment, Medium: "debito", Amount: "10.00"}}
		if _, e := operation(repo, "cajero").ProcessPayments(context.Background(), testOrder, "", 1, in, false); e == nil {
			t.Errorf("result %s: payment registered without its audit", result)
		}
		for _, a := range repo.audits {
			if a == "pago.cobrar" {
				t.Errorf("result %s: audited a payment from an unreadable result", result)
			}
		}
	}
}

func TestProcessPaymentsAuditsEachPayment(t *testing.T) {
	repo := &auditRepo{payments: json.RawMessage(`{"pagos":[{"id":"` + testPayment + `","importe":"10.00"}]}`), classes: map[string]string{"debito": "otro"}}
	in := []PaymentInput{{ID: testPayment, Medium: "debito", Amount: "10.00"}}
	out, e := operation(repo, "cajero").ProcessPayments(context.Background(), testOrder, "", 1, in, false)
	if e != nil {
		t.Fatal(e)
	}
	if len(repo.audits) != 2 || repo.audits[1] != "pago.cobrar" {
		t.Errorf("audits %v, want order and payment entries", repo.audits)
	}
	var body struct {
		Payments []registeredPayment `json:"pagos"`
	}
	if e = json.Unmarshal(out, &body); e != nil || len(body.Payments) != 1 || body.Payments[0].ID != testPayment {
		t.Errorf("response %s does not carry the registered payment", out)
	}
}
