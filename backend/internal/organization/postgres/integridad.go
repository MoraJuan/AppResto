package postgres

import (
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/security"
	"context"
	"errors"
	"strconv"
)

func (r *Repository) Reserve(ctx context.Context, k idempotency.Key) (bool, error) {
	ids, e := identifiers(k.Commerce, k.Actor)
	if e != nil {
		return false, e
	}
	n, e := r.q.ReserveIdempotency(ctx, db.ReserveIdempotencyParams{ComercioID: ids[0], ActorID: ids[1], Metodo: k.Method, Ruta: k.Path, Clave: k.Value, Huella: k.Hash[:]})
	return n == 1, database.ApplicationError(e)
}
func (r *Repository) Get(ctx context.Context, k idempotency.Key) (idempotency.Record, error) {
	ids, e := identifiers(k.Commerce, k.Actor)
	if e != nil {
		return idempotency.Record{}, e
	}
	v, e := r.q.GetIdempotency(ctx, db.GetIdempotencyParams{ComercioID: ids[0], ActorID: ids[1], Metodo: k.Method, Ruta: k.Path, Clave: k.Value})
	if e != nil {
		return idempotency.Record{}, database.ApplicationError(e)
	}
	return idempotency.Record{Hash: v.Huella, Status: int(v.EstadoHttp.Int32), Body: v.Respuesta}, nil
}
func (r *Repository) Complete(ctx context.Context, k idempotency.Key, status int, body []byte) error {
	ids, e := identifiers(k.Commerce, k.Actor)
	if e != nil {
		return e
	}
	n, e := r.q.CompleteIdempotency(ctx, db.CompleteIdempotencyParams{ComercioID: ids[0], ActorID: ids[1], Metodo: k.Method, Ruta: k.Path, Clave: k.Value, EstadoHttp: int32(status), Respuesta: body})
	if e != nil {
		return database.ApplicationError(e)
	}
	if n != 1 {
		return errors.New("idempotency completion failed")
	}
	return nil
}
func (r *Repository) CurrentCursor(ctx context.Context, commerce string) (int64, error) {
	ids, e := identifiers(commerce)
	if e != nil {
		return 0, e
	}
	n, e := r.q.CurrentEventCursor(ctx, ids[0])
	return n, database.ApplicationError(e)
}
func (r *Repository) Events(ctx context.Context, commerce, branch string, cursor int64, limit int) ([]idempotency.Event, error) {
	ids, e := identifiers(commerce, branch)
	if e != nil {
		return nil, e
	}
	rows, e := r.q.ListEvents(ctx, db.ListEventsParams{ComercioID: ids[0], SucursalID: ids[1], CursorDesde: cursor, Limite: int32(limit)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	out := make([]idempotency.Event, 0, len(rows))
	for _, v := range rows {
		var b *string
		if v.SucursalID.Valid {
			s := security.String(v.SucursalID)
			b = &s
		}
		out = append(out, idempotency.Event{ID: security.String(v.ID), Cursor: strconv.FormatInt(v.Cursor.Int64, 10), Tipo: v.Tipo, Entidad: v.Entidad, EntidadID: security.String(v.EntidadID), SucursalID: b})
	}
	return out, nil
}
