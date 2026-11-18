package organization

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
	k.Commerce = o.scope.CommerceID
	k.Actor = o.scope.Actor.ID
	return idempotency.Execute(ctx, store, k, action)
}
