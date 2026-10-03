// Package bootstrap is the application's composition root.
package bootstrap

import (
	"log/slog"
	"net/http"

	"app-resto/backend/internal/auth"
	authpg "app-resto/backend/internal/auth/postgres"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/database"
	"app-resto/backend/internal/httpapi"
	"app-resto/backend/internal/organization"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5/pgxpool"
)

func Business(pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) (http.Handler, error) {
	passwords := security.NewPasswords()
	authentication, err := auth.New(authpg.New(pool), passwords, cfg.SessionTTL)
	if err != nil {
		return nil, err
	}
	transactions := orgpg.NewTransactions(database.NewTransactions(pool))
	org := organization.New(transactions, passwords)
	return httpapi.Business(authentication, org, cfg, logger), nil
}
