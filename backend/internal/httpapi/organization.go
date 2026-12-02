package httpapi

import (
	"context"
	"net/http"

	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
)

func (s *business) sessionInfo(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	data, err := o.ListComercios(ctx)
	return map[string]any{"usuario": sc.user.User, "comercios": data, "csrf_token": security.CSRF(sc.token)}, 200, err
}
func (s *business) comercios(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	data, err := o.ListComercios(ctx)
	return data, 200, err
}
func (s *business) comercio(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	data, err := o.Comercio(ctx)
	return data, 200, err
}
func (s *business) sucursales(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	data, err := o.Sucursales(ctx)
	return data, 200, err
}
func (s *business) miembros(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	data, err := o.Miembros(ctx)
	return data, 200, err
}
func (s *business) patchComercio(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var req tradePatch
	if err := decode(w, r, &req); err != nil {
		return nil, 0, err
	}
	razon, err := textChange(req.RazonSocial)
	if err != nil {
		return nil, 0, err
	}
	cuit, err := textChange(req.CUIT)
	if err != nil {
		return nil, 0, err
	}
	data, err := o.PatchComercio(ctx, organization.PatchCommerce{Nombre: req.Nombre, RazonSocial: razon, CUIT: cuit})
	return data, 200, err
}
func (s *business) createSucursal(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var req branchRequest
	if err := decode(w, r, &req); err != nil {
		return nil, 0, err
	}
	data, err := o.CreateSucursal(ctx, organization.CreateBranch{Nombre: req.Nombre, Direccion: req.Direccion, ZonaHoraria: req.ZonaHoraria, Corte: req.Corte})
	return data, 201, err
}
func (s *business) patchSucursal(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	id := r.PathValue("sucursal_id")
	if !security.ValidID(id) {
		return nil, 0, invalid("sucursal_id inválido")
	}
	var req branchPatch
	if err := decode(w, r, &req); err != nil {
		return nil, 0, err
	}
	direccion, err := textChange(req.Direccion)
	if err != nil {
		return nil, 0, err
	}
	data, err := o.PatchSucursal(ctx, id, organization.PatchBranch{Nombre: req.Nombre, Direccion: direccion, ZonaHoraria: req.ZonaHoraria, Corte: req.Corte, Activo: req.Activo})
	return data, 200, err
}
func (s *business) createMiembro(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var req memberRequest
	if err := decode(w, r, &req); err != nil {
		return nil, 0, err
	}
	data, err := o.CreateMiembro(ctx, organization.CreateMember{Email: req.Email, Nombre: req.Nombre, Password: req.Password, Rol: req.Rol})
	return data, 201, err
}
func (s *business) resetMiembroPassword(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	id := r.PathValue("miembro_id")
	if !security.ValidID(id) {
		return nil, 0, invalid("miembro_id inválido")
	}
	var req passwordResetRequest
	if err := decode(w, r, &req); err != nil {
		return nil, 0, err
	}
	data, err := o.ResetMiembroPassword(ctx, id, req.Password)
	return data, 200, err
}
func (s *business) patchMiembro(ctx context.Context, o *organization.Operation, sc scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	id := r.PathValue("miembro_id")
	if !security.ValidID(id) {
		return nil, 0, invalid("miembro_id inválido")
	}
	var req memberPatch
	if err := decode(w, r, &req); err != nil {
		return nil, 0, err
	}
	data, err := o.PatchMiembro(ctx, id, organization.PatchMember{Rol: req.Rol, Activo: req.Activo})
	return data, 200, err
}
