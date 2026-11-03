package inventory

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
	Actor(context.Context, organization.ActorParams) (organization.Actor, error)
	BranchActive(context.Context, string, string) (bool, error)
	Balances(context.Context, string, string, *string, *string, *bool, int, string) (json.RawMessage, error)
	Movements(context.Context, string, string, StockFilter) (json.RawMessage, error)
	CreateIngredient(context.Context, string, string, string, string) (json.RawMessage, error)
	Ingredients(context.Context, string, *string, *bool, int, string) (json.RawMessage, error)
	UpdateIngredient(context.Context, string, string, *string, *string, *bool) (json.RawMessage, error)
	EnableStock(context.Context, string, string, string, bool) (json.RawMessage, error)
	CreateMovement(context.Context, string, string, string, string, string, string, string, string, string) (json.RawMessage, error)
	ReverseMovement(context.Context, string, string, string, string, string, string) (json.RawMessage, error)
	Recipes(context.Context, string, *string) (json.RawMessage, error)
	CreateRecipe(context.Context, string, string, string, string, []byte) (json.RawMessage, error)
	Preview(context.Context, string, string, string) (json.RawMessage, error)
	Audit(context.Context, organization.AuditParams) error
}
type Transactions interface {
	Within(context.Context, string, string, func(Repository) error) error
}
type Service struct{ tx Transactions }

func New(tx Transactions) *Service { return &Service{tx: tx} }

type StockFilter struct {
	VariantID, IngredientID, OriginID, Type, From, To string
	Cursor                                            string
	Limit                                             int
}
type Operation struct {
	repo             Repository
	commerce, branch string
	actor            organization.Actor
}

func (s *Service) Within(ctx context.Context, user, commerce, branch string, operational bool, fn func(*Operation) error) error {
	for _, id := range []string{user, commerce, branch} {
		if !security.ValidID(id) {
			return apperror.New(apperror.Invalid, "Identificador inválido")
		}
	}
	user, commerce, branch = strings.ToLower(user), strings.ToLower(commerce), strings.ToLower(branch)
	return s.tx.Within(ctx, user, commerce, func(repo Repository) error {
		a, err := repo.Actor(ctx, organization.ActorParams{ComercioID: commerce, UsuarioID: user})
		if err != nil {
			return err
		}
		active, err := repo.BranchActive(ctx, commerce, branch)
		if err != nil {
			return err
		}
		if !active {
			return apperror.New(apperror.NotFound, "Sucursal no encontrada")
		}
		if operational {
			if a.Rol != "propietario" && a.Rol != "encargado" && a.Rol != "cajero" && a.Rol != "mozo" {
				return apperror.Forbidden()
			}
		}
		return fn(&Operation{repo: repo, commerce: commerce, branch: branch, actor: a})
	})
}
func (o *Operation) admin() error {
	if o.actor.Rol != "propietario" && o.actor.Rol != "encargado" {
		return apperror.Forbidden()
	}
	return nil
}

var decimal = regexp.MustCompile(`^(0|[1-9][0-9]{0,13})(\.[0-9]{1,6})?$`)

func amount(s string) bool { return decimal.MatchString(s) && strings.Trim(s, "0.") != "" }
func (o *Operation) Balances(ctx context.Context, search, kind *string, controlled *bool, limit int, cursor string) (json.RawMessage, error) {
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite debe estar entre 1 y 100")
	}
	return o.repo.Balances(ctx, o.commerce, o.branch, search, kind, controlled, limit, cursor)
}
func (o *Operation) Movements(ctx context.Context, f StockFilter) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if f.VariantID != "" && !security.ValidID(f.VariantID) {
		return nil, apperror.New(apperror.Invalid, "variante_id inválida")
	}
	if f.IngredientID != "" && !security.ValidID(f.IngredientID) {
		return nil, apperror.New(apperror.Invalid, "insumo_id inválido")
	}
	if f.OriginID != "" && !security.ValidID(f.OriginID) {
		return nil, apperror.New(apperror.Invalid, "origen_id inválido")
	}
	if f.Limit == 0 {
		f.Limit = 50
	}
	if f.Limit < 1 || f.Limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite debe estar entre 1 y 100")
	}
	return o.repo.Movements(ctx, o.commerce, o.branch, f)
}
func (o *Operation) Ingredients(ctx context.Context, search *string, active *bool, limit int, cursor string) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return nil, apperror.New(apperror.Invalid, "limite inválido")
	}
	return o.repo.Ingredients(ctx, o.commerce, search, active, limit, cursor)
}
func (o *Operation) CreateIngredient(ctx context.Context, name, unit, minimum string) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	name = strings.TrimSpace(name)
	unit = strings.TrimSpace(unit)
	if len([]rune(name)) < 1 || len([]rune(name)) > 120 || len([]rune(unit)) < 1 || len([]rune(unit)) > 30 {
		return nil, apperror.New(apperror.Invalid, "Nombre o unidad base inválidos")
	}
	if minimum == "" {
		minimum = "0"
	}
	if !decimal.MatchString(minimum) {
		return nil, apperror.New(apperror.Invalid, "Stock mínimo inválido")
	}
	v, e := o.repo.CreateIngredient(ctx, o.commerce, name, unit, minimum)
	if e == nil {
		e = o.audit(ctx, "insumo", v, "crear")
	}
	return v, e
}
func (o *Operation) UpdateIngredient(ctx context.Context, id string, name, minimum *string, active *bool) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !security.ValidID(id) {
		return nil, apperror.New(apperror.Invalid, "insumo_id inválido")
	}
	if name != nil {
		*name = strings.TrimSpace(*name)
		if len([]rune(*name)) < 1 || len([]rune(*name)) > 120 {
			return nil, apperror.New(apperror.Invalid, "Nombre inválido")
		}
	}
	if minimum != nil && !decimal.MatchString(*minimum) {
		return nil, apperror.New(apperror.Invalid, "Stock mínimo inválido")
	}
	v, e := o.repo.UpdateIngredient(ctx, o.commerce, id, name, minimum, active)
	if e == nil {
		e = o.audit(ctx, "insumo", v, "actualizar")
	}
	return v, e
}
func (o *Operation) EnableStock(ctx context.Context, variant string, on bool) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !security.ValidID(variant) {
		return nil, apperror.New(apperror.Invalid, "variante_id inválida")
	}
	v, e := o.repo.EnableStock(ctx, o.commerce, o.branch, variant, on)
	if e == nil {
		e = o.audit(ctx, "variante_producto", v, "control_stock")
	}
	return v, e
}
func (o *Operation) CreateMovement(ctx context.Context, variant, ingredient, kind, direction, qty, reason string) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if (variant == "") == (ingredient == "") || variant != "" && !security.ValidID(variant) || ingredient != "" && !security.ValidID(ingredient) || !amount(qty) || len([]rune(strings.TrimSpace(reason))) < 1 || len([]rune(reason)) > 500 || (kind != "entrada" && kind != "ajuste" && kind != "merma") || kind == "ajuste" && direction != "entrada" && direction != "salida" || kind != "ajuste" && direction != "" {
		return nil, apperror.New(apperror.Invalid, "Movimiento de stock inválido")
	}
	v, e := o.repo.CreateMovement(ctx, o.commerce, o.branch, variant, ingredient, kind, direction, qty, strings.TrimSpace(reason), o.actor.ID)
	if e == nil {
		e = o.audit(ctx, "movimiento_stock", v, "crear")
	}
	return v, e
}
func (o *Operation) ReverseMovement(ctx context.Context, movement, qty, reason string) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !security.ValidID(movement) || !amount(qty) || strings.TrimSpace(reason) == "" || len([]rune(reason)) > 500 {
		return nil, apperror.New(apperror.Invalid, "Reversión inválida")
	}
	v, e := o.repo.ReverseMovement(ctx, o.commerce, o.branch, movement, qty, strings.TrimSpace(reason), o.actor.ID)
	if e == nil {
		e = o.audit(ctx, "movimiento_stock", v, "revertir")
	}
	return v, e
}
func (o *Operation) Recipes(ctx context.Context, variant *string) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if variant != nil && !security.ValidID(*variant) {
		return nil, apperror.New(apperror.Invalid, "variante_id inválida")
	}
	return o.repo.Recipes(ctx, o.commerce, variant)
}
func (o *Operation) CreateRecipe(ctx context.Context, variant string, components []Component) (json.RawMessage, error) {
	if e := o.admin(); e != nil {
		return nil, e
	}
	if !security.ValidID(variant) || len(components) == 0 || len(components) > 100 {
		return nil, apperror.New(apperror.Invalid, "Receta inválida")
	}
	seen := map[string]bool{}
	for _, c := range components {
		if c.IngredientID == "" || !security.ValidID(c.IngredientID) || !amount(c.Quantity) || seen[c.key()] {
			return nil, apperror.New(apperror.Invalid, "Componente de receta inválido")
		}
		seen[c.key()] = true
	}
	data, _ := json.Marshal(components)
	v, e := o.repo.CreateRecipe(ctx, o.commerce, o.branch, variant, o.actor.ID, data)
	if e == nil {
		e = o.audit(ctx, "receta_version", v, "crear")
	}
	return v, e
}

type Component struct {
	ID           string `json:"id"`
	IngredientID string `json:"insumo_id"`
	Quantity     string `json:"cantidad"`
}

func (c Component) key() string { return c.IngredientID }
func (o *Operation) Preview(ctx context.Context, round string) (json.RawMessage, error) {
	if !security.ValidID(round) {
		return nil, apperror.New(apperror.Invalid, "ronda_id inválida")
	}
	return o.repo.Preview(ctx, o.commerce, o.branch, round)
}
func (o *Operation) audit(ctx context.Context, entity string, data json.RawMessage, action string) error {
	var obj struct {
		ID       string `json:"id"`
		Variante string `json:"variante_id"`
	}
	_ = json.Unmarshal(data, &obj)
	id := obj.ID
	if id == "" {
		id = obj.Variante
	}
	if id == "" {
		return errors.New("resource id missing from inventory result")
	}
	auditID, e := security.NewID()
	if e != nil {
		return e
	}
	return o.repo.Audit(ctx, organization.AuditParams{ID: auditID, ComercioID: o.commerce, SucursalID: o.branch, ActorID: o.actor.ID, Accion: action, Entidad: entity, EntidadID: id, Despues: data})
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
