package httpapi

import (
	"context"
	"encoding/json"
	"net/http"

	"app-resto/backend/internal/orders"
)

func (s *business) expenseRoutes(m *http.ServeMux, base string) {
	m.HandleFunc("GET "+base+"/gastos/categorias", s.orderProtected(false, s.expenseCategories))
	m.HandleFunc("GET "+base+"/gastos", s.orderProtected(false, s.listExpenses))
	m.HandleFunc("POST "+base+"/gastos", s.orderProtected(true, s.registerExpense))
	m.HandleFunc("POST "+base+"/gastos/{id}/revertir", s.orderProtected(true, s.revertExpense))
}

func (s *business) expenseCategories(_ context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, _ *http.Request) (any, int, error) {
	v, e := o.ExpenseCategoryList()
	return v, http.StatusOK, e
}

func (s *business) listExpenses(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	q := r.URL.Query()
	f := orders.ExpenseFilter{Category: q.Get("categoria"), SessionID: q.Get("sesion_id"), From: q.Get("desde"), Until: q.Get("hasta"), State: q.Get("estado"), Limit: limit}
	if cursor != nil {
		f.Cursor = *cursor
	}
	v, e := o.Expenses(ctx, f)
	return json.RawMessage(v), http.StatusOK, e
}

func (s *business) registerExpense(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := requireWriteKey(r); e != nil {
		return nil, 0, e
	}
	var q struct {
		SessionID string `json:"sesion_id"`
		Version   int64  `json:"version_esperada"`
		Concept   string `json:"concepto"`
		Category  string `json:"categoria"`
		MediumID  string `json:"medio_id"`
		Amount    string `json:"importe"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.RegisterExpense(ctx, orders.ExpenseInput{SessionID: q.SessionID, Version: q.Version, Concept: q.Concept, Category: q.Category, MediumID: q.MediumID, Amount: q.Amount})
		return json.RawMessage(v), http.StatusCreated, x
	})
}

func (s *business) revertExpense(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := requireWriteKey(r); e != nil {
		return nil, 0, e
	}
	var q struct {
		Reason string `json:"motivo"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.RevertExpense(ctx, r.PathValue("id"), q.Reason)
		return json.RawMessage(v), http.StatusOK, x
	})
}
