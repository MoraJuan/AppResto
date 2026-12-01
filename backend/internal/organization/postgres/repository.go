// Package postgres implements transaction-scoped organization persistence.
package postgres

import (
	"context"

	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5/pgtype"
)

type Repository struct{ q *db.Queries }

func NewRepository(q *db.Queries) *Repository { return &Repository{q: q} }

var _ organization.Repository = (*Repository)(nil)

// identifiers converts optional and required UUID fields at the driver boundary.
// Empty optional IDs (such as an audit branch) retain SQL NULL semantics.
func identifiers(values ...string) ([]pgtype.UUID, error) {
	result := make([]pgtype.UUID, len(values))
	for i, value := range values {
		if value == "" {
			continue
		}
		id, err := security.ID(value)
		if err != nil {
			return nil, err
		}
		result[i] = id
	}
	return result, nil
}

func (r *Repository) Actor(ctx context.Context, in organization.ActorParams) (organization.Actor, error) {
	ids, err := identifiers(in.ComercioID, in.UsuarioID)
	if err != nil {
		return organization.Actor{}, err
	}
	out, err := r.q.Actor(ctx, db.ActorParams{ComercioID: ids[0], UsuarioID: ids[1]})
	if err != nil {
		return organization.Actor{}, database.ApplicationError(err)
	}
	return organization.Actor{ID: security.String(out.ID), Rol: out.Rol}, nil
}

func (r *Repository) Audit(ctx context.Context, in organization.AuditParams) error {
	ids, err := identifiers(in.ID, in.ComercioID, in.SucursalID, in.ActorID, in.EntidadID)
	if err != nil {
		return err
	}
	return database.ApplicationError(r.q.Audit(ctx, db.AuditParams{ID: ids[0], ComercioID: ids[1], SucursalID: ids[2], ActorID: ids[3], Accion: in.Accion, Entidad: in.Entidad, EntidadID: ids[4], Antes: in.Antes, Despues: in.Despues}))
}

func (r *Repository) CreateMiembro(ctx context.Context, in organization.CreateMiembroParams) ([]byte, error) {
	ids, err := identifiers(in.ID, in.ComercioID, in.UsuarioID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.CreateMiembro(ctx, db.CreateMiembroParams{ID: ids[0], ComercioID: ids[1], UsuarioID: ids[2], Rol: in.Rol})
	return out, database.ApplicationError(err)
}

func (r *Repository) CreateSucursal(ctx context.Context, in organization.CreateSucursalParams) ([]byte, error) {
	ids, err := identifiers(in.ID, in.ComercioID)
	if err != nil {
		return nil, err
	}
	clock, err := security.Clock(in.CorteDiaOperativo)
	if err != nil {
		return nil, err
	}
	out, err := r.q.CreateSucursal(ctx, db.CreateSucursalParams{ID: ids[0], ComercioID: ids[1], Nombre: in.Nombre, Direccion: security.Text(in.Direccion), ZonaHoraria: in.ZonaHoraria, CorteDiaOperativo: clock})
	return out, database.ApplicationError(err)
}

func (r *Repository) GetMiembro(ctx context.Context, in organization.GetMiembroParams) ([]byte, error) {
	ids, err := identifiers(in.ComercioID, in.ID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.GetMiembro(ctx, db.GetMiembroParams{ComercioID: ids[0], ID: ids[1]})
	return out, database.ApplicationError(err)
}

func (r *Repository) GetSucursal(ctx context.Context, in organization.GetSucursalParams) ([]byte, error) {
	ids, err := identifiers(in.ComercioID, in.ID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.GetSucursal(ctx, db.GetSucursalParams{ComercioID: ids[0], ID: ids[1]})
	return out, database.ApplicationError(err)
}

func (r *Repository) ResolveUsuario(ctx context.Context, in organization.ResolveUsuarioParams) ([]byte, error) {
	ids, err := identifiers(in.ID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.ResolveUsuario(ctx, db.ResolveUsuarioParams{ID: ids[0], Nombre: security.Text(in.Nombre), Email: in.Email, PasswordHash: security.Text(in.PasswordHash)})
	return out, database.ApplicationError(err)
}

func (r *Repository) ResetMiembroPassword(ctx context.Context, memberID, passwordHash string) ([]byte, error) {
	id, err := security.ID(memberID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.ResetMiembroPassword(ctx, db.ResetMiembroPasswordParams{ID: id, PasswordHash: passwordHash})
	return out, database.ApplicationError(err)
}

func (r *Repository) UpdateComercio(ctx context.Context, in organization.UpdateComercioParams) ([]byte, error) {
	ids, err := identifiers(in.ID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.UpdateComercio(ctx, db.UpdateComercioParams{Nombre: in.Nombre, RazonSocial: security.Text(in.RazonSocial), Cuit: security.Text(in.Cuit), ID: ids[0]})
	return out, database.ApplicationError(err)
}

func (r *Repository) UpdateMiembro(ctx context.Context, in organization.UpdateMiembroParams) ([]byte, error) {
	ids, err := identifiers(in.ComercioID, in.ID)
	if err != nil {
		return nil, err
	}
	out, err := r.q.UpdateMiembro(ctx, db.UpdateMiembroParams{Rol: in.Rol, Activo: in.Activo, ComercioID: ids[0], ID: ids[1]})
	return out, database.ApplicationError(err)
}

func (r *Repository) UpdateSucursal(ctx context.Context, in organization.UpdateSucursalParams) ([]byte, error) {
	ids, err := identifiers(in.ComercioID, in.ID)
	if err != nil {
		return nil, err
	}
	clock, err := security.Clock(in.CorteDiaOperativo)
	if err != nil {
		return nil, err
	}
	out, err := r.q.UpdateSucursal(ctx, db.UpdateSucursalParams{Nombre: in.Nombre, Direccion: security.Text(in.Direccion), ZonaHoraria: in.ZonaHoraria, CorteDiaOperativo: clock, Activo: in.Activo, ComercioID: ids[0], ID: ids[1]})
	return out, database.ApplicationError(err)
}

func (r *Repository) GetComercio(ctx context.Context, value string) ([]byte, error) {
	id, err := security.ID(value)
	if err != nil {
		return nil, err
	}
	out, err := r.q.GetComercio(ctx, id)
	return out, database.ApplicationError(err)
}

func (r *Repository) LockComercio(ctx context.Context, value string) ([]byte, error) {
	id, err := security.ID(value)
	if err != nil {
		return nil, err
	}
	out, err := r.q.LockComercio(ctx, id)
	return out, database.ApplicationError(err)
}

func (r *Repository) ListMiembros(ctx context.Context, value string) ([]byte, error) {
	id, err := security.ID(value)
	if err != nil {
		return nil, err
	}
	out, err := r.q.ListMiembros(ctx, id)
	return out, database.ApplicationError(err)
}

func (r *Repository) ListSucursales(ctx context.Context, value string) ([]byte, error) {
	id, err := security.ID(value)
	if err != nil {
		return nil, err
	}
	out, err := r.q.ListSucursales(ctx, id)
	return out, database.ApplicationError(err)
}

func (r *Repository) ListComercios(ctx context.Context) ([]byte, error) {
	out, err := r.q.ListComercios(ctx)
	return out, database.ApplicationError(err)
}
