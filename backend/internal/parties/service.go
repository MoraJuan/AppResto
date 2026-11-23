package parties

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"strings"
	"unicode/utf8"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/money"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
)

type Repository interface {
	Actor(context.Context, organization.ActorParams) (organization.Actor, error)
	BranchActive(context.Context, string, string) (bool, error)
	Customers(context.Context, string, *string, *string, int) (json.RawMessage, error)
	CreateCustomer(context.Context, string, Customer) (json.RawMessage, error)
	GetCustomer(context.Context, string, string) (json.RawMessage, error)
	UpdateCustomer(context.Context, string, string, CustomerPatch) (json.RawMessage, error)
	LinkOrderCustomer(context.Context, string, string, string, *string) (json.RawMessage, error)
	CustomerSales(context.Context, string, string, string, string, string, int, string) (json.RawMessage, error)
	Suppliers(context.Context, string, *string, *string, int) (json.RawMessage, error)
	CreateSupplier(context.Context, string, Supplier) (json.RawMessage, error)
	GetSupplier(context.Context, string, string) (json.RawMessage, error)
	UpdateSupplier(context.Context, string, string, SupplierPatch) (json.RawMessage, error)
	CreatePurchase(context.Context, string, string, string, Purchase) (json.RawMessage, error)
	GetPurchase(context.Context, string, string, string) (json.RawMessage, error)
	SupplierPurchases(context.Context, string, string, string, string, string, int, string) (json.RawMessage, error)
	Audit(context.Context, organization.AuditParams) error
}
type Transactions interface {
	Within(context.Context, string, string, func(Repository) error) error
}
type Service struct{ tx Transactions }

func New(tx Transactions) *Service { return &Service{tx} }

type Operation struct {
	repo             Repository
	commerce, branch string
	actor            organization.Actor
}

func (s *Service) Within(ctx context.Context, user, commerce, branch string, fn func(*Operation) error) error {
	for _, id := range []string{user, commerce, branch} {
		if !security.ValidID(id) {
			return apperror.New(apperror.Invalid, "Identificador inválido")
		}
	}
	return s.tx.Within(ctx, strings.ToLower(user), strings.ToLower(commerce), func(repo Repository) error {
		actor, e := repo.Actor(ctx, organization.ActorParams{ComercioID: strings.ToLower(commerce), UsuarioID: strings.ToLower(user)})
		if e != nil {
			return e
		}
		active, e := repo.BranchActive(ctx, strings.ToLower(commerce), strings.ToLower(branch))
		if e != nil {
			return e
		}
		if !active {
			return apperror.New(apperror.NotFound, "Sucursal no encontrada")
		}
		return fn(&Operation{repo, strings.ToLower(commerce), strings.ToLower(branch), actor})
	})
}
func (o *Operation) admin() error {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" {
		return apperror.Forbidden()
	}
	return nil
}
func (o *Operation) cashier() error {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" && o.actor.Rol != "cajero" {
		return apperror.Forbidden()
	}
	return nil
}
func validName(s string) bool {
	return utf8.RuneCountInString(strings.TrimSpace(s)) > 0 && utf8.RuneCountInString(s) <= 120
}

type Customer struct {
	Nombre   string  `json:"nombre"`
	Telefono *string `json:"telefono"`
	Email    *string `json:"email"`
	Notas    *string `json:"notas"`
}
type CustomerPatch struct {
	Nombre      *string `json:"nombre"`
	Telefono    *string `json:"telefono"`
	Email       *string `json:"email"`
	Notas       *string `json:"notas"`
	Activo      *bool   `json:"activo"`
	SetTelefono bool    `json:"-"`
	SetEmail    bool    `json:"-"`
	SetNotas    bool    `json:"-"`
}

func (o *Operation) Customers(ctx context.Context, search, cursor *string, limit int) (json.RawMessage, error) {
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite inválido")
	}
	return o.repo.Customers(ctx, o.commerce, search, cursor, limit)
}
func (o *Operation) CreateCustomer(ctx context.Context, in Customer) (json.RawMessage, error) {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" && o.actor.Rol != "cajero" && o.actor.Rol != "mozo" {
		return nil, apperror.Forbidden()
	}
	if !validName(in.Nombre) {
		return nil, apperror.New(apperror.Invalid, "Nombre inválido")
	}
	in.Nombre = strings.TrimSpace(in.Nombre)
	v, e := o.repo.CreateCustomer(ctx, o.commerce, in)
	if e == nil {
		e = o.audit(ctx, "cliente", v, "crear")
	}
	return v, e
}
func (o *Operation) Customer(ctx context.Context, key string) (json.RawMessage, error) {
	if !security.ValidID(key) {
		return nil, apperror.New(apperror.Invalid, "cliente_id inválido")
	}
	return o.repo.GetCustomer(ctx, o.commerce, key)
}
func (o *Operation) UpdateCustomer(ctx context.Context, key string, in CustomerPatch) (json.RawMessage, error) {
	if e := o.cashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(key) || in.Nombre != nil && !validName(*in.Nombre) {
		return nil, apperror.New(apperror.Invalid, "Datos de cliente inválidos")
	}
	v, e := o.repo.UpdateCustomer(ctx, o.commerce, key, in)
	if e == nil {
		e = o.audit(ctx, "cliente", v, "actualizar")
	}
	return v, e
}
func (o *Operation) LinkCustomer(ctx context.Context, order string, customer *string) (json.RawMessage, error) {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" && o.actor.Rol != "cajero" && o.actor.Rol != "mozo" {
		return nil, apperror.Forbidden()
	}
	if !security.ValidID(order) || customer != nil && !security.ValidID(*customer) {
		return nil, apperror.New(apperror.Invalid, "pedido_id o cliente_id inválidos")
	}
	v, e := o.repo.LinkOrderCustomer(ctx, o.commerce, o.branch, order, customer)
	if e == nil {
		e = o.audit(ctx, "pedido", v, "cliente.asignar")
	}
	return v, e
}
func (o *Operation) Sales(ctx context.Context, customer, from, to string, limit int, cursor string) (json.RawMessage, error) {
	if e := o.cashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(customer) {
		return nil, apperror.New(apperror.Invalid, "cliente_id inválido")
	}
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite inválido")
	}
	return o.repo.CustomerSales(ctx, o.commerce, o.branch, customer, from, to, limit, cursor)
}

type Supplier struct {
	Nombre               string  `json:"nombre"`
	Telefono             *string `json:"telefono"`
	Email                *string `json:"email"`
	IdentificacionFiscal *string `json:"identificacion_fiscal"`
	Notas                *string `json:"notas"`
}
type SupplierPatch struct {
	Nombre               *string `json:"nombre"`
	Telefono             *string `json:"telefono"`
	Email                *string `json:"email"`
	IdentificacionFiscal *string `json:"identificacion_fiscal"`
	Notas                *string `json:"notas"`
	Activo               *bool   `json:"activo"`
	SetTelefono          bool    `json:"-"`
	SetEmail             bool    `json:"-"`
	SetFiscal            bool    `json:"-"`
	SetNotas             bool    `json:"-"`
}

func (o *Operation) Suppliers(ctx context.Context, search, cursor *string, limit int) (json.RawMessage, error) {
	if e := o.cashier(); e != nil {
		return nil, e
	}
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite inválido")
	}
	return o.repo.Suppliers(ctx, o.commerce, search, cursor, limit)
}
func (o *Operation) CreateSupplier(ctx context.Context, in Supplier) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !validName(in.Nombre) {
		return nil, apperror.New(apperror.Invalid, "Nombre inválido")
	}
	in.Nombre = strings.TrimSpace(in.Nombre)
	v, e := o.repo.CreateSupplier(ctx, o.commerce, in)
	if e == nil {
		e = o.audit(ctx, "proveedor", v, "crear")
	}
	return v, e
}
func (o *Operation) Supplier(ctx context.Context, id string) (json.RawMessage, error) {
	if e := o.cashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, apperror.New(apperror.Invalid, "proveedor_id inválido")
	}
	return o.repo.GetSupplier(ctx, o.commerce, id)
}
func (o *Operation) UpdateSupplier(ctx context.Context, id string, in SupplierPatch) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) || in.Nombre != nil && !validName(*in.Nombre) {
		return nil, apperror.New(apperror.Invalid, "Datos de proveedor inválidos")
	}
	v, e := o.repo.UpdateSupplier(ctx, o.commerce, id, in)
	if e == nil {
		e = o.audit(ctx, "proveedor", v, "actualizar")
	}
	return v, e
}

type PurchaseLine struct {
	VariantID    string `json:"variante_id"`
	IngredientID string `json:"insumo_id"`
	Quantity     string `json:"cantidad"`
	UnitCost     string `json:"costo_unitario"`
}
type Purchase struct {
	SupplierID string         `json:"proveedor_id"`
	Document   *string        `json:"numero_documento"`
	Lines      []PurchaseLine `json:"lineas"`
	Notes      *string        `json:"observaciones"`
}

func (o *Operation) CreatePurchase(ctx context.Context, in Purchase) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !security.ValidID(in.SupplierID) || len(in.Lines) == 0 || len(in.Lines) > 200 {
		return nil, apperror.New(apperror.Invalid, "Compra inválida")
	}
	seen := map[string]bool{}
	for _, l := range in.Lines {
		if (l.VariantID == "") == (l.IngredientID == "") || l.VariantID != "" && !security.ValidID(l.VariantID) || l.IngredientID != "" && !security.ValidID(l.IngredientID) || seen[l.key()] || !positiveDecimal(l.Quantity) || !nonnegativeDecimal(l.UnitCost) {
			return nil, apperror.New(apperror.Invalid, "Línea de compra inválida")
		}
		seen[l.key()] = true
	}
	v, e := o.repo.CreatePurchase(ctx, o.commerce, o.branch, o.actor.ID, in)
	if e == nil {
		e = o.audit(ctx, "compra", v, "recibir")
	}
	return v, e
}
func (l PurchaseLine) key() string {
	if l.VariantID != "" {
		return "v:" + l.VariantID
	}
	return "i:" + l.IngredientID
}
func (o *Operation) Purchase(ctx context.Context, id string) (json.RawMessage, error) {
	if e := o.cashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, apperror.New(apperror.Invalid, "compra_id inválido")
	}
	return o.repo.GetPurchase(ctx, o.commerce, o.branch, id)
}
func (o *Operation) SupplierPurchases(ctx context.Context, id, from, to string, limit int, cursor string) (json.RawMessage, error) {
	if e := o.cashier(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, apperror.New(apperror.Invalid, "proveedor_id inválido")
	}
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite inválido")
	}
	return o.repo.SupplierPurchases(ctx, o.commerce, o.branch, id, from, to, limit, cursor)
}
func (o *Operation) audit(ctx context.Context, entity string, data json.RawMessage, action string) error {
	var v struct {
		ID       string `json:"id"`
		PedidoID string `json:"pedido_id"`
	}
	_ = json.Unmarshal(data, &v)
	id := v.ID
	if id == "" {
		id = v.PedidoID
	}
	if id == "" {
		return errors.New("party audit resource id missing")
	}
	key, e := security.NewID()
	if e != nil {
		return e
	}
	return o.repo.Audit(ctx, organization.AuditParams{ID: key, ComercioID: o.commerce, SucursalID: o.branch, ActorID: o.actor.ID, Accion: action, Entidad: entity, EntidadID: id, Despues: data})
}
func (o *Operation) Idempotent(ctx context.Context, k idempotency.Key, action func() (any, int, error)) (any, int, error) {
	store, ok := o.repo.(idempotency.Store)
	if !ok {
		return nil, 0, errors.New("idempotency store unavailable")
	}
	k.Commerce = o.commerce
	k.Actor = o.actor.ID
	return idempotency.Execute(ctx, store, k, action)
}

var decimals = map[int]bool{4: true, 6: true}

func decimal(s string, scale int, zero bool) bool {
	if s == "" || strings.HasPrefix(s, "-") || strings.HasPrefix(s, "+") {
		return false
	}
	r, ok := new(big.Rat).SetString(s)
	if !ok || r.Sign() < 0 || !zero && r.Sign() == 0 {
		return false
	}
	if strings.Contains(s, ".") && len(strings.SplitN(s, ".", 2)[1]) > scale {
		return false
	}
	return true
}
func positiveDecimal(s string) bool { return decimal(s, 6, false) }
func nonnegativeDecimal(s string) bool {
	_, err := money.ParseNonNegative(s)
	return err == nil
}
func MoneyTotal(lines []PurchaseLine) (string, error) {
	sum := money.Zero()
	for _, l := range lines {
		unitCost, err := money.ParseNonNegative(l.UnitCost)
		if err != nil {
			return "", err
		}
		lineAmount, err := unitCost.MulDecimal(l.Quantity)
		if err != nil {
			return "", err
		}
		sum = sum.Add(lineAmount)
	}
	return sum.String(), nil
}
