package admin

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"
)

func Provision(ctx context.Context, pool *pgxpool.Pool, password string) error {
	if len(password) < 12 {
		return errors.New("APP_DB_PASSWORD requires at least 12 bytes")
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_resto_app')").Scan(&exists); err != nil {
		return err
	}
	var sql string
	action := "CREATE ROLE"
	if exists {
		action = "ALTER ROLE"
	}
	if err := tx.QueryRow(ctx, "SELECT format($1::text,$2::text)", action+" app_resto_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L", password).Scan(&sql); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, sql); err != nil {
		return errors.New("could not provision application role")
	}
	var memberships int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='app_resto_app')").Scan(&memberships); err != nil {
		return err
	}
	if memberships != 0 {
		return errors.New("application role must not belong to other database roles")
	}
	return tx.Commit(ctx)
}
