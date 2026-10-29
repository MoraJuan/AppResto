// Package orders implements tables, orders and their line items.
package orders

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
)

type Repository interface {
	organization.AuthorizationRepository
	organization.AuditRepository
	idempotency.Store
	BranchActive(context.Context, string, string) (bool, error)
	Tables(context.Context, string, string) (json.RawMessage, error)
	Table(context.Context, string, string, string) (json.RawMessage, error)
	CreateTable(context.Context, string, string, string, int, int, string, bool) (json.RawMessage, error)
	UpdateTable(context.Context, string, string, string, *int, *int, *string, *bool) (json.RawMessage, error)
	NextNumber(context.Context, string, string) (int64, error)
	CreateOrder(context.Context, string, string, string, string, int64, string, *string, *string, *string, *string) (string, error)
	Order(context.Context, string, string, string) (json.RawMessage, error)
	Orders(context.Context, string, string, *string, *string, *string) (json.RawMessage, error)
	UpdateOrder(context.Context, string, string, string, int64, organization.TextChange, organization.TextChange, organization.TextChange) error
	BumpOrder(context.Context, string, string, string, int64) error
	AddItem(context.Context, string, string, string, string, string, string, *string) (string, error)
	UpdateItem(context.Context, string, string, string, string, string, organization.TextChange) error
	AnnullItem(context.Context, string, string, string, string) error
	CancelOrder(context.Context, string, string, string, int64) error
	CancelItems(context.Context, string, string, string) error
	AuditOrder(context.Context, organization.AuditParams, string) error
}
type Transactions interface {
	Within(context.Context, string, string, func(Repository) error) error
}
type Service struct{ tx Transactions }

func New(tx Transactions) *Service { return &Service{tx} }

type Operation struct {
	repo             Repository
	actor            organization.Actor
	commerce, branch string
}

func (s *Service) Within(ctx context.Context, user, commerce, branch string, fn func(*Operation) error) error {
	for _, v := range []string{user, commerce, branch} {
		if !security.ValidID(v) {
			return invalid("Identificador inválido")
		}
	}
	user, commerce, branch = strings.ToLower(user), strings.ToLower(commerce), strings.ToLower(branch)
	return s.tx.Within(ctx, user, commerce, func(r Repository) error {
		a, e := r.Actor(ctx, organization.ActorParams{ComercioID: commerce, UsuarioID: user})
		if e != nil {
			var ae *apperror.Error
			if errors.As(e, &ae) && ae.Kind == apperror.NotFound {
				return apperror.Forbidden()
			}
			return e
		}
		active, e := r.BranchActive(ctx, commerce, branch)
		if e != nil {
			return e
		}
		if !active {
			return apperror.New(apperror.NotFound, "Sucursal no encontrada")
		}
		return fn(&Operation{r, a, commerce, branch})
	})
}
func invalid(m string) error               { return apperror.New(apperror.Invalid, m) }
func denied() error                        { return apperror.Forbidden() }
func optionalText(v *string, max int) bool { return v == nil || len(strings.TrimSpace(*v)) <= max }
func normalizeText(v *string) *string {
	if v == nil {
		return nil
	}
	s := strings.TrimSpace(*v)
	if s == "" {
		return nil
	}
	return &s
}
func normalizeChange(v organization.TextChange) organization.TextChange {
	if !v.Set {
		return v
	}
	v.Value = normalizeText(v.Value)
	return v
}
func (o *Operation) RequireTableAdmin() error {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" {
		return denied()
	}
	return nil
}
func (o *Operation) RequireOrderWrite() error {
	switch o.actor.Rol {
	case "propietario", "encargado", "cajero", "mozo":
		return nil
	}
	return denied()
}
func (o *Operation) RequireRead() error {
	switch o.actor.Rol {
	case "propietario", "encargado", "cajero", "mozo", "cocina":
		return nil
	}
	return denied()
}
func (o *Operation) Tables(ctx context.Context) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.Tables(ctx, o.commerce, o.branch)
}
func (o *Operation) CreateTable(ctx context.Context, id string, number, capacity int, state string, active bool) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || number < 1 || capacity < 1 || capacity > 1000 || state != "habilitada" && state != "limpieza" && state != "fuera_servicio" {
		return nil, invalid("Datos de mesa inválidos")
	}
	v, e := o.repo.CreateTable(ctx, o.commerce, o.branch, id, number, capacity, state, active)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "mesa.crear", "mesa", nil, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) UpdateTable(ctx context.Context, id string, number *int, capacity *int, state *string, active *bool) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || number == nil && capacity == nil && state == nil && active == nil {
		return nil, invalid("Cambio de mesa inválido")
	}
	if number != nil && *number < 1 || capacity != nil && (*capacity < 1 || *capacity > 1000) || state != nil && *state != "habilitada" && *state != "limpieza" && *state != "fuera_servicio" {
		return nil, invalid("Datos de mesa inválidos")
	}
	before, e := o.repo.Table(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	v, e := o.repo.UpdateTable(ctx, o.commerce, o.branch, id, number, capacity, state, active)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "mesa.actualizar", "mesa", before, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) ListOrders(ctx context.Context, state, channel, table *string) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.Orders(ctx, o.commerce, o.branch, state, channel, table)
}
func (o *Operation) Order(ctx context.Context, id string) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, invalid("pedido_id inválido")
	}
	return o.repo.Order(ctx, o.commerce, o.branch, id)
}
func (o *Operation) CreateOrder(ctx context.Context, id, channel string, table *string, name, phone, notes *string) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || channel != "salon" && channel != "mostrador" && channel != "retiro" || table != nil && !security.ValidID(*table) || channel == "salon" && table == nil || channel != "salon" && table != nil {
		return nil, invalid("Canal o mesa inválidos")
	}
	if !optionalText(name, 120) || !optionalText(phone, 40) || !optionalText(notes, 1000) {
		return nil, invalid("Contacto u observaciones exceden el límite permitido")
	}
	name, phone, notes = normalizeText(name), normalizeText(phone), normalizeText(notes)
	n, e := o.repo.NextNumber(ctx, o.commerce, o.branch)
	if e != nil {
		return nil, e
	}
	order, e := o.repo.CreateOrder(ctx, o.commerce, o.branch, id, o.actor.ID, n, channel, table, name, phone, notes)
	if e != nil {
		return nil, e
	}
	v, e := o.repo.Order(ctx, o.commerce, o.branch, order)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, order, "pedido.crear", "pedido", nil, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) UpdateOrder(ctx context.Context, id string, version int64, name, phone, notes organization.TextChange) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || version < 1 || !name.Set && !phone.Set && !notes.Set || name.Set && !optionalText(name.Value, 120) || phone.Set && !optionalText(phone.Value, 40) || notes.Set && !optionalText(notes.Value, 1000) {
		return nil, invalid("Cambio o versión inválidos")
	}
	name, phone, notes = normalizeChange(name), normalizeChange(phone), normalizeChange(notes)
	before, e := o.repo.Order(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.repo.UpdateOrder(ctx, o.commerce, o.branch, id, version, name, phone, notes); e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "pedido.actualizar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}

var decimalPattern = regexp.MustCompile(`^(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{1,6})?$`)

func validQty(q string) bool { return decimalPattern.MatchString(q) && strings.Trim(q, "0.") != "" }
func (o *Operation) AddItem(ctx context.Context, pedido, id, variant, quantity string, version int64, notes *string) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || !security.ValidID(id) || !security.ValidID(variant) || !validQty(quantity) || version < 1 {
		return nil, invalid("Ítem, cantidad o versión inválidos")
	}
	if !optionalText(notes, 500) {
		return nil, invalid("Observaciones exceden el límite permitido")
	}
	notes = normalizeText(notes)
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.bump(ctx, pedido, version); e != nil {
		return nil, e
	}
	item, e := o.repo.AddItem(ctx, o.commerce, o.branch, pedido, id, variant, quantity, notes)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, item, "pedido.item.agregar", "item_pedido", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) bump(ctx context.Context, id string, v int64) error {
	if v < 1 {
		return invalid("version_esperada inválida")
	}
	return o.repo.BumpOrder(ctx, o.commerce, o.branch, id, v)
}
func (o *Operation) UpdateItem(ctx context.Context, pedido, item string, version int64, quantity string, notes organization.TextChange) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || !security.ValidID(item) || version < 1 || !validQty(quantity) {
		return nil, invalid("Ítem, versión o cantidad inválidos")
	}
	if notes.Set && !optionalText(notes.Value, 500) {
		return nil, invalid("Observaciones exceden el límite permitido")
	}
	notes = normalizeChange(notes)
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.bump(ctx, pedido, version); e != nil {
		return nil, e
	}
	if e = o.repo.UpdateItem(ctx, o.commerce, o.branch, pedido, item, quantity, notes); e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, item, "pedido.item.actualizar", "item_pedido", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) VoidItem(ctx context.Context, pedido, item string, version int64, reason string) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || !security.ValidID(item) || version < 1 || len(strings.TrimSpace(reason)) == 0 || len(reason) > 500 {
		return nil, invalid("motivo o versión inválidos")
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.bump(ctx, pedido, version); e != nil {
		return nil, e
	}
	if e = o.repo.AnnullItem(ctx, o.commerce, o.branch, pedido, item); e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, item, "pedido.item.anular", "item_pedido", before, after, reason); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) CancelOrder(ctx context.Context, id string, version int64, reason string) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || version < 1 || len(strings.TrimSpace(reason)) == 0 || len(reason) > 500 {
		return nil, invalid("motivo o versión inválidos")
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.repo.CancelOrder(ctx, o.commerce, o.branch, id, version); e != nil {
		return nil, e
	}
	if e = o.repo.CancelItems(ctx, o.commerce, o.branch, id); e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "pedido.cancelar", "pedido", before, after, reason); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) Idempotent(ctx context.Context, k idempotency.Key, action func() (any, int, error)) (any, int, error) {
	st, ok := o.repo.(idempotency.Store)
	if !ok {
		return nil, 0, errors.New("idempotency store unavailable")
	}
	k.Commerce = o.commerce
	k.Actor = o.actor.ID
	return idempotency.Execute(ctx, st, k, action)
}
func (o *Operation) audit(ctx context.Context, id, action, entity string, before, after []byte, reason string) error {
	aid, e := security.NewID()
	if e != nil {
		return e
	}
	return o.repo.AuditOrder(ctx, organization.AuditParams{ID: aid, ComercioID: o.commerce, SucursalID: o.branch, ActorID: o.actor.ID, Accion: action, Entidad: entity, EntidadID: id, Antes: before, Despues: after}, reason)
}
