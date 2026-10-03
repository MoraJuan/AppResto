package database

import (
	"context"

	db "app-resto/backend/internal/database/generated"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Transactions struct{ pool *pgxpool.Pool }

func NewTransactions(pool *pgxpool.Pool) *Transactions { return &Transactions{pool: pool} }

// Within sets transaction-local RLS context before any tenant query.
// Results must not be written to clients until this method returns successfully.
func (t *Transactions) Within(ctx context.Context, userID, commerceID string, fn func(*db.Queries) error) error {
	tx, err := t.pool.Begin(ctx)
	if err != nil {
		return ApplicationError(err)
	}
	defer tx.Rollback(context.Background())
	q := db.New(tx)
	if err := q.SetContext(ctx, db.SetContextParams{UsuarioID: userID, ComercioID: commerceID}); err != nil {
		return ApplicationError(err)
	}
	if err := fn(q); err != nil {
		return err
	}
	return ApplicationError(tx.Commit(ctx))
}
