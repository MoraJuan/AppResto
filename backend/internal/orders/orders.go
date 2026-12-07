// Package orders implements tables, orders and their line items.
package orders

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/money"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
)

type Repository interface {
	organization.AuthorizationRepository
	organization.AuditRepository
	idempotency.Store
	ExpenseRepository
	BranchActive(context.Context, string, string) (bool, error)
	Tables(context.Context, string, string) (json.RawMessage, error)
	Salons(context.Context, string, string) (json.RawMessage, error)
	CreateSalon(context.Context, string, string, string, string, int) (json.RawMessage, error)
	UpdateSalon(context.Context, string, string, string, *string, *int, *bool) (json.RawMessage, error)
	SaveLayout(context.Context, string, string, string, int64, []byte) (int64, error)
	SaveDraft(context.Context, string, string, string, string, int64, []byte) (int64, error)
	ValidateDraftPrices(context.Context, string, string, string) (bool, error)
	ConfirmRound(context.Context, string, string, string, string, int64) (json.RawMessage, error)
	RequestAccount(context.Context, string, string, string, int64) (int64, error)
	KitchenCommands(context.Context, string, string, *string, *string) (json.RawMessage, error)
	UpdateKitchenState(context.Context, string, string, string, string, int64, string) (int64, error)
	KitchenOrderID(context.Context, string, string, string) (string, error)
	CurrentCash(context.Context, string, string) (json.RawMessage, error)
	CashBoxes(context.Context, string, string) (json.RawMessage, error)
	OpenCash(context.Context, string, string, string, string, string, *string) (json.RawMessage, error)
	CloseCash(context.Context, string, string, string, string, string, int64) (int64, error)
	RegisterCashMovement(context.Context, string, string, string, string, string, string, string, string, string, int64) (json.RawMessage, error)
	ConfirmAccount(context.Context, string, string, string, string, int64) (json.RawMessage, error)
	CreateAccount(context.Context, string, string, string, string, int64, *string, *int) (json.RawMessage, error)
	SaveAssignments(context.Context, string, string, string, string, int64, []byte) (json.RawMessage, error)
	ConfirmAccountByID(context.Context, string, string, string, string, int64) (json.RawMessage, error)
	TransferConsumption(context.Context, string, string, string, string, string, string, string, string, string, int64, int64, []byte) (json.RawMessage, error)
	AccountSummary(context.Context, string, string, string, string) (json.RawMessage, error)
	ProcessPayments(context.Context, string, string, string, string, string, int64, []byte, bool) (json.RawMessage, error)
	// PaymentMediumClass returns the class of an active payment medium of the
	// commerce, by id or else by code, or "" when there is none.
	PaymentMediumClass(context.Context, string, string, string) (string, error)
	// RefundPayment records a refund of an original payment and its negative
	// cash movement in the branch's open cash session.
	RefundPayment(context.Context, string, string, string, string, string, string, string, string) (json.RawMessage, error)
	Table(context.Context, string, string, string) (json.RawMessage, error)
	CreateTable(context.Context, string, string, string, int, int, string, bool, *string, *string, int, int, int, int) (json.RawMessage, error)
	UpdateTable(context.Context, string, string, string, *int, *int, *string, *bool, *string, *string, *int, *int, *int, *int) (json.RawMessage, error)
	NextNumber(context.Context, string, string) (int64, error)
	CreateOrder(context.Context, string, string, string, string, int64, string, *string, *string, *string, *string, int, *string) (string, error)
	Order(context.Context, string, string, string) (json.RawMessage, error)
	Orders(context.Context, string, string, *string, *string, *string) (json.RawMessage, error)
	Sales(context.Context, string, string, ReadFilter) (json.RawMessage, error)
	SaleParts(context.Context, string, string, string) (json.RawMessage, error)
	Payments(context.Context, string, string, ReadFilter) (json.RawMessage, error)
	Payment(context.Context, string, string, string) (json.RawMessage, error)
	CashSessions(context.Context, string, string, ReadFilter) (json.RawMessage, error)
	CashSession(context.Context, string, string, string, ReadFilter) (json.RawMessage, error)
	UpdateOrder(context.Context, string, string, string, int64, organization.TextChange, organization.TextChange, organization.TextChange, *int, bool, *string) error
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
func jsonFieldTrue(raw json.RawMessage, key string) (bool, bool) {
	var v map[string]any
	if json.Unmarshal(raw, &v) != nil {
		return false, false
	}
	b, ok := v[key].(bool)
	return b, ok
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
func (o *Operation) RequireCashier() error {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" && o.actor.Rol != "cajero" {
		return denied()
	}
	return nil
}
func (o *Operation) Tables(ctx context.Context) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.Tables(ctx, o.commerce, o.branch)
}
func (o *Operation) Salons(ctx context.Context) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.Salons(ctx, o.commerce, o.branch)
}
func (o *Operation) CreateSalon(ctx context.Context, id, name string, order int) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	name = strings.TrimSpace(name)
	if !security.ValidID(id) || len(name) < 1 || len(name) > 120 || order < 0 || order > 100000 {
		return nil, invalid("Datos de salón inválidos")
	}
	v, e := o.repo.CreateSalon(ctx, o.commerce, o.branch, id, name, order)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "salon.crear", "salon", nil, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) UpdateSalon(ctx context.Context, id string, name *string, order *int, active *bool) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || name == nil && order == nil && active == nil {
		return nil, invalid("Cambio de salón inválido")
	}
	if name != nil {
		*name = strings.TrimSpace(*name)
		if len(*name) < 1 || len(*name) > 120 {
			return nil, invalid("Nombre de salón inválido")
		}
	}
	if order != nil && (*order < 0 || *order > 100000) {
		return nil, invalid("Orden de salón inválido")
	}
	before, e := o.repo.Salons(ctx, o.commerce, o.branch)
	if e != nil {
		return nil, e
	}
	v, e := o.repo.UpdateSalon(ctx, o.commerce, o.branch, id, name, order, active)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "salon.actualizar", "salon", before, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}

type LayoutTable struct {
	ID string `json:"id"`
	X  int    `json:"x"`
	Y  int    `json:"y"`
}
type DraftItem struct {
	ID        string  `json:"id"`
	VariantID string  `json:"variante_id"`
	Quantity  string  `json:"cantidad"`
	Notes     *string `json:"observaciones,omitempty"`
}

func (o *Operation) SaveDraft(ctx context.Context, pedido string, version int64, items []DraftItem) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || version < 1 || len(items) > 500 {
		return nil, invalid("Borrador inválido")
	}
	seen := map[string]bool{}
	for i := range items {
		if !security.ValidID(items[i].ID) || !security.ValidID(items[i].VariantID) || !validQty(items[i].Quantity) || seen[items[i].ID] || !optionalText(items[i].Notes, 500) {
			return nil, invalid("Ítem de borrador inválido")
		}
		seen[items[i].ID] = true
		items[i].Notes = normalizeText(items[i].Notes)
	}
	body, e := json.Marshal(items)
	if e != nil {
		return nil, e
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	// GuardarBorrador reports zero rows both for unavailable products and for a
	// stale/closed order; resolve the latter here so it is a conflict, not invalid input.
	var current struct {
		State   string `json:"estado"`
		Version int64  `json:"version"`
	}
	if e = json.Unmarshal(before, &current); e != nil {
		return nil, e
	}
	if current.State != "abierto" || current.Version != version {
		return nil, apperror.New(apperror.Conflict, "El pedido cambió o ya no está abierto")
	}
	n, e := o.repo.SaveDraft(ctx, o.commerce, o.branch, pedido, o.actor.ID, version, body)
	if e != nil {
		return nil, e
	}
	if n != int64(len(items)) {
		return nil, apperror.New(apperror.Invalid, "Algún producto no está disponible en esta sucursal")
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.borrador.guardar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) ConfirmRound(ctx context.Context, pedido string, version int64) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || version < 1 {
		return nil, invalid("Pedido o versión inválidos")
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	changed, e := o.repo.ValidateDraftPrices(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if changed {
		return nil, apperror.New(apperror.Conflict, "Cambió el precio de un producto del borrador; revisá el total antes de confirmar")
	}
	cmd, e := o.repo.ConfirmRound(ctx, o.commerce, o.branch, pedido, o.actor.ID, version)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.ronda.confirmar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	commandID, e := confirmedCommandID(cmd)
	if e != nil {
		return nil, e
	}
	if commandID != "" {
		if e = o.audit(ctx, commandID, "comanda.crear", "comanda", nil, cmd, ""); e != nil {
			return nil, e
		}
	}
	return after, nil
}
func (o *Operation) RequestAccount(ctx context.Context, pedido string, version int64) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || version < 1 {
		return nil, invalid("Pedido o versión inválidos")
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	n, e := o.repo.RequestAccount(ctx, o.commerce, o.branch, pedido, version)
	if e != nil {
		return nil, e
	}
	if n != 1 {
		return nil, apperror.New(apperror.Conflict, "El pedido cambió o ya tiene cuenta confirmada")
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.cuenta.solicitar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) KitchenCommands(ctx context.Context, state, sector *string) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.KitchenCommands(ctx, o.commerce, o.branch, state, sector)
}
func (o *Operation) UpdateKitchenState(ctx context.Context, command, item, state string, version int64) (json.RawMessage, error) {
	if o.actor.Rol != "cocina" && o.actor.Rol != "propietario" && o.actor.Rol != "encargado" && o.actor.Rol != "mozo" {
		return nil, denied()
	}
	if !security.ValidID(command) || !security.ValidID(item) || version < 1 {
		return nil, invalid("Comanda, ítem o versión inválidos")
	}
	if state != "en_preparacion" && state != "listo" && state != "entregado" {
		return nil, invalid("Estado de cocina inválido")
	}
	if (state == "en_preparacion" || state == "listo") && o.actor.Rol != "cocina" && o.actor.Rol != "propietario" && o.actor.Rol != "encargado" {
		return nil, denied()
	}
	if state == "entregado" && o.actor.Rol == "cocina" {
		return nil, denied()
	}
	pedido, e := o.repo.KitchenOrderID(ctx, o.commerce, o.branch, command)
	if e != nil {
		return nil, e
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	n, e := o.repo.UpdateKitchenState(ctx, o.commerce, o.branch, command, item, version, state)
	if e != nil {
		return nil, e
	}
	if n != 1 {
		return nil, apperror.New(apperror.Conflict, "El pedido o el estado de cocina cambió")
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, item, "pedido.item.cocina.estado", "item_pedido", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}

func (o *Operation) SaveLayout(ctx context.Context, id string, version int64, tables []LayoutTable) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || version < 1 || len(tables) > 500 {
		return nil, invalid("Plano inválido")
	}
	seenID := map[string]bool{}
	seenXY := map[[2]int]bool{}
	for _, t := range tables {
		if !security.ValidID(t.ID) || t.X < 0 || t.X > 63 || t.Y < 0 || t.Y > 63 || seenID[t.ID] || seenXY[[2]int{t.X, t.Y}] {
			return nil, invalid("Ubicación de mesa inválida o repetida")
		}
		seenID[t.ID] = true
		seenXY[[2]int{t.X, t.Y}] = true
	}
	body, e := json.Marshal(tables)
	if e != nil {
		return nil, e
	}
	before, e := o.repo.Salons(ctx, o.commerce, o.branch)
	if e != nil {
		return nil, e
	}
	n, e := o.repo.SaveLayout(ctx, o.commerce, o.branch, id, version, body)
	if e != nil {
		return nil, e
	}
	if n != int64(len(tables)) {
		return nil, apperror.New(apperror.Conflict, "El plano cambió o las mesas ya no coinciden")
	}
	after, e := o.repo.Salons(ctx, o.commerce, o.branch)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "salon.plano.actualizar", "salon", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}
func (o *Operation) CreateTable(ctx context.Context, id string, number, capacity int, state string, active bool, salon *string, name *string, x, y, width, height int) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || number < 1 || capacity < 1 || capacity > 1000 || state != "habilitada" && state != "limpieza" && state != "fuera_servicio" || x < 0 || x > 63 || y < 0 || y > 63 || width < 1 || width > 8 || height < 1 || height > 8 || x+width > 64 || y+height > 64 || salon != nil && !security.ValidID(*salon) || !optionalText(name, 120) {
		return nil, invalid("Datos de mesa inválidos")
	}
	salon, name = normalizeText(salon), normalizeText(name)
	v, e := o.repo.CreateTable(ctx, o.commerce, o.branch, id, number, capacity, state, active, salon, name, x, y, width, height)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "mesa.crear", "mesa", nil, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) UpdateTable(ctx context.Context, id string, number *int, capacity *int, state *string, active *bool, salon *string, name *string, x, y, width, height *int) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || number == nil && capacity == nil && state == nil && active == nil && salon == nil && name == nil && x == nil && y == nil && width == nil && height == nil {
		return nil, invalid("Cambio de mesa inválido")
	}
	if number != nil && *number < 1 || capacity != nil && (*capacity < 1 || *capacity > 1000) || state != nil && *state != "habilitada" && *state != "limpieza" && *state != "fuera_servicio" || salon != nil && !security.ValidID(*salon) || name != nil && !optionalText(name, 120) || x != nil && (*x < 0 || *x > 63) || y != nil && (*y < 0 || *y > 63) || width != nil && (*width < 1 || *width > 8) || height != nil && (*height < 1 || *height > 8) {
		return nil, invalid("Datos de mesa inválidos")
	}
	before, e := o.repo.Table(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if b, ok := jsonFieldTrue(before, "ocupada"); ok && b && (salon != nil || active != nil && !*active) {
		return nil, apperror.New(apperror.Conflict, "No se puede mover ni desactivar una mesa ocupada")
	}
	name = normalizeText(name)
	v, e := o.repo.UpdateTable(ctx, o.commerce, o.branch, id, number, capacity, state, active, salon, name, x, y, width, height)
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

// ReadFilter carries validated, read-only history filters.
type ReadFilter struct {
	Q, State, Channel, Medium, MediumID, From, Until string
	Page, PageSize                                   int
}

func (o *Operation) Sales(ctx context.Context, f ReadFilter) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	return o.repo.Sales(ctx, o.commerce, o.branch, f)
}
func (o *Operation) Sale(ctx context.Context, id string) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, invalid("Identificador de venta inválido")
	}
	pedido, e := o.repo.Order(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	parts, e := o.repo.SaleParts(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	var p map[string]json.RawMessage
	if e = json.Unmarshal(parts, &p); e != nil {
		return nil, e
	}
	return json.Marshal(map[string]json.RawMessage{"pedido": pedido, "cuenta": p["cuenta"], "pagos": p["pagos"], "comandas": p["comandas"], "auditoria": p["auditoria"]})
}
func (o *Operation) Payments(ctx context.Context, f ReadFilter) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	return o.repo.Payments(ctx, o.commerce, o.branch, f)
}
func (o *Operation) Payment(ctx context.Context, id string) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, invalid("Identificador de pago inválido")
	}
	return o.repo.Payment(ctx, o.commerce, o.branch, id)
}
func (o *Operation) CashSessions(ctx context.Context, f ReadFilter) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	return o.repo.CashSessions(ctx, o.commerce, o.branch, f)
}
func (o *Operation) CashSession(ctx context.Context, id string, f ReadFilter) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, invalid("Identificador de sesión inválido")
	}
	return o.repo.CashSession(ctx, o.commerce, o.branch, id, f)
}
func (o *Operation) CreateOrder(ctx context.Context, id, channel string, table *string, name, phone, notes *string, people int, waiter *string) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || channel != "salon" && channel != "mostrador" && channel != "retiro" || table != nil && !security.ValidID(*table) || channel == "salon" && table == nil || channel != "salon" && table != nil || people < 1 || people > 1000 || waiter != nil && !security.ValidID(*waiter) {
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
	order, e := o.repo.CreateOrder(ctx, o.commerce, o.branch, id, o.actor.ID, n, channel, table, name, phone, notes, people, waiter)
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
func (o *Operation) UpdateOrder(ctx context.Context, id string, version int64, name, phone, notes organization.TextChange, people *int, waiterSet bool, waiter *string) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || version < 1 || !name.Set && !phone.Set && !notes.Set && people == nil && !waiterSet || name.Set && !optionalText(name.Value, 120) || phone.Set && !optionalText(phone.Value, 40) || notes.Set && !optionalText(notes.Value, 1000) || people != nil && (*people < 1 || *people > 1000) || waiter != nil && !security.ValidID(*waiter) {
		return nil, invalid("Cambio o versión inválidos")
	}
	name, phone, notes = normalizeChange(name), normalizeChange(phone), normalizeChange(notes)
	before, e := o.repo.Order(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	if e = o.repo.UpdateOrder(ctx, o.commerce, o.branch, id, version, name, phone, notes, people, waiterSet, waiter); e != nil {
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

type PaymentInput struct {
	ID           string  `json:"id"`
	Medium       string  `json:"medio"`
	MediumID     string  `json:"medio_id,omitempty"`
	Amount       string  `json:"importe"`
	Tip          string  `json:"propina,omitempty"`
	CashReceived *string `json:"efectivo_recibido,omitempty"`
}

type AllocationInput struct {
	ItemID   string `json:"item_id"`
	Quantity string `json:"cantidad"`
}

type TransferItemInput struct {
	ItemID               string `json:"item_id"`
	SourceAccountID      string `json:"cuenta_origen_id"`
	Quantity             string `json:"cantidad"`
	DestinationAccountID string `json:"cuenta_destino_id"`
}

// validMediumCode accepts a payment medium code shaped like medio_pago.codigo;
// whether it exists is checked against the table.
func validMediumCode(v string) bool { return len(v) >= 1 && len(v) <= 80 && strings.TrimSpace(v) == v }
func validMoney(v string, positive bool) bool {
	if positive {
		_, err := money.ParsePositive(v)
		return err == nil
	}
	_, err := money.ParseNonNegative(v)
	return err == nil
}
func cashCovers(cashReceived *string, amount, tip money.Money) bool {
	if cashReceived == nil {
		return false
	}
	cash, err := money.ParseNonNegative(*cashReceived)
	return err == nil && cash.Cmp(amount.Add(tip)) >= 0
}
func jsonID(raw []byte, key string) string {
	var v map[string]any
	if json.Unmarshal(raw, &v) != nil {
		return ""
	}
	s, _ := v[key].(string)
	return s
}

func (o *Operation) CurrentCash(ctx context.Context) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.CurrentCash(ctx, o.commerce, o.branch)
}
func (o *Operation) CashBoxes(ctx context.Context) (json.RawMessage, error) {
	if e := o.RequireRead(); e != nil {
		return nil, e
	}
	return o.repo.CashBoxes(ctx, o.commerce, o.branch)
}
func (o *Operation) OpenCash(ctx context.Context, id, initial string, box *string) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || !validMoney(initial, false) {
		return nil, invalid("Saldo inicial inválido")
	}
	if box != nil && !security.ValidID(*box) {
		return nil, invalid("Identificador de caja inválido")
	}
	v, e := o.repo.OpenCash(ctx, o.commerce, o.branch, id, o.actor.ID, initial, box)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, jsonID(v, "id"), "caja.sesion.abrir", "sesion_caja", nil, v, ""); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) CloseCash(ctx context.Context, declared, expectedSession string, version int64) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !validMoney(declared, false) || version < 1 || expectedSession != "" && !security.ValidID(expectedSession) {
		return nil, invalid("Efectivo declarado o versión inválidos")
	}
	before, e := o.repo.CurrentCash(ctx, o.commerce, o.branch)
	if e != nil {
		return nil, e
	}
	sid := jsonID(before, "sesion_id")
	if sid == "" {
		return nil, apperror.New(apperror.Conflict, "No hay una caja abierta")
	}
	if expectedSession != "" && !strings.EqualFold(expectedSession, sid) {
		return nil, apperror.New(apperror.Conflict, "La sesión de caja cambió")
	}
	n, e := o.repo.CloseCash(ctx, o.commerce, o.branch, sid, o.actor.ID, declared, version)
	if e != nil {
		return nil, e
	}
	if n != 1 {
		return nil, apperror.New(apperror.Conflict, "La caja cambió o ya está cerrada")
	}
	after, e := o.repo.CurrentCash(ctx, o.commerce, o.branch)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, sid, "caja.sesion.cerrar", "sesion_caja", before, after, ""); e != nil {
		return nil, e
	}
	return after, nil
}

func (o *Operation) RegisterCashMovement(ctx context.Context, sessionID, mediumID, movementType, amount, reason, reference string, version int64) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(sessionID) || !security.ValidID(mediumID) || version < 1 || !validMoney(amount, false) || movementType != "ingreso" && movementType != "egreso" || len(strings.TrimSpace(reason)) < 3 || len(reason) > 240 || len(reference) > 120 {
		return nil, invalid("Movimiento de caja inválido")
	}
	v, e := o.repo.RegisterCashMovement(ctx, o.commerce, o.branch, sessionID, mediumID, o.actor.ID, movementType, amount, strings.TrimSpace(reason), strings.TrimSpace(reference), version)
	if e != nil {
		return nil, e
	}
	if len(v) == 0 || string(v) == "null" {
		return nil, apperror.New(apperror.Conflict, "La sesión, versión o medio de pago cambió")
	}
	if e = o.audit(ctx, jsonID(v, "id"), "caja.movimiento.manual", "movimiento_dinero", nil, v, strings.TrimSpace(reason)); e != nil {
		return nil, e
	}
	return v, nil
}
func (o *Operation) ConfirmAccount(ctx context.Context, pedido string, version int64) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || version < 1 {
		return nil, invalid("Pedido o versión inválidos")
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	accountID, e := security.NewID()
	if e != nil {
		return nil, e
	}
	account, e := o.repo.ConfirmAccount(ctx, o.commerce, o.branch, pedido, accountID, version)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "cuenta.confirmar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	if e = o.audit(ctx, jsonID(account, "id"), "cuenta.confirmar", "cuenta_venta", nil, account, ""); e != nil {
		return nil, e
	}
	return json.Marshal(map[string]any{"pedido": after, "cuenta": account})
}

func (o *Operation) CreateAccount(ctx context.Context, pedido, label string, diner *int, version int64) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || version < 1 || len(strings.TrimSpace(label)) > 80 || diner != nil && (*diner < 1 || *diner > 1000) {
		return nil, invalid("Datos de cuenta o versión inválidos")
	}
	var normalized *string
	if strings.TrimSpace(label) != "" {
		value := strings.TrimSpace(label)
		normalized = &value
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, e
	}
	account, e := o.repo.CreateAccount(ctx, o.commerce, o.branch, pedido, id, version, normalized, diner)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "cuenta.crear", "cuenta_venta", nil, account, ""); e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.cuentas.actualizar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	return json.Marshal(map[string]any{"pedido": after, "cuenta": account})
}

func (o *Operation) SaveAssignments(ctx context.Context, pedido, account string, version int64, items []AllocationInput) (json.RawMessage, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || !security.ValidID(account) || version < 1 || len(items) > 500 {
		return nil, invalid("Cuenta, pedido o distribución inválidos")
	}
	seen := map[string]bool{}
	for _, item := range items {
		if !security.ValidID(item.ItemID) || seen[item.ItemID] || !validQty(item.Quantity) {
			return nil, invalid("Ítem repetido o cantidad de asignación inválida")
		}
		seen[item.ItemID] = true
	}
	body, e := json.Marshal(items)
	if e != nil {
		return nil, e
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	result, e := o.repo.SaveAssignments(ctx, o.commerce, o.branch, pedido, account, version, body)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.distribucion.actualizar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	return result, nil
}

func (o *Operation) ConfirmAccountByID(ctx context.Context, pedido, account string, version int64) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || !security.ValidID(account) || version < 1 {
		return nil, invalid("Pedido, cuenta o versión inválidos")
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	accountData, e := o.repo.ConfirmAccountByID(ctx, o.commerce, o.branch, pedido, account, version)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, account, "cuenta.confirmar", "cuenta_venta", nil, accountData, ""); e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.cuenta.confirmar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	return json.Marshal(map[string]any{"pedido": after, "cuenta": accountData})
}

func (o *Operation) TransferConsumption(ctx context.Context, source, destination, sourceAccount, destinationAccount, reason string, versionSource, versionDestination int64, items []TransferItemInput) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	if !security.ValidID(source) || !security.ValidID(destination) || source == destination || !security.ValidID(sourceAccount) || !security.ValidID(destinationAccount) || sourceAccount == destinationAccount || versionSource < 1 || versionDestination < 1 || len(items) == 0 || len(items) > 500 || len(strings.TrimSpace(reason)) == 0 || len(reason) > 500 {
		return nil, invalid("Datos de traslado o motivo inválidos")
	}
	seen := map[string]bool{}
	for i := range items {
		item := &items[i]
		if !security.ValidID(item.ItemID) || seen[item.ItemID] || !security.ValidID(item.SourceAccountID) || !security.ValidID(item.DestinationAccountID) || item.SourceAccountID != sourceAccount || item.DestinationAccountID != destinationAccount || !validQty(item.Quantity) {
			return nil, invalid("Líneas de traslado inválidas")
		}
		seen[item.ItemID] = true
	}
	beforeSource, e := o.repo.Order(ctx, o.commerce, o.branch, source)
	if e != nil {
		return nil, e
	}
	beforeDestination, e := o.repo.Order(ctx, o.commerce, o.branch, destination)
	if e != nil {
		return nil, e
	}
	body, e := json.Marshal(items)
	if e != nil {
		return nil, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, e
	}
	result, e := o.repo.TransferConsumption(ctx, o.commerce, o.branch, source, destination, sourceAccount, destinationAccount, id, o.actor.ID, reason, versionSource, versionDestination, body)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "consumo.trasladar", "traslado_consumo", beforeSource, result, reason); e != nil {
		return nil, e
	}
	afterSource, e := o.repo.Order(ctx, o.commerce, o.branch, source)
	if e != nil {
		return nil, e
	}
	afterDestination, e := o.repo.Order(ctx, o.commerce, o.branch, destination)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, source, "pedido.consumo.saliente", "pedido", beforeSource, afterSource, reason); e != nil {
		return nil, e
	}
	if e = o.audit(ctx, destination, "pedido.consumo.entrante", "pedido", beforeDestination, afterDestination, reason); e != nil {
		return nil, e
	}
	return result, nil
}

func (o *Operation) ProcessPayments(ctx context.Context, pedido, accountID string, version int64, payments []PaymentInput, closeOrder bool) (json.RawMessage, error) {
	if e := o.RequireCashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(pedido) || accountID != "" && !security.ValidID(accountID) || version < 1 || len(payments) > 5 {
		return nil, invalid("Pedido, versión o medios de pago inválidos")
	}
	seen := map[string]bool{}
	amounts := make([]money.Money, len(payments))
	tips := make([]money.Money, len(payments))
	for i := range payments {
		p := &payments[i]
		if p.ID == "" {
			id, e := security.NewID()
			if e != nil {
				return nil, e
			}
			p.ID = id
		}
		amount, err := money.ParsePositive(p.Amount)
		if !security.ValidID(p.ID) || seen[p.ID] || err != nil {
			return nil, invalid("Importe o identificador de pago inválido")
		}
		tip := money.Zero()
		if p.Tip != "" {
			tip, err = money.ParseNonNegative(p.Tip)
			if err != nil {
				return nil, invalid("Importe o identificador de pago inválido")
			}
		}
		seen[p.ID] = true
		amounts[i], tips[i] = amount, tip
		if p.MediumID != "" && !security.ValidID(p.MediumID) || p.MediumID == "" && !validMediumCode(p.Medium) {
			return nil, invalid("Medio de pago inválido")
		}
	}
	// medio_pago is the only source of payment media: its class decides
	// whether cash received applies, for built-in and owner-created media alike.
	for i, p := range payments {
		class, e := o.repo.PaymentMediumClass(ctx, o.commerce, p.MediumID, p.Medium)
		if e != nil {
			return nil, e
		}
		switch class {
		case "efectivo":
			if !cashCovers(p.CashReceived, amounts[i], tips[i]) {
				return nil, invalid("Efectivo recibido debe cubrir el importe")
			}
		case "otro":
			if p.CashReceived != nil {
				return nil, invalid("El efectivo recibido solo aplica a medios de clase efectivo")
			}
		default:
			return nil, invalid("Medio de pago inexistente o inactivo")
		}
	}
	before, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	body, e := json.Marshal(payments)
	if e != nil {
		return nil, e
	}
	result, e := o.repo.ProcessPayments(ctx, o.commerce, o.branch, pedido, accountID, o.actor.ID, version, body, closeOrder)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Order(ctx, o.commerce, o.branch, pedido)
	if e != nil {
		return nil, e
	}
	account, e := o.repo.AccountSummary(ctx, o.commerce, o.branch, pedido, accountID)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, pedido, "pedido.pagos.registrar", "pedido", before, after, ""); e != nil {
		return nil, e
	}
	registered, rows, e := registeredPayments(result, len(payments))
	if e != nil {
		return nil, e
	}
	for _, p := range rows {
		snap, _ := json.Marshal(map[string]string{"importe": p.Amount})
		if e = o.audit(ctx, p.ID, "pago.cobrar", "pago", nil, snap, ""); e != nil {
			return nil, e
		}
	}
	var summary map[string]any
	if e = json.Unmarshal(account, &summary); e != nil {
		return nil, e
	}
	return json.Marshal(map[string]any{"pedido": after, "cuenta": summary, "pagos": registered})
}

// RefundInput is a refund of a recorded payment, total or partial.
type RefundInput struct {
	ID       string `json:"id"`
	Amount   string `json:"importe"`
	Reason   string `json:"motivo"`
	MediumID string `json:"medio_id"`
}

// refundablePayment is the part of a payment detail a refund depends on.
type refundablePayment struct {
	Type       string `json:"tipo"`
	MediumID   string `json:"medio_id"`
	Refundable string `json:"reembolsable"`
}

// RefundPayment refunds up to what remains of a payment. Only the roles that
// can cancel orders may refund. The medium defaults to the original one and
// the refund leaves the open cash session as a negative movement.
func (o *Operation) RefundPayment(ctx context.Context, paymentID string, in RefundInput) (json.RawMessage, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, e
	}
	reason := strings.TrimSpace(in.Reason)
	if !security.ValidID(paymentID) || in.ID != "" && !security.ValidID(in.ID) || in.MediumID != "" && !security.ValidID(in.MediumID) {
		return nil, invalid("Pago, reembolso o medio de pago inválidos")
	}
	if len(reason) < 3 || len(reason) > 500 {
		return nil, invalid("El motivo del reembolso es obligatorio (3 a 500 caracteres)")
	}
	parsed, err := money.ParsePositive(in.Amount)
	if err != nil {
		return nil, invalid("Importe de reembolso inválido")
	}
	// pago.importe has two decimals: round half-up before comparing and storing.
	amount := parsed.Round(2)
	if !amount.IsPositive() {
		return nil, invalid("Importe de reembolso inválido")
	}
	id := strings.ToLower(in.ID)
	if id == "" {
		if id, err = security.NewID(); err != nil {
			return nil, err
		}
	}
	paymentID = strings.ToLower(paymentID)
	before, e := o.repo.Payment(ctx, o.commerce, o.branch, paymentID)
	if e != nil {
		return nil, e
	}
	var original refundablePayment
	if e = json.Unmarshal(before, &original); e != nil {
		return nil, fmt.Errorf("decode refunded payment: %w", e)
	}
	if original.Type != "cobro" {
		return nil, invalid("Solo se puede reembolsar un cobro")
	}
	remaining, err := money.Parse(original.Refundable)
	if err != nil {
		return nil, fmt.Errorf("decode refundable amount: %w", err)
	}
	if amount.Cmp(remaining) > 0 {
		return nil, apperror.New(apperror.Conflict, "El reembolso supera lo que queda del pago ("+remaining.Format(2)+")")
	}
	medium := strings.ToLower(in.MediumID)
	if medium == "" {
		medium = original.MediumID
	}
	class, e := o.repo.PaymentMediumClass(ctx, o.commerce, medium, "")
	if e != nil {
		return nil, e
	}
	if class != "efectivo" && class != "otro" {
		return nil, invalid("Medio de pago inexistente o inactivo")
	}
	if _, e = o.repo.RefundPayment(ctx, o.commerce, o.branch, paymentID, id, medium, o.actor.ID, amount.Format(2), reason); e != nil {
		return nil, e
	}
	refund, e := o.repo.Payment(ctx, o.commerce, o.branch, id)
	if e != nil {
		return nil, e
	}
	after, e := o.repo.Payment(ctx, o.commerce, o.branch, paymentID)
	if e != nil {
		return nil, e
	}
	if e = o.audit(ctx, id, "pago.reembolsar", "pago", before, refund, reason); e != nil {
		return nil, e
	}
	return json.Marshal(map[string]json.RawMessage{"reembolso": refund, "pago": after})
}

// confirmedCommandID reads the kitchen command created by a confirmed round.
// A null result means the round produced no command; anything unreadable is
// an error so the round is rolled back instead of losing its audit entry.
func confirmedCommandID(cmd json.RawMessage) (string, error) {
	var x struct {
		ID string `json:"id"`
	}
	if e := json.Unmarshal(cmd, &x); e != nil {
		return "", fmt.Errorf("decode confirmed command: %w", e)
	}
	return x.ID, nil
}

type registeredPayment struct {
	ID     string `json:"id"`
	Amount string `json:"importe"`
}

// registeredPayments reads the payments stored by ProcessPayments. Every
// requested payment must come back with its id and amount, so each one can be
// audited; otherwise the operation fails and the transaction is rolled back.
func registeredPayments(result json.RawMessage, want int) (json.RawMessage, []registeredPayment, error) {
	var r struct {
		Payments json.RawMessage `json:"pagos"`
	}
	if e := json.Unmarshal(result, &r); e != nil {
		return nil, nil, fmt.Errorf("decode payment result: %w", e)
	}
	var rows []registeredPayment
	if e := json.Unmarshal(r.Payments, &rows); e != nil {
		return nil, nil, fmt.Errorf("decode registered payments: %w", e)
	}
	if len(rows) != want {
		return nil, nil, fmt.Errorf("registered %d payments, expected %d", len(rows), want)
	}
	for _, p := range rows {
		if p.ID == "" || p.Amount == "" {
			return nil, nil, errors.New("registered payment without id or amount")
		}
	}
	return r.Payments, rows, nil
}
