package postgres

import (
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/organization"
	"context"
)

type Transactions struct{ db *database.Transactions }

func NewTransactions(db *database.Transactions) *Transactions { return &Transactions{db: db} }
func (t *Transactions) Within(ctx context.Context, userID, commerceID string, fn func(organization.Repository) error) error {
	return t.db.Within(ctx, userID, commerceID, func(q *db.Queries) error { return fn(&Repository{q: q}) })
}

var _ organization.Transactions = (*Transactions)(nil)
