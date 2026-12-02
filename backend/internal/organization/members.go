package organization

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/security"
)

func (o *Operation) CreateMiembro(ctx context.Context, req CreateMember) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	q, sc := o.repo, o.scope
	email, err := security.Email(req.Email)
	if err != nil {
		return nil, invalid("Email inválido")
	}
	if !employeeRole(req.Rol) {
		return nil, invalid("Rol de empleado inválido")
	}
	if (req.Nombre == nil) != (req.Password == nil) || (req.Nombre != nil && !security.Name(strings.TrimSpace(*req.Nombre))) {
		return nil, invalid("El usuario nuevo requiere nombre y contraseña")
	}
	var hash *string
	if req.Password != nil {
		if !security.PasswordValid(*req.Password) {
			return nil, invalid("La contraseña requiere al menos 12 caracteres y hasta 256 bytes")
		}
		hashed, err := o.passwords.Hash(ctx, *req.Password)
		if err != nil {
			return nil, err
		}
		hash = &hashed
	}
	uid, err := security.NewID()
	if err != nil {
		return nil, err
	}
	resolved, err := q.ResolveUsuario(ctx, ResolveUsuarioParams{ID: uid, Nombre: trimOptional(req.Nombre), Email: email, PasswordHash: hash})
	if err != nil {
		return nil, err
	}
	var u ResolvedUser
	if err := json.Unmarshal(resolved, &u); err != nil {
		return nil, err
	}
	if u.Estado != "activo" {
		return nil, invalid("El usuario está inactivo")
	}
	uid = u.ID
	if !security.ValidID(uid) {
		return nil, invalid("UUID inválido")
	}
	id, err := security.NewID()
	if err != nil {
		return nil, err
	}
	after, err := q.CreateMiembro(ctx, CreateMiembroParams{ID: id, ComercioID: sc.CommerceID, UsuarioID: uid, Rol: req.Rol})
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, q, sc, "miembro.crear", "miembro_comercio", id, "", nil, after); err != nil {
		return nil, err
	}
	return raw(after), nil
}
// ResetMiembroPassword lets the owner set a temporary password for an employee.
// The employee must change it on next login and loses every open session.
// Identities are global, so accounts that also work in another commerce (or own
// one) are refused: only their holder can change that password.
func (o *Operation) ResetMiembroPassword(ctx context.Context, id, password string) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	if !security.ValidID(id) {
		return nil, invalid("miembro_id inválido")
	}
	if !security.PasswordValid(password) {
		return nil, invalid("La contraseña requiere al menos 12 caracteres y hasta 256 bytes")
	}
	hash, err := o.passwords.Hash(ctx, password)
	if err != nil {
		return nil, err
	}
	after, err := o.repo.ResetMiembroPassword(ctx, id, hash)
	var ae *apperror.Error
	if errors.As(err, &ae) && ae.Kind == apperror.Denied {
		return nil, apperror.New(apperror.Denied, "Solo podés restablecer la contraseña de empleados que trabajan únicamente en este comercio")
	}
	if err != nil {
		return nil, err
	}
	if len(after) == 0 || string(after) == "null" {
		return nil, apperror.New(apperror.NotFound, "Recurso no encontrado")
	}
	if err := audit(ctx, o.repo, o.scope, "miembro.restablecer_password", "miembro_comercio", id, "", nil, after); err != nil {
		return nil, err
	}
	return raw(after), nil
}
func (o *Operation) PatchMiembro(ctx context.Context, id string, req PatchMember) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	q, sc := o.repo, o.scope
	if !security.ValidID(id) {
		return nil, invalid("miembro_id inválido")
	}
	if req.Rol == nil && req.Activo == nil {
		return nil, invalid("No hay cambios")
	}
	if req.Rol != nil && !employeeRole(*req.Rol) {
		return nil, invalid("Rol de empleado inválido")
	}
	before, err := q.GetMiembro(ctx, GetMiembroParams{ComercioID: sc.CommerceID, ID: id})
	if err != nil {
		return nil, err
	}
	var m Miembro
	if err := json.Unmarshal(before, &m); err != nil {
		return nil, err
	}
	if m.Rol == "propietario" {
		return nil, denied()
	}
	if req.Rol != nil {
		m.Rol = *req.Rol
	}
	if req.Activo != nil {
		m.Activo = *req.Activo
	}
	after, err := q.UpdateMiembro(ctx, UpdateMiembroParams{ID: id, ComercioID: sc.CommerceID, Rol: m.Rol, Activo: m.Activo})
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, q, sc, "miembro.actualizar", "miembro_comercio", id, "", before, after); err != nil {
		return nil, err
	}
	return raw(after), nil
}
