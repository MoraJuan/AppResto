package orders

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/money"
	"app-resto/backend/internal/security"
)

// ExpenseRepository persists paid expenses. Each expense is written together with
// its negative cash-book movement, and a revert adds one positive compensation.
type ExpenseRepository interface {
	RegisterExpense(ctx context.Context, commerce, branch string, in ExpenseRecord) (json.RawMessage, error)
	// RevertExpense returns nil when no cash session is open to hold the compensation.
	RevertExpense(ctx context.Context, commerce, branch, expense, movement, actor, reason string) (json.RawMessage, error)
	Expense(ctx context.Context, commerce, branch, expense string) (json.RawMessage, error)
	Expenses(ctx context.Context, commerce, branch string, f ExpenseFilter) (json.RawMessage, error)
}

// ExpenseCategory is one entry of the controlled list of expense categories.
type ExpenseCategory struct {
	Code string `json:"codigo"`
	Name string `json:"nombre"`
}

// ExpenseCategories is the application's controlled list; the database only
// guards the shape of the stored code.
var ExpenseCategories = []ExpenseCategory{
	{"insumos", "Insumos y mercadería"},
	{"sueldos", "Sueldos"},
	{"servicios", "Servicios"},
	{"alquiler", "Alquiler"},
	{"impuestos", "Impuestos y tasas"},
	{"mantenimiento", "Mantenimiento"},
	{"limpieza", "Limpieza"},
	{"otros", "Otros"},
}

func validExpenseCategory(code string) bool {
	for _, c := range ExpenseCategories {
		if c.Code == code {
			return true
		}
	}
	return false
}

// ExpenseInput is what a cashier submits to register an expense.
type ExpenseInput struct {
	SessionID string
	Version   int64
	Concept   string
	Category  string
	MediumID  string
	Amount    string
}

// ExpenseRecord is a validated expense ready to be written.
type ExpenseRecord struct {
	ID, MovementID, SessionID, MediumID, Actor string
	Concept, Category, Amount                  string
	Version                                    int64
}

// ExpenseFilter narrows the expense list. From and Until compare the operating day.
type ExpenseFilter struct {
	Category, SessionID, From, Until, State, Cursor string
	Limit                                           int
}

const (
	maxExpenseConcept = 160
	maxExpenseReason  = 240
	// The cash book stores amounts as numeric(19,2).
	cashBookDecimals = 2
)

// expenseAmount parses a positive amount and rounds it half-up to the cash
// book's two decimals, rejecting amounts that round to zero.
func expenseAmount(v string) (string, bool) {
	m, err := money.ParsePositive(strings.TrimSpace(v))
	if err != nil {
		return "", false
	}
	m = m.Round(cashBookDecimals)
	if !m.IsPositive() {
		return "", false
	}
	return m.Format(cashBookDecimals), true
}

func textLength(v string, lo, hi int) bool {
	n := utf8.RuneCountInString(v)
	return n >= lo && n <= hi
}

// withSessionVersion adds the cash session's new version to an expense so the
// client can keep using optimistic concurrency without reloading first.
func withSessionVersion(expense, result json.RawMessage) (json.RawMessage, error) {
	var out map[string]json.RawMessage
	var meta struct {
		Version json.RawMessage `json:"version_sesion"`
	}
	if err := json.Unmarshal(expense, &out); err != nil || out == nil {
		return nil, errors.New("expense result unreadable")
	}
	if err := json.Unmarshal(result, &meta); err != nil || len(meta.Version) == 0 {
		return nil, errors.New("expense result unreadable")
	}
	out["version_sesion"] = meta.Version
	return jsonbObject(out)
}

// jsonbObject writes keys in PostgreSQL jsonb order (shorter keys first, then
// bytewise), so an idempotent replay read back from a jsonb column returns the
// same bytes as the original response.
func jsonbObject(fields map[string]json.RawMessage) (json.RawMessage, error) {
	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if len(keys[i]) != len(keys[j]) {
			return len(keys[i]) < len(keys[j])
		}
		return keys[i] < keys[j]
	})
	var b bytes.Buffer
	b.WriteByte('{')
	for i, k := range keys {
		if i > 0 {
			b.WriteByte(',')
		}
		name, err := json.Marshal(k)
		if err != nil {
			return nil, err
		}
		b.Write(name)
		b.WriteByte(':')
		b.Write(fields[k])
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

func expenseState(raw json.RawMessage) string {
	var v struct {
		State string `json:"estado"`
	}
	if json.Unmarshal(raw, &v) != nil {
		return ""
	}
	return v.State
}

// ExpenseCategoryList returns the controlled list of expense categories.
func (o *Operation) ExpenseCategoryList() (any, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	return map[string]any{"items": ExpenseCategories}, nil
}

// RegisterExpense records a paid expense and its negative movement in the open
// cash session. A cash expense therefore lowers the session's expected cash.
func (o *Operation) RegisterExpense(ctx context.Context, in ExpenseInput) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	concept := strings.TrimSpace(in.Concept)
	amount, ok := expenseAmount(in.Amount)
	if !ok || !security.ValidID(in.SessionID) || !security.ValidID(in.MediumID) || in.Version < 1 || !textLength(concept, 1, maxExpenseConcept) {
		return nil, invalid("Gasto inválido")
	}
	if !validExpenseCategory(in.Category) {
		return nil, invalid("Categoría de gasto inválida")
	}
	id, e := security.NewID()
	if e != nil {
		return nil, e
	}
	movement, e := security.NewID()
	if e != nil {
		return nil, e
	}
	result, e := o.repo.RegisterExpense(ctx, o.commerce, o.branch, ExpenseRecord{ID: id, MovementID: movement, SessionID: strings.ToLower(in.SessionID), MediumID: strings.ToLower(in.MediumID), Actor: o.actor.ID, Concept: concept, Category: in.Category, Amount: amount, Version: in.Version})
	if e != nil {
		return nil, e
	}
	if len(result) == 0 || string(result) == "null" {
		return nil, apperror.New(apperror.Conflict, "La sesión, versión o medio de pago cambió")
	}
	expense, e := o.repo.Expense(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "caja.gasto.registrar", "gasto", nil, expense, ""); e != nil {
		return nil, e
	}
	return withSessionVersion(expense, result)
}

// RevertExpense offsets an expense with a positive movement in the currently
// open cash session, referencing the original movement. It requires a reason
// and can happen only once per expense; the expense itself is never edited.
func (o *Operation) RevertExpense(ctx context.Context, id, reason string) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	reason = strings.TrimSpace(reason)
	if !security.ValidID(id) {
		return nil, invalid("Gasto inválido")
	}
	if !textLength(reason, 3, maxExpenseReason) {
		return nil, invalid("El motivo de la reversión es obligatorio")
	}
	id = strings.ToLower(id)
	before, e := o.repo.Expense(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if expenseState(before) != "vigente" {
		return nil, apperror.New(apperror.Conflict, "El gasto ya fue revertido")
	}
	movement, e := security.NewID()
	if e != nil {
		return nil, e
	}
	result, e := o.repo.RevertExpense(ctx, o.commerce, o.branch, id, movement, o.actor.ID, reason)
	if e != nil {
		return nil, e
	}
	if len(result) == 0 || string(result) == "null" {
		return nil, apperror.New(apperror.Conflict, "Abrí una caja para registrar la reversión del gasto")
	}
	after, e := o.repo.Expense(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "caja.gasto.revertir", "gasto", before, after, reason); e != nil {
		return nil, e
	}
	return withSessionVersion(after, result)
}

// Expenses lists expenses newest first with a cursor, and totals the
// non-reverted ones matching the filter (ignoring cursor and state) by category.
func (o *Operation) Expenses(ctx context.Context, f ExpenseFilter) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if f.Category != "" && !validExpenseCategory(f.Category) {
		return nil, invalid("Categoría de gasto inválida")
	}
	if f.State != "" && f.State != "vigente" && f.State != "revertido" {
		return nil, invalid("Estado de gasto inválido")
	}
	if f.SessionID != "" && !security.ValidID(f.SessionID) {
		return nil, invalid("Sesión de caja inválida")
	}
	for _, d := range []string{f.From, f.Until} {
		if d != "" {
			if _, e := time.Parse("2006-01-02", d); e != nil {
				return nil, invalid("Fecha inválida; use YYYY-MM-DD")
			}
		}
	}
	if f.From != "" && f.Until != "" && f.From > f.Until {
		return nil, invalid("desde no puede ser posterior a hasta")
	}
	if f.Limit < 1 || f.Limit > 100 {
		return nil, invalid("limite debe estar entre 1 y 100")
	}
	f.SessionID = strings.ToLower(f.SessionID)
	return o.repo.Expenses(ctx, o.commerce, o.branch, f)
}
