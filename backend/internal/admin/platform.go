package admin

import (
	"app-resto/backend/internal/security"
	"context"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
)

func CreatePlatform(ctx context.Context, pool *pgxpool.Pool, name, email string, read PasswordReader) (string, error) {
	email, err := security.Email(email)
	if err != nil || !security.Name(name) {
		return "", errors.New("datos invalidos")
	}
	password, err := read()
	if err != nil {
		return "", err
	}
	hash, err := security.HashPassword(password)
	if err != nil {
		return "", err
	}
	id, err := security.NewID()
	if err != nil {
		return "", err
	}
	_, err = pool.Exec(ctx, "INSERT INTO administrador_plataforma(id,nombre,email,password_hash) VALUES($1,$2,$3,$4)", id, name, email, hash)
	return id, err
}
