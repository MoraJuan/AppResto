// Package postgres adapts authentication persistence to PostgreSQL/sqlc.
package postgres

import (
	"context"
	"encoding/json"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/platform"
	"app-resto/backend/internal/security"
	"errors"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/jackc/pgx/v5/pgtype"
)

type Repository struct{ q *db.Queries }

func New(conn db.DBTX) *Repository { return &Repository{q: db.New(conn)} }

var _ auth.Repository = (*Repository)(nil)

func decode(data []byte, err error, target any) error {
	if err != nil {
		return database.ApplicationError(err)
	}
	if len(data) == 0 || string(data) == "null" {
		return nil
	}
	return json.Unmarshal(data, target)
}
func (r *Repository) Credentials(ctx context.Context, email string) (auth.Credentials, error) {
	data, err := r.q.PlatformCredentials(ctx, email)
	var result auth.Credentials
	err = decode(data, err, &result)
	return result, err
}
func (r *Repository) Session(ctx context.Context, hash []byte) (auth.Session, error) {
	data, err := r.q.PlatformSession(ctx, hash)
	var result auth.Session
	err = decode(data, err, &result)
	return result, err
}
func (r *Repository) CreateSession(ctx context.Context, in auth.NewSession) (bool, error) {
	id, err := security.ID(in.ID)
	if err != nil {
		return false, err
	}
	uid, err := security.ID(in.UserID)
	if err != nil {
		return false, err
	}
	ok, err := r.q.PlatformCreateSession(ctx, db.PlatformCreateSessionParams{ID: id, UserID: uid, Hash: in.TokenHash, Expiry: pgtype.Timestamptz{Time: in.Expires, Valid: true}})
	return ok, database.ApplicationError(err)
}
func (r *Repository) RevokeSession(ctx context.Context, hash []byte) error {
	_, err := r.q.PlatformRevokeSession(ctx, hash)
	return database.ApplicationError(err)
}

var _ platform.Repository = (*Repository)(nil)

func (r *Repository) execute(ctx context.Context, id platform.Identity, action string, payload any) (json.RawMessage, error) {
	data, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	result, err := r.q.PlatformOperation(ctx, db.PlatformOperationParams{Hash: id.TokenHash, Action: action, Payload: data})
	var pe *pgconn.PgError
	if errors.As(err, &pe) && pe.Code == "P0002" {
		return nil, apperror.New(apperror.NotFound, "Recurso no encontrado")
	}
	return json.RawMessage(result), database.ApplicationError(err)
}

func (r *Repository) List(ctx context.Context, id platform.Identity, in platform.ListInput) (json.RawMessage, error) {
	return r.execute(ctx, id, "listar", in)
}
func (r *Repository) Detail(ctx context.Context, id platform.Identity, cid string) (json.RawMessage, error) {
	return r.execute(ctx, id, "detalle", struct {
		ID string `json:"id"`
	}{cid})
}
func (r *Repository) Create(ctx context.Context, id platform.Identity, in platform.NewCommerce) (json.RawMessage, error) {
	return r.execute(ctx, id, "crear", in)
}
func (r *Repository) ChangeState(ctx context.Context, id platform.Identity, in platform.StateChange) (json.RawMessage, error) {
	return r.execute(ctx, id, "estado", in)
}
