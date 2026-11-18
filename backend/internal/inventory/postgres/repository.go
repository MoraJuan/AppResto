package postgres

import (
	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/inventory"
	"app-resto/backend/internal/organization"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/security"
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

type Transactions struct{ tx *database.Transactions }

func NewTransactions(tx *database.Transactions) *Transactions { return &Transactions{tx} }

type Repository struct {
	*orgpg.Repository
	q *db.Queries
}

func (t *Transactions) Within(ctx context.Context, user, commerce string, fn func(inventory.Repository) error) error {
	return t.tx.Within(ctx, user, commerce, func(q *db.Queries) error { return fn(&Repository{orgpg.NewRepository(q), q}) })
}
func id(v string) pgtype.UUID { x, _ := security.ID(v); return x }
func optText(v *string) pgtype.Text {
	if v == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *v, Valid: true}
}
func optBool(v *bool) pgtype.Bool {
	if v == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *v, Valid: true}
}
func raw(v any) (json.RawMessage, error) {
	switch x := v.(type) {
	case []byte:
		return json.RawMessage(x), nil
	case string:
		return json.RawMessage(x), nil
	default:
		b, e := json.Marshal(v)
		return json.RawMessage(b), e
	}
}
func (r *Repository) BranchActive(ctx context.Context, c, b string) (bool, error) {
	v, e := r.q.SucursalActiva(ctx, db.SucursalActivaParams{ComercioID: id(c), SucursalID: id(b)})
	return v, database.ApplicationError(e)
}
func (r *Repository) Balances(ctx context.Context, c, b string, search, kind *string, controlled *bool, limit int, cursor string) (json.RawMessage, error) {
	p := db.ListStockBalancesParams{ComercioID: id(c), SucursalID: id(b), Busqueda: optText(search), Tipo: optText(kind), SoloControlados: optBool(controlled), Limite: int32(limit + 1)}
	if cursor != "" {
		raw, e := base64.RawURLEncoding.DecodeString(cursor)
		if e != nil || !security.ValidID(string(raw)) {
			return nil, apperror.New(apperror.Invalid, "cursor inválido")
		}
		p.CursorID = id(string(raw))
	}
	rows, e := r.q.ListStockBalances(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	items := make([]map[string]any, 0, len(rows))
	for _, x := range rows {
		items = append(items, map[string]any{"id": x.SID, "variante_id": nullableValue(x.VarianteID), "insumo_id": nullableValue(x.InsumoID), "nombre": x.Nombre, "tipo": x.Tipo, "unidad": x.Unidad, "controla_stock": x.ControlaStock, "stock_minimo": x.StockMinimo, "saldo": x.Saldo})
	}
	var next any
	if more && len(rows) > 0 {
		next = base64.RawURLEncoding.EncodeToString([]byte(rows[len(rows)-1].SID))
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func nullableValue(v any) any {
	switch x := v.(type) {
	case string:
		if x == "" {
			return nil
		}
		return x
	case []byte:
		if len(x) == 0 {
			return nil
		}
		return string(x)
	default:
		return v
	}
}
func (r *Repository) Movements(ctx context.Context, c, b string, f inventory.StockFilter) (json.RawMessage, error) {
	p := db.ListStockMovementsParams{ComercioID: id(c), SucursalID: id(b), Limite: int32(f.Limit + 1)}
	if f.Cursor != "" {
		raw, e := base64.RawURLEncoding.DecodeString(f.Cursor)
		if e != nil {
			return nil, apperror.New(apperror.Invalid, "cursor inválido")
		}
		parts := strings.SplitN(string(raw), "|", 2)
		if len(parts) != 2 || !security.ValidID(parts[1]) {
			return nil, apperror.New(apperror.Invalid, "cursor inválido")
		}
		date, e := time.Parse(time.RFC3339Nano, parts[0])
		if e != nil {
			return nil, apperror.New(apperror.Invalid, "cursor inválido")
		}
		p.CursorFecha = pgtype.Timestamptz{Time: date, Valid: true}
		p.CursorID = id(parts[1])
	}
	if f.VariantID != "" {
		p.VarianteID = id(f.VariantID)
	}
	if f.IngredientID != "" {
		p.InsumoID = id(f.IngredientID)
	}
	if f.OriginID != "" {
		p.OrigenID = id(f.OriginID)
	}
	p.Tipo = optText(nonempty(f.Type))
	if f.From != "" {
		d, e := time.Parse("2006-01-02", f.From)
		if e != nil {
			return nil, database.ApplicationError(e)
		}
		p.Desde = pgtype.Date{Time: d, Valid: true}
	}
	if f.To != "" {
		d, e := time.Parse("2006-01-02", f.To)
		if e != nil {
			return nil, database.ApplicationError(e)
		}
		p.Hasta = pgtype.Date{Time: d, Valid: true}
	}
	v, e := r.q.ListStockMovements(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(v) > f.Limit
	if more {
		v = v[:f.Limit]
	}
	items := make([]map[string]any, 0, len(v))
	for _, x := range v {
		items = append(items, map[string]any{"id": security.String(x.ID), "item_stock_id": security.String(x.ItemStockID), "tipo": x.Tipo, "cantidad": x.MCantidad, "motivo": x.Motivo, "fecha": x.Fecha.Time.UTC().Format(time.RFC3339Nano), "origen_id": uuid(x.OrigenID), "item_pedido_id": uuid(x.ItemPedidoID), "componente_id": uuid(x.ComponenteID), "movimiento_original_id": uuid(x.MovimientoOriginalID), "costo_unitario": x.MCostoUnitario, "nombre": x.Nombre, "unidad": x.Unidad})
	}
	next := any(nil)
	if more && len(v) > 0 {
		last := v[len(v)-1]
		next = base64.RawURLEncoding.EncodeToString([]byte(last.Fecha.Time.UTC().Format(time.RFC3339Nano) + "|" + security.String(last.ID)))
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func nonempty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
func uuid(v pgtype.UUID) any {
	if !v.Valid {
		return nil
	}
	return security.String(v)
}
func (r *Repository) CreateIngredient(ctx context.Context, c, name, unit, minimum string) (json.RawMessage, error) {
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	v, e := r.q.CreateIngredient(ctx, db.CreateIngredientParams{ID: id(key), ComercioID: id(c), Nombre: name, UnidadBase: unit, StockMinimo: minimum})
	return v, database.ApplicationError(e)
}
func (r *Repository) Ingredients(ctx context.Context, c string, search *string, active *bool, limit int, cursor string) (json.RawMessage, error) {
	p := db.ListIngredientsParams{ComercioID: id(c), Busqueda: optText(search), Activo: optBool(active), Limite: int32(limit + 1)}
	if cursor != "" {
		b, e := base64.RawURLEncoding.DecodeString(cursor)
		if e != nil || !security.ValidID(string(b)) {
			return nil, apperror.New(apperror.Invalid, "cursor inválido")
		}
		p.CursorID = id(string(b))
	}
	rows, e := r.q.ListIngredients(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	items := make([]map[string]any, 0, len(rows))
	for _, x := range rows {
		items = append(items, map[string]any{"id": x.ID, "nombre": x.Nombre, "unidad_base": x.UnidadBase, "stock_minimo": x.StockMinimo, "activo": x.Activo, "creado_en": x.CreadoEn.Time.UTC().Format(time.RFC3339Nano)})
	}
	var next any
	if more && len(rows) > 0 {
		next = base64.RawURLEncoding.EncodeToString([]byte(rows[len(rows)-1].ID))
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func (r *Repository) UpdateIngredient(ctx context.Context, c, key string, name, minimum *string, active *bool) (json.RawMessage, error) {
	v, e := r.q.UpdateIngredient(ctx, db.UpdateIngredientParams{Nombre: optText(name), StockMinimo: optText(minimum), Activo: optBool(active), ComercioID: id(c), ID: id(key)})
	return v, database.ApplicationError(e)
}
func (r *Repository) EnableStock(ctx context.Context, c, b, variant string, on bool) (json.RawMessage, error) {
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	v, e := r.q.EnableVariantStock(ctx, db.EnableVariantStockParams{ControlaStock: on, ComercioID: id(c), VarianteID: id(variant), StockID: id(key), SucursalID: id(b)})
	return v, database.ApplicationError(e)
}
func (r *Repository) CreateMovement(ctx context.Context, c, b, variant, ingredient, kind, direction, qty, reason, actor string) (json.RawMessage, error) {
	stock, e := security.NewID()
	if e != nil {
		return nil, e
	}
	var item pgtype.UUID
	if variant != "" {
		item, e = r.q.CreateStockItemForVariant(ctx, db.CreateStockItemForVariantParams{ID: id(stock), ComercioID: id(c), SucursalID: id(b), VarianteID: id(variant)})
	} else {
		item, e = r.q.CreateStockItemForIngredient(ctx, db.CreateStockItemForIngredientParams{ID: id(stock), ComercioID: id(c), SucursalID: id(b), InsumoID: id(ingredient)})
	}
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	v, e := r.q.InsertManualStockMovement(ctx, db.InsertManualStockMovementParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), Tipo: kind, Direccion: direction, Cantidad: qty, Motivo: reason, ActorID: id(actor), ItemStockID: item})
	return v, database.ApplicationError(e)
}
func (r *Repository) ReverseMovement(ctx context.Context, c, b, movement, qty, reason, actor string) (json.RawMessage, error) {
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	v, e := r.q.InsertStockReversal(ctx, db.InsertStockReversalParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), MovimientoID: id(movement), Cantidad: qty, Motivo: reason, ActorID: id(actor)})
	return v, database.ApplicationError(e)
}
func (r *Repository) Recipes(ctx context.Context, c string, variant *string) (json.RawMessage, error) {
	v, e := r.q.ListRecipes(ctx, db.ListRecipesParams{ComercioID: id(c), VarianteID: optID(variant)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return raw(v)
}
func optID(v *string) pgtype.UUID {
	if v == nil {
		return pgtype.UUID{}
	}
	return id(*v)
}
func (r *Repository) CreateRecipe(ctx context.Context, c, b, variant, actor string, components []byte) (json.RawMessage, error) {
	var in []inventory.Component
	if e := json.Unmarshal(components, &in); e != nil {
		return nil, e
	}
	for i := range in {
		key, e := security.NewID()
		if e != nil {
			return nil, e
		}
		in[i].ID = key
	}
	body, _ := json.Marshal(in)
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	if _, e = r.q.LockRecipeVariant(ctx, db.LockRecipeVariantParams{ComercioID: id(c), VarianteID: id(variant)}); e != nil {
		return nil, database.ApplicationError(e)
	}
	if e = r.q.DeactivateRecipeVersions(ctx, db.DeactivateRecipeVersionsParams{ComercioID: id(c), VarianteID: id(variant)}); e != nil {
		return nil, database.ApplicationError(e)
	}
	v, e := r.q.CreateRecipeVersion(ctx, db.CreateRecipeVersionParams{ComercioID: id(c), VarianteID: id(variant), ID: id(key), ActorID: id(actor)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	var created struct {
		ID string `json:"id"`
	}
	if e = json.Unmarshal(v, &created); e != nil {
		return nil, e
	}
	if _, e = r.q.InsertRecipeComponents(ctx, db.InsertRecipeComponentsParams{ComercioID: id(c), RecetaID: id(created.ID), Componentes: body}); e != nil {
		return nil, database.ApplicationError(e)
	}
	_ = b
	return v, nil
}
func (r *Repository) Preview(ctx context.Context, c, b, round string) (json.RawMessage, error) {
	v, e := r.q.PreviewRoundStock(ctx, db.PreviewRoundStockParams{ComercioID: id(c), SucursalID: id(b), RondaID: id(round)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return raw(v)
}
func (r *Repository) Audit(ctx context.Context, p organization.AuditParams) error {
	return r.Repository.Audit(ctx, p)
}
