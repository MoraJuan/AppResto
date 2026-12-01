// Package postgres adapts authentication persistence to PostgreSQL/sqlc.
package postgres

import (
	"context"
	"encoding/json"

	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5/pgtype"
)

type Repository struct{ q *db.Queries }

func New(conn db.DBTX) *Repository { return &Repository{q: db.New(conn)} }

var _ auth.Repository = (*Repository)(nil)
var _ auth.PasswordRepository = (*Repository)(nil)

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
	data, err := r.q.Credentials(ctx, email)
	var result auth.Credentials
	err = decode(data, err, &result)
	return result, err
}
func (r *Repository) Session(ctx context.Context, hash []byte) (auth.Session, error) {
	data, err := r.q.Session(ctx, hash)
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
	ok, err := r.q.CreateSession(ctx, db.CreateSessionParams{ID: id, UsuarioID: uid, TokenHash: in.TokenHash, VenceEn: pgtype.Timestamptz{Time: in.Expires, Valid: true}})
	return ok, database.ApplicationError(err)
}
func (r *Repository) RevokeSession(ctx context.Context, hash []byte) error {
	_, err := r.q.RevokeSession(ctx, hash)
	return database.ApplicationError(err)
}
func (r *Repository) ChangePassword(ctx context.Context, sessionHash []byte, currentHash, newHash string) (bool, error) {
	ok, err := r.q.ChangePassword(ctx, db.ChangePasswordParams{TokenHash: sessionHash, PasswordActual: currentHash, PasswordNueva: newHash})
	return ok, database.ApplicationError(err)
}
