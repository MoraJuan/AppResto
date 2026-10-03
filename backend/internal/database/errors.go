package database

import (
	"errors"

	"app-resto/backend/internal/apperror"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// ApplicationError translates driver failures at the persistence boundary.
func ApplicationError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.NotFound, "Recurso no encontrado")
	}
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		switch pe.Code {
		case "23505":
			return apperror.New(apperror.Conflict, "El registro ya existe o pertenece a un usuario existente")
		case "22023", "23514", "22P02":
			return apperror.New(apperror.Invalid, "Datos inválidos")
		case "42501":
			return apperror.Forbidden()
		}
	}
	return err
}
