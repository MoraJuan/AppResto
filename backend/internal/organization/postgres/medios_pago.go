package postgres

import (
	"context"
	"errors"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/security"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func (r *Repository) PaymentMethods(ctx context.Context, commerce string) ([]byte, error) {
	id, _ := security.ID(commerce)
	v, err := r.q.MediosPago(ctx, id)
	return v, database.ApplicationError(err)
}
func (r *Repository) GetPaymentMethod(ctx context.Context, commerce, key string) ([]byte, error) {
	c, _ := security.ID(commerce)
	id, _ := security.ID(key)
	v, err := r.q.ObtenerMedioPago(ctx, db.ObtenerMedioPagoParams{ComercioID: c, ID: id})
	return v, database.ApplicationError(err)
}
func (r *Repository) CreatePaymentMethod(ctx context.Context, commerce, key, name, class string) ([]byte, error) {
	c, _ := security.ID(commerce)
	id, _ := security.ID(key)
	v, err := r.q.CrearMedioPago(ctx, db.CrearMedioPagoParams{ID: id, ComercioID: c, Nombre: name, Clase: class})
	return v, database.ApplicationError(err)
}
func (r *Repository) UpdatePaymentMethod(ctx context.Context, commerce, key string, name *string, active *bool, version int64) ([]byte, error) {
	c, _ := security.ID(commerce)
	id, _ := security.ID(key)
	var n pgtype.Text
	if name != nil {
		n = pgtype.Text{String: *name, Valid: true}
	}
	var a pgtype.Bool
	if active != nil {
		a = pgtype.Bool{Bool: *active, Valid: true}
	}
	v, err := r.q.ActualizarMedioPago(ctx, db.ActualizarMedioPagoParams{ComercioID: c, ID: id, Nombre: n, Activo: a, VersionEsperada: version})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperror.New(apperror.Conflict, "El medio cambió, no existe o no es editable")
	}
	return v, database.ApplicationError(err)
}
