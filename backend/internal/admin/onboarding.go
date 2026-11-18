package admin

import (
	"app-resto/backend/internal/organization"
	"context"
	"errors"

	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Input = organization.OnboardingInput
type Result struct {
	ComercioID string `json:"comercio_id"`
	SucursalID string `json:"sucursal_id"`
	UsuarioID  string `json:"usuario_id"`
	MiembroID  string `json:"miembro_id"`
}
type PasswordReader func() (string, error)

func Alta(ctx context.Context, pool *pgxpool.Pool, in Input, password PasswordReader) (Result, error) {
	var result Result
	in, err := organization.NormalizeOnboarding(in)
	if err != nil {
		return result, err
	}
	email := in.Email
	clock, _ := security.Clock(in.Corte)
	tx, err := pool.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(context.Background())
	q := db.New(tx)
	if err := q.AdminLockEmail(ctx, email); err != nil {
		return result, err
	}
	existing, err := q.AdminUsuario(ctx, email)
	uid := existing.ID
	if errors.Is(err, pgx.ErrNoRows) {
		if !security.Name(in.Nombre) {
			return result, errors.New("el nuevo propietario requiere nombre")
		}
		plaintext, readErr := password()
		if readErr != nil {
			return result, readErr
		}
		hash, hashErr := security.HashPassword(plaintext)
		if hashErr != nil {
			return result, hashErr
		}
		uid, err = security.UUID()
		if err != nil {
			return result, err
		}
		if err := q.AdminCreateUsuario(ctx, db.AdminCreateUsuarioParams{ID: uid, Nombre: in.Nombre, Email: email, PasswordHash: hash}); err != nil {
			return result, err
		}
	} else if err != nil {
		return result, err
	} else if existing.Estado != "activo" {
		return result, errors.New("usuario inactivo")
	}
	cid, err := security.UUID()
	if err != nil {
		return result, err
	}
	bid, err := security.UUID()
	if err != nil {
		return result, err
	}
	mid, err := security.UUID()
	if err != nil {
		return result, err
	}
	trade, err := q.AdminCreateComercio(ctx, db.AdminCreateComercioParams{ID: cid, Nombre: in.Comercio, Slug: in.Slug, Moneda: in.Moneda})
	if err != nil {
		return result, err
	}
	branch, err := q.CreateSucursal(ctx, db.CreateSucursalParams{ID: bid, ComercioID: cid, Nombre: in.Sucursal, ZonaHoraria: in.ZonaHoraria, CorteDiaOperativo: clock})
	if err != nil {
		return result, err
	}
	member, err := q.CreateMiembro(ctx, db.CreateMiembroParams{ID: mid, ComercioID: cid, UsuarioID: uid, Rol: "propietario"})
	if err != nil {
		return result, err
	}
	for _, entry := range []struct {
		action, entity string
		id, branch     pgtype.UUID
		data           []byte
	}{
		{"comercio.crear", "comercio", cid, pgtype.UUID{}, trade},
		{"sucursal.crear", "sucursal", bid, bid, branch},
		{"miembro.crear", "miembro_comercio", mid, pgtype.UUID{}, member},
	} {
		aid, err := security.UUID()
		if err != nil {
			return result, err
		}
		if err := q.Audit(ctx, db.AuditParams{ID: aid, ComercioID: cid, SucursalID: entry.branch, ActorID: mid, Accion: entry.action, Entidad: entry.entity, EntidadID: entry.id, Despues: entry.data}); err != nil {
			return result, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return result, err
	}
	result = Result{ComercioID: security.String(cid), SucursalID: security.String(bid), UsuarioID: security.String(uid), MiembroID: security.String(mid)}
	return result, nil
}
