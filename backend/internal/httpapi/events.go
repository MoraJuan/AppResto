package httpapi

import (
	"app-resto/backend/internal/catalog"
	"app-resto/backend/internal/idempotency"
	"context"
	"net/http"
	"strconv"
)

func (s *business) events(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	values := r.URL.Query()
	for name, v := range values {
		if (name != "cursor" && name != "limit") || len(v) != 1 {
			return nil, 0, invalid("Parámetros inválidos")
		}
	}
	limit := 100
	if v := values.Get("limit"); v != "" {
		n, e := strconv.Atoi(v)
		if e != nil || n < 1 || n > 100 {
			return nil, 0, invalid("limit inválido")
		}
		limit = n
	}
	store, e := o.EventStore()
	if e != nil {
		return nil, 0, e
	}
	commerce := r.PathValue("comercio_id")
	branch := r.PathValue("sucursal_id")
	raw, exists := values["cursor"]
	if !exists {
		n, e := store.CurrentCursor(ctx, commerce)
		if e != nil {
			return nil, 0, e
		}
		return map[string]any{"eventos": []idempotency.Event{}, "cursor": strconv.FormatInt(n, 10), "recargar": true, "hay_mas": false}, 200, nil
	}
	n, e := strconv.ParseInt(raw[0], 10, 64)
	if e != nil || n < 0 {
		return nil, 0, invalid("cursor inválido")
	}
	events, e := store.Events(ctx, commerce, branch, n, limit+1)
	if e != nil {
		return nil, 0, e
	}
	more := len(events) > limit
	if more {
		events = events[:limit]
	}
	if len(events) > 0 {
		raw[0] = events[len(events)-1].Cursor
	}
	return map[string]any{"eventos": events, "cursor": raw[0], "recargar": false, "hay_mas": more}, 200, nil
}
