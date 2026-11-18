// Package bootstrap is the application's composition root.
package bootstrap

import (
	"log/slog"
	"net/http"

	"app-resto/backend/internal/auth"
	authpg "app-resto/backend/internal/auth/postgres"
	"app-resto/backend/internal/catalog"
	catalogpg "app-resto/backend/internal/catalog/postgres"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/database"
	"app-resto/backend/internal/httpapi"
	"app-resto/backend/internal/inventory"
	inventorypg "app-resto/backend/internal/inventory/postgres"
	"app-resto/backend/internal/orders"
	orderspg "app-resto/backend/internal/orders/postgres"
	"app-resto/backend/internal/organization"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/parties"
	partiespg "app-resto/backend/internal/parties/postgres"
	"app-resto/backend/internal/platform"
	platformpg "app-resto/backend/internal/platform/postgres"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Business crea y configura los componentes del negocio.
func Business(pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) (http.Handler, error) {
	passwords := security.NewPasswords()
	authentication, err := auth.New(authpg.New(pool), passwords, cfg.SessionTTL)

	if err != nil {
		return nil, err
	}

	transactions := orgpg.NewTransactions(database.NewTransactions(pool))
	org := organization.New(transactions, passwords)
	platformRepo := platformpg.New(pool)
	platformAuth, err := auth.New(platformRepo, passwords, cfg.SessionTTL)

	if err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	mux.Handle("/api/v1/plataforma/", httpapi.Platform(platformAuth, platform.New(platformRepo, passwords), cfg, logger))
	mux.Handle("/", httpapi.Business(authentication, org, cfg, logger, catalog.New(catalogpg.NewTransactions(database.NewTransactions(pool))), orders.New(orderspg.NewTransactions(database.NewTransactions(pool))), inventory.New(inventorypg.NewTransactions(database.NewTransactions(pool))), parties.New(partiespg.NewTransactions(database.NewTransactions(pool)))))
	return mux, nil
}
