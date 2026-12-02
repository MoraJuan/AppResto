package orders

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/organization"
)

const (
	testRefund      = "00000000-0000-4000-8000-000000000007"
	testOtherMedium = "00000000-0000-4000-8000-000000000008"
)

// refundRepo serves the calls RefundPayment makes and records what it was
// asked to store. Any other Repository method panics through the nil embed.
type refundRepo struct {
	Repository
	payments map[string]json.RawMessage
	classes  map[string]string
	stored   []string // original, refund, medium, actor, amount, reason
	audits   []organization.AuditParams
	reasons  []string
}

func (r *refundRepo) Payment(_ context.Context, _, _, id string) (json.RawMessage, error) {
	if v, ok := r.payments[id]; ok {
		return v, nil
	}
	return nil, apperror.New(apperror.NotFound, "Recurso no encontrado")
}
func (r *refundRepo) PaymentMediumClass(_ context.Context, _, id, code string) (string, error) {
	return r.classes[id+code], nil
}
func (r *refundRepo) RefundPayment(_ context.Context, _, _, original, refund, medium, actor, amount, reason string) (json.RawMessage, error) {
	r.stored = []string{original, refund, medium, actor, amount, reason}
	r.payments[refund] = json.RawMessage(`{"id":"` + refund + `","tipo":"reembolso","importe":"` + amount + `"}`)
	return json.RawMessage(`{"id":"` + refund + `"}`), nil
}
func (r *refundRepo) AuditOrder(_ context.Context, p organization.AuditParams, reason string) error {
	r.audits = append(r.audits, p)
	r.reasons = append(r.reasons, reason)
	return nil
}

func newRefundRepo(paymentType, refundable string) *refundRepo {
	return &refundRepo{
		payments: map[string]json.RawMessage{testPayment: json.RawMessage(`{"id":"` + testPayment + `","tipo":"` + paymentType + `","medio_id":"` + testMedium + `","importe":"10.00","reembolsable":"` + refundable + `"}`)},
		classes:  map[string]string{testMedium: "efectivo", testOtherMedium: "otro"},
	}
}

func refundOperation(repo *refundRepo, role string) *Operation {
	return &Operation{repo, organization.Actor{ID: testActor, Rol: role}, testCommerce, testBranch}
}

func kindOf(e error) apperror.Kind {
	var ae *apperror.Error
	if errors.As(e, &ae) {
		return ae.Kind
	}
	return ""
}

// Only the roles that can cancel orders may refund.
func TestRefundPaymentRoles(t *testing.T) {
	for role, ok := range map[string]bool{"propietario": true, "encargado": true, "cajero": false, "mozo": false, "cocina": false} {
		repo := newRefundRepo("cobro", "10.00")
		_, e := refundOperation(repo, role).RefundPayment(context.Background(), testPayment, RefundInput{ID: testRefund, Amount: "1.00", Reason: "Plato frío"})
		if (e == nil) != ok {
			t.Errorf("%s: err=%v, want ok=%v", role, e, ok)
		}
		if !ok && (kindOf(e) != apperror.Denied || repo.stored != nil) {
			t.Errorf("%s: refund not denied before storing: err=%v stored=%v", role, e, repo.stored)
		}
	}
}

func TestRefundPaymentValidatesInput(t *testing.T) {
	for _, c := range []struct {
		name    string
		payment string
		in      RefundInput
	}{
		{"missing reason", testPayment, RefundInput{Amount: "1.00"}},
		{"blank reason", testPayment, RefundInput{Amount: "1.00", Reason: "   "}},
		{"long reason", testPayment, RefundInput{Amount: "1.00", Reason: string(make([]byte, 501))}},
		{"zero amount", testPayment, RefundInput{Amount: "0", Reason: "Plato frío"}},
		{"negative amount", testPayment, RefundInput{Amount: "-1.00", Reason: "Plato frío"}},
		{"amount below half a cent", testPayment, RefundInput{Amount: "0.004", Reason: "Plato frío"}},
		{"malformed amount", testPayment, RefundInput{Amount: "1,00", Reason: "Plato frío"}},
		{"bad payment id", "x", RefundInput{Amount: "1.00", Reason: "Plato frío"}},
		{"bad medium id", testPayment, RefundInput{Amount: "1.00", Reason: "Plato frío", MediumID: "efectivo"}},
		{"inactive medium", testPayment, RefundInput{Amount: "1.00", Reason: "Plato frío", MediumID: testCommerce}},
	} {
		repo := newRefundRepo("cobro", "10.00")
		_, e := refundOperation(repo, "propietario").RefundPayment(context.Background(), c.payment, c.in)
		if kindOf(e) != apperror.Invalid || repo.stored != nil {
			t.Errorf("%s: err=%v stored=%v, want invalid and nothing stored", c.name, e, repo.stored)
		}
	}
}

func TestRefundPaymentRejectsRefundOfRefund(t *testing.T) {
	repo := newRefundRepo("reembolso", "")
	_, e := refundOperation(repo, "propietario").RefundPayment(context.Background(), testPayment, RefundInput{Amount: "1.00", Reason: "Plato frío"})
	if kindOf(e) != apperror.Invalid || repo.stored != nil {
		t.Fatalf("err=%v stored=%v, want invalid", e, repo.stored)
	}
}

func TestRefundPaymentUnknownPayment(t *testing.T) {
	repo := newRefundRepo("cobro", "10.00")
	_, e := refundOperation(repo, "propietario").RefundPayment(context.Background(), testOrder, RefundInput{Amount: "1.00", Reason: "Plato frío"})
	if kindOf(e) != apperror.NotFound {
		t.Fatalf("err=%v, want not found", e)
	}
}

// A refund can reach, but never exceed, what remains of the payment.
func TestRefundPaymentRemainingAmount(t *testing.T) {
	for _, c := range []struct {
		refundable, amount string
		ok                 bool
	}{
		{"10.00", "10.00", true},
		{"10.00", "10.01", false},
		{"3.50", "3.50", true},
		{"3.50", "3.51", false},
		{"0.00", "0.01", false},
		// 3.504 rounds half-up to 3.50, which still fits; 3.505 rounds to 3.51.
		{"3.50", "3.504", true},
		{"3.50", "3.505", false},
	} {
		repo := newRefundRepo("cobro", c.refundable)
		_, e := refundOperation(repo, "encargado").RefundPayment(context.Background(), testPayment, RefundInput{Amount: c.amount, Reason: "Plato frío"})
		if (e == nil) != c.ok {
			t.Errorf("refund %s of %s: err=%v, want ok=%v", c.amount, c.refundable, e, c.ok)
		}
		if !c.ok && (kindOf(e) != apperror.Conflict || repo.stored != nil) {
			t.Errorf("refund %s of %s: err=%v stored=%v, want conflict before storing", c.amount, c.refundable, e, repo.stored)
		}
	}
}

func TestRefundPaymentStoresAndAudits(t *testing.T) {
	repo := newRefundRepo("cobro", "10.00")
	out, e := refundOperation(repo, "propietario").RefundPayment(context.Background(), testPayment, RefundInput{ID: testRefund, Amount: "2.505", Reason: "  Plato frío  "})
	if e != nil {
		t.Fatal(e)
	}
	// Default medium is the original payment's; the amount is rounded half-up.
	want := []string{testPayment, testRefund, testMedium, testActor, "2.51", "Plato frío"}
	for i := range want {
		if repo.stored[i] != want[i] {
			t.Fatalf("stored %v, want %v", repo.stored, want)
		}
	}
	if len(repo.audits) != 1 || repo.audits[0].Accion != "pago.reembolsar" || repo.audits[0].Entidad != "pago" || repo.audits[0].EntidadID != testRefund || repo.reasons[0] != "Plato frío" {
		t.Fatalf("audits %+v reasons %v, want one pago.reembolsar with reason", repo.audits, repo.reasons)
	}
	var body struct {
		Refund  map[string]any `json:"reembolso"`
		Payment map[string]any `json:"pago"`
	}
	if e = json.Unmarshal(out, &body); e != nil || body.Refund["id"] != testRefund || body.Payment["id"] != testPayment {
		t.Fatalf("response %s err=%v, want refund and original payment", out, e)
	}
}

func TestRefundPaymentUsesChosenMedium(t *testing.T) {
	repo := newRefundRepo("cobro", "10.00")
	if _, e := refundOperation(repo, "propietario").RefundPayment(context.Background(), testPayment, RefundInput{Amount: "1.00", Reason: "Cambio de medio", MediumID: testOtherMedium}); e != nil {
		t.Fatal(e)
	}
	if repo.stored[2] != testOtherMedium || repo.stored[1] == "" {
		t.Fatalf("stored %v, want chosen medium and a generated id", repo.stored)
	}
}
