package idempotency

import "context"

type Event struct {
	ID         string  `json:"id"`
	Cursor     string  `json:"cursor"`
	Tipo       string  `json:"tipo"`
	Entidad    string  `json:"entidad"`
	EntidadID  string  `json:"entidad_id"`
	SucursalID *string `json:"sucursal_id"`
}
type EventStore interface {
	CurrentCursor(context.Context, string) (int64, error)
	Events(context.Context, string, string, int64, int) ([]Event, error)
}
