package database_test

import . "app-resto/backend/internal/database"

import (
	"errors"
	"fmt"
	"testing"

	"app-resto/backend/internal/apperror"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestApplicationError(t *testing.T) {
	for _, tc := range []struct {
		err  error
		kind apperror.Kind
	}{
		{pgx.ErrNoRows, apperror.NotFound},
		{&pgconn.PgError{Code: "23505"}, apperror.Conflict},
		{&pgconn.PgError{Code: "22023"}, apperror.Invalid},
		{&pgconn.PgError{Code: "23514"}, apperror.Invalid},
		{&pgconn.PgError{Code: "22P02"}, apperror.Invalid},
		{&pgconn.PgError{Code: "42501"}, apperror.Denied},
	} {
		t.Run(string(tc.kind)+"/"+tc.err.Error(), func(t *testing.T) {
			err := ApplicationError(fmt.Errorf("wrapped: %w", tc.err))
			var ae *apperror.Error
			if !errors.As(err, &ae) || ae.Kind != tc.kind {
				t.Fatalf("error=%v", err)
			}
		})
	}
	sentinel := errors.New("connection lost")
	if !errors.Is(ApplicationError(sentinel), sentinel) || ApplicationError(nil) != nil {
		t.Fatal("unexpected error conversion")
	}
}
