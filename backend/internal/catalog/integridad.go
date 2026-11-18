package catalog

import (
	"app-resto/backend/internal/idempotency"
	"context"
	"errors"
)

func (o *Operation) Idempotent(ctx context.Context, k idempotency.Key, action func() (any, int, error)) (any, int, error) {
	store, ok := o.repo.(idempotency.Store)
	if !ok {
		return nil, 0, errors.New("idempotency store unavailable")
	}
	k.Commerce = o.comercio
	k.Actor = o.actor.ID
	return idempotency.Execute(ctx, store, k, action)
}
func (o *Operation) EventStore() (idempotency.EventStore, error) {
	store, ok := o.repo.(idempotency.EventStore)
	if !ok {
		return nil, errors.New("event store unavailable")
	}
	return store, nil
}
