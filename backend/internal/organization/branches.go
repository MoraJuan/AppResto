package organization

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	"app-resto/backend/internal/security"
)

func branchValid(c Sucursal) (string, error) {
	_, err := security.Clock(c.Corte)
	if err != nil || !security.Name(c.Nombre) || !security.Zone(c.ZonaHoraria) || (c.Direccion != nil && utf8.RuneCountInString(*c.Direccion) > 300) {
		return c.Corte, invalid("Datos de sucursal inválidos")
	}
	return c.Corte, nil
}
func (o *Operation) CreateSucursal(ctx context.Context, req CreateBranch) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	q, sc := o.repo, o.scope
	if req.ZonaHoraria == "" {
		req.ZonaHoraria = "America/Argentina/Buenos_Aires"
	}
	if req.Corte == "" {
		req.Corte = "00:00"
	}
	c := Sucursal{Nombre: strings.TrimSpace(req.Nombre), Direccion: trimOptional(req.Direccion), ZonaHoraria: req.ZonaHoraria, Corte: req.Corte}
	clock, err := branchValid(c)
	if err != nil {
		return nil, err
	}
	id, err := security.NewID()
	if err != nil {
		return nil, err
	}
	after, err := q.CreateSucursal(ctx, CreateSucursalParams{ID: id, ComercioID: sc.CommerceID, Nombre: c.Nombre, Direccion: c.Direccion, ZonaHoraria: c.ZonaHoraria, CorteDiaOperativo: clock})
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, q, sc, "sucursal.crear", "sucursal", id, id, nil, after); err != nil {
		return nil, err
	}
	return raw(after), nil
}
func (o *Operation) PatchSucursal(ctx context.Context, id string, req PatchBranch) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	q, sc := o.repo, o.scope
	if !security.ValidID(id) {
		return nil, invalid("sucursal_id inválido")
	}
	if req.Nombre == nil && !req.Direccion.Set && req.ZonaHoraria == nil && req.Corte == nil && req.Activo == nil {
		return nil, invalid("No hay cambios")
	}
	before, err := q.GetSucursal(ctx, GetSucursalParams{ComercioID: sc.CommerceID, ID: id})
	if err != nil {
		return nil, err
	}
	var c Sucursal
	if err := json.Unmarshal(before, &c); err != nil {
		return nil, err
	}
	if req.Nombre != nil {
		c.Nombre = strings.TrimSpace(*req.Nombre)
	}
	if req.ZonaHoraria != nil {
		c.ZonaHoraria = *req.ZonaHoraria
	}
	if req.Corte != nil {
		c.Corte = *req.Corte
	}
	if req.Activo != nil {
		c.Activo = *req.Activo
	}
	c.Direccion = optional(req.Direccion, c.Direccion)
	clock, err := branchValid(c)
	if err != nil {
		return nil, err
	}
	after, err := q.UpdateSucursal(ctx, UpdateSucursalParams{ID: id, ComercioID: sc.CommerceID, Nombre: c.Nombre, Direccion: c.Direccion, ZonaHoraria: c.ZonaHoraria, CorteDiaOperativo: clock, Activo: c.Activo})
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, q, sc, "sucursal.actualizar", "sucursal", id, id, before, after); err != nil {
		return nil, err
	}
	return raw(after), nil
}
