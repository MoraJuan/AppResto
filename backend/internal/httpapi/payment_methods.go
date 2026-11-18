package httpapi

import (
	"context"
	"encoding/json"
	"net/http"

	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
)

func (s *business) listPaymentMethods(ctx context.Context, o *organization.Operation, _ scope, _ http.ResponseWriter, _ *http.Request) (any, int, error) {
	v, err := o.PaymentMethods(ctx)
	return json.RawMessage(v), http.StatusOK, err
}

func requireWriteKey(r *http.Request) error {
	if len(r.Header.Values("Idempotency-Key")) != 1 || r.Header.Get("Idempotency-Key") == "" {
		return invalid("Idempotency-Key es obligatoria")
	}
	return nil
}

func (s *business) createPaymentMethod(ctx context.Context, o *organization.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if err := requireWriteKey(r); err != nil {
		return nil, 0, err
	}
	var q struct {
		Name  string `json:"nombre"`
		Class string `json:"clase"`
	}
	if err := decode(w, r, &q); err != nil {
		return nil, 0, err
	}
	return func() (any, int, error) {
		id, err := security.NewID()
		if err != nil {
			return nil, 0, err
		}
		v, err := o.CreatePaymentMethod(ctx, id, q.Name, q.Class)
		return json.RawMessage(v), http.StatusCreated, err
	}()
}

func (s *business) updatePaymentMethod(ctx context.Context, o *organization.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if err := requireWriteKey(r); err != nil {
		return nil, 0, err
	}
	var q struct {
		Name    *string `json:"nombre"`
		Active  *bool   `json:"activo"`
		Version int64   `json:"version_esperada"`
	}
	if err := decode(w, r, &q); err != nil {
		return nil, 0, err
	}
	v, err := o.UpdatePaymentMethod(ctx, r.PathValue("medio_id"), q.Name, q.Active, q.Version)
	return json.RawMessage(v), http.StatusOK, err
}

func (s *business) deactivatePaymentMethod(ctx context.Context, o *organization.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if err := requireWriteKey(r); err != nil {
		return nil, 0, err
	}
	var q struct {
		Version int64 `json:"version_esperada"`
	}
	if err := decode(w, r, &q); err != nil {
		return nil, 0, err
	}
	active := false
	v, err := o.UpdatePaymentMethod(ctx, r.PathValue("medio_id"), nil, &active, q.Version)
	return json.RawMessage(v), http.StatusOK, err
}
