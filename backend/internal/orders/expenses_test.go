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
	testSession       = "00000000-0000-4000-8000-000000000010"
	testExpenseMedium = "00000000-0000-4000-8000-000000000011"
	testExpense       = "00000000-0000-4000-8000-000000000012"
)

// expenseRepo serves the expense calls and records what reached persistence.
// Any other Repository method panics through the nil embed.
type expenseRepo struct {
	Repository
	state      string
	registered []ExpenseRecord
	reverted   []string
	revertOut  json.RawMessage
	filters    []ExpenseFilter
	audits     []organization.AuditParams
	reasons    []string
}

func (r *expenseRepo) RegisterExpense(_ context.Context, _, _ string, in ExpenseRecord) (json.RawMessage, error) {
	r.registered = append(r.registered, in)
	r.state = "vigente"
	return json.RawMessage(`{"id":"` + in.ID + `","version_sesion":4}`), nil
}
func (r *expenseRepo) RevertExpense(_ context.Context, _, _, expense, _, _, reason string) (json.RawMessage, error) {
	r.reverted = append(r.reverted, expense+":"+reason)
	if r.revertOut != nil {
		r.state = "revertido"
	}
	return r.revertOut, nil
}
func (r *expenseRepo) Expense(_ context.Context, _, _, expense string) (json.RawMessage, error) {
	if r.state == "" {
		return nil, apperror.New(apperror.NotFound, "Gasto no encontrado")
	}
	return json.RawMessage(`{"id":"` + expense + `","estado":"` + r.state + `","importe":"10.00"}`), nil
}
func (r *expenseRepo) Expenses(_ context.Context, _, _ string, f ExpenseFilter) (json.RawMessage, error) {
	r.filters = append(r.filters, f)
	return json.RawMessage(`{"items":[],"siguiente_cursor":null}`), nil
}
func (r *expenseRepo) AuditOrder(_ context.Context, p organization.AuditParams, reason string) error {
	r.audits = append(r.audits, p)
	r.reasons = append(r.reasons, reason)
	return nil
}

func expenseOperation(repo *expenseRepo, role string) *Operation {
	return &Operation{repo, organization.Actor{ID: testActor, Rol: role}, testCommerce, testBranch}
}

func validExpense() ExpenseInput {
	return ExpenseInput{SessionID: testSession, Version: 3, Concept: "  Verdulería  ", Category: "insumos", MediumID: testExpenseMedium, Amount: "1500.005"}
}

func isKind(err error, kind apperror.Kind) bool {
	var ae *apperror.Error
	return errors.As(err, &ae) && ae.Kind == kind
}

func TestExpenseAmountRoundsHalfUpToCashBookScale(t *testing.T) {
	for in, want := range map[string]string{"10": "10.00", "10.5": "10.50", "10.005": "10.01", "10.0049": "10.00", "0.005": "0.01", "1500.9950": "1501.00"} {
		got, ok := expenseAmount(in)
		if !ok || got != want {
			t.Errorf("expenseAmount(%q) = %q,%v; want %q", in, got, ok, want)
		}
	}
	for _, in := range []string{"", "0", "0.00", "0.0049", "-1", "1e3", "1.23456", "abc", "01"} {
		if got, ok := expenseAmount(in); ok {
			t.Errorf("expenseAmount(%q) accepted as %q", in, got)
		}
	}
}

func TestRegisterExpenseRecordsRoundedAmountAndAudits(t *testing.T) {
	repo := &expenseRepo{}
	out, err := expenseOperation(repo, "cajero").RegisterExpense(context.Background(), validExpense())
	if err != nil {
		t.Fatal(err)
	}
	if len(repo.registered) != 1 {
		t.Fatalf("registered %d expenses, want 1", len(repo.registered))
	}
	got := repo.registered[0]
	if got.Amount != "1500.01" || got.Concept != "Verdulería" || got.Category != "insumos" || got.Version != 3 || got.Actor != testActor || got.SessionID != testSession || got.MediumID != testExpenseMedium || got.ID == "" || got.MovementID == "" || got.ID == got.MovementID {
		t.Errorf("unexpected expense record %+v", got)
	}
	if len(repo.audits) != 1 || repo.audits[0].Accion != "caja.gasto.registrar" || repo.audits[0].Entidad != "gasto" || repo.audits[0].EntidadID != got.ID {
		t.Errorf("audits %+v, want one gasto registration", repo.audits)
	}
	var body struct {
		ID      string `json:"id"`
		State   string `json:"estado"`
		Version int64  `json:"version_sesion"`
	}
	if err = json.Unmarshal(out, &body); err != nil || body.ID != got.ID || body.State != "vigente" || body.Version != 4 {
		t.Errorf("response %s lacks the expense and session version", out)
	}
}

func TestRegisterExpenseRejectsInvalidInput(t *testing.T) {
	cases := map[string]func(*ExpenseInput){
		"unknown category":   func(in *ExpenseInput) { in.Category = "viajes" },
		"empty concept":      func(in *ExpenseInput) { in.Concept = "   " },
		"long concept":       func(in *ExpenseInput) { in.Concept = string(make([]rune, 161)) },
		"zero amount":        func(in *ExpenseInput) { in.Amount = "0.001" },
		"negative amount":    func(in *ExpenseInput) { in.Amount = "-5" },
		"float-like amount":  func(in *ExpenseInput) { in.Amount = "1e2" },
		"missing session":    func(in *ExpenseInput) { in.SessionID = "" },
		"missing medium":     func(in *ExpenseInput) { in.MediumID = "efectivo" },
		"missing version":    func(in *ExpenseInput) { in.Version = 0 },
	}
	for name, mutate := range cases {
		in := validExpense()
		mutate(&in)
		repo := &expenseRepo{}
		if _, err := expenseOperation(repo, "propietario").RegisterExpense(context.Background(), in); !isKind(err, apperror.Invalid) {
			t.Errorf("%s: err=%v, want invalid", name, err)
		}
		if len(repo.registered) != 0 || len(repo.audits) != 0 {
			t.Errorf("%s: invalid expense reached persistence", name)
		}
	}
}

func TestExpensesRequireCashierRole(t *testing.T) {
	for _, role := range []string{"mozo", "cocina"} {
		repo := &expenseRepo{state: "vigente"}
		op := expenseOperation(repo, role)
		if _, err := op.RegisterExpense(context.Background(), validExpense()); !isKind(err, apperror.Denied) {
			t.Errorf("%s registered an expense: %v", role, err)
		}
		if _, err := op.RevertExpense(context.Background(), testExpense, "Cargado dos veces"); !isKind(err, apperror.Denied) {
			t.Errorf("%s reverted an expense: %v", role, err)
		}
		if _, err := op.Expenses(context.Background(), ExpenseFilter{Limit: 10}); !isKind(err, apperror.Denied) {
			t.Errorf("%s listed expenses: %v", role, err)
		}
		if _, err := op.ExpenseCategoryList(); !isKind(err, apperror.Denied) {
			t.Errorf("%s listed categories: %v", role, err)
		}
	}
}

func TestRevertExpenseRequiresReasonAndAuditsIt(t *testing.T) {
	repo := &expenseRepo{state: "vigente"}
	op := expenseOperation(repo, "encargado")
	for _, reason := range []string{"", "  ", "no"} {
		if _, err := op.RevertExpense(context.Background(), testExpense, reason); !isKind(err, apperror.Invalid) {
			t.Errorf("reason %q: err=%v, want invalid", reason, err)
		}
	}
	if len(repo.reverted) != 0 {
		t.Fatal("revert without reason reached persistence")
	}
	repo.revertOut = json.RawMessage(`{"movimiento_id":"x","version_sesion":7}`)
	out, err := op.RevertExpense(context.Background(), testExpense, "  Cargado dos veces ")
	if err != nil {
		t.Fatal(err)
	}
	if len(repo.reverted) != 1 || repo.reverted[0] != testExpense+":Cargado dos veces" {
		t.Errorf("reverted %v", repo.reverted)
	}
	if len(repo.audits) != 1 || repo.audits[0].Accion != "caja.gasto.revertir" || repo.reasons[0] != "Cargado dos veces" || len(repo.audits[0].Antes) == 0 || len(repo.audits[0].Despues) == 0 {
		t.Errorf("revert audit %+v reasons %v", repo.audits, repo.reasons)
	}
	var body struct {
		State   string `json:"estado"`
		Version int64  `json:"version_sesion"`
	}
	if err = json.Unmarshal(out, &body); err != nil || body.State != "revertido" || body.Version != 7 {
		t.Errorf("response %s", out)
	}
}

func TestRevertExpenseConflicts(t *testing.T) {
	reverted := &expenseRepo{state: "revertido"}
	if _, err := expenseOperation(reverted, "cajero").RevertExpense(context.Background(), testExpense, "Otra vez"); !isKind(err, apperror.Conflict) {
		t.Errorf("second revert: err=%v, want conflict", err)
	}
	if len(reverted.reverted) != 0 {
		t.Error("already reverted expense reached persistence")
	}
	noCash := &expenseRepo{state: "vigente"}
	if _, err := expenseOperation(noCash, "cajero").RevertExpense(context.Background(), testExpense, "Sin caja abierta"); !isKind(err, apperror.Conflict) {
		t.Errorf("revert without open cash: err=%v, want conflict", err)
	}
	if len(noCash.audits) != 0 {
		t.Error("failed revert was audited")
	}
	missing := &expenseRepo{}
	if _, err := expenseOperation(missing, "cajero").RevertExpense(context.Background(), testExpense, "No existe"); !isKind(err, apperror.NotFound) {
		t.Errorf("missing expense: err=%v, want not found", err)
	}
}

func TestExpensesValidatesFilters(t *testing.T) {
	bad := []ExpenseFilter{
		{Category: "viajes", Limit: 10},
		{State: "anulado", Limit: 10},
		{SessionID: "abc", Limit: 10},
		{From: "2026-13-01", Limit: 10},
		{From: "2026-12-02", Until: "2026-12-01", Limit: 10},
		{Limit: 0},
		{Limit: 101},
	}
	for _, f := range bad {
		repo := &expenseRepo{}
		if _, err := expenseOperation(repo, "cajero").Expenses(context.Background(), f); !isKind(err, apperror.Invalid) {
			t.Errorf("filter %+v: err=%v, want invalid", f, err)
		}
	}
	repo := &expenseRepo{}
	good := ExpenseFilter{Category: "servicios", State: "vigente", SessionID: "00000000-0000-4000-8000-0000000000AA", From: "2026-12-01", Until: "2026-12-31", Limit: 50}
	if _, err := expenseOperation(repo, "cajero").Expenses(context.Background(), good); err != nil {
		t.Fatal(err)
	}
	if len(repo.filters) != 1 || repo.filters[0].SessionID != "00000000-0000-4000-8000-0000000000aa" {
		t.Errorf("filters %+v", repo.filters)
	}
}

func TestJSONBObjectUsesJSONBKeyOrder(t *testing.T) {
	out, err := jsonbObject(map[string]json.RawMessage{"version_sesion": json.RawMessage(`4`), "id": json.RawMessage(`"x"`), "estado": json.RawMessage(`"vigente"`), "fecha": json.RawMessage(`"f"`), "ab": json.RawMessage(`{"b": 1, "a": 2}`)})
	if err != nil {
		t.Fatal(err)
	}
	if want := `{"ab":{"b": 1, "a": 2},"id":"x","fecha":"f","estado":"vigente","version_sesion":4}`; string(out) != want {
		t.Errorf("jsonbObject = %s, want %s", out, want)
	}
}
