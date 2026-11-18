package httpapi

import (
	"app-resto/backend/internal/inventory"
	"app-resto/backend/internal/security"
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type inventoryAction func(context.Context, *inventory.Operation, *http.Request, http.ResponseWriter) (any, int, error)

func (s *business) inventoryRoutes(m *http.ServeMux) {
	base := "/api/v1/comercios/{comercio_id}/sucursales/{sucursal_id}"
	m.HandleFunc("GET "+base+"/stock", s.inventoryProtected(false, false, s.stockBalances))
	m.HandleFunc("GET "+base+"/stock/movimientos", s.inventoryProtected(false, false, s.stockMovements))
	m.HandleFunc("POST "+base+"/stock/movimientos", s.inventoryProtected(true, false, s.createStockMovement))
	m.HandleFunc("POST "+base+"/stock/reversiones", s.inventoryProtected(true, false, s.reverseStockMovement))
	m.HandleFunc("PUT "+base+"/catalogo/variantes/{variante_id}/control-stock", s.inventoryProtected(true, false, s.toggleStock))
	m.HandleFunc("GET "+base+"/insumos", s.inventoryProtected(false, false, s.listIngredients))
	m.HandleFunc("POST "+base+"/insumos", s.inventoryProtected(true, false, s.createIngredient))
	m.HandleFunc("PATCH "+base+"/insumos/{insumo_id}", s.inventoryProtected(true, false, s.updateIngredient))
	m.HandleFunc("GET "+base+"/recetas", s.inventoryProtected(false, false, s.listRecipes))
	m.HandleFunc("POST "+base+"/recetas", s.inventoryProtected(true, false, s.createRecipe))
	m.HandleFunc("POST "+base+"/rondas/{ronda_id}/preview-stock", s.inventoryProtected(false, true, s.previewStock))
}
func (s *business) inventoryProtected(write, operational bool, action inventoryAction) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if write && !s.origin(r) {
			s.failure(w, denied())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		sc, e := s.authenticated(ctx, r)
		if e != nil {
			s.failure(w, e)
			return
		}
		if write && !security.CSRFValid(sc.token, r.Header.Get("X-CSRF-Token")) {
			s.failure(w, denied())
			return
		}
		for _, key := range []string{"comercio_id", "sucursal_id", "variante_id", "insumo_id", "ronda_id"} {
			value := r.PathValue(key)
			if value != "" && !security.ValidID(value) {
				s.failure(w, invalid("Identificador inválido"))
				return
			}
			if value != "" {
				r.SetPathValue(key, strings.ToLower(value))
			}
		}
		var data any
		var status int
		e = s.inventory.Within(ctx, sc.user.ID, r.PathValue("comercio_id"), r.PathValue("sucursal_id"), operational, func(o *inventory.Operation) error {
			run := func() (any, int, error) { return action(ctx, o, r, w) }
			if write {
				var x error
				data, status, x = executeRequiredIdempotent(ctx, w, r, o, run)
				return x
			}
			var x error
			data, status, x = run()
			return x
		})
		if e != nil {
			s.failure(w, e)
			return
		}
		writeJSON(w, status, data)
	}
}
func (s *business) stockBalances(ctx context.Context, o *inventory.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	q := r.URL.Query()
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	cursorValue := ""
	if cursor != nil {
		cursorValue = *cursor
	}
	search, kind := queryOption(r, "busqueda"), queryOption(r, "tipo")
	var control *bool
	if x := q.Get("solo_controlados"); x != "" {
		v, e := strconv.ParseBool(x)
		if e != nil {
			return nil, 0, invalid("solo_controlados inválido")
		}
		control = &v
	}
	if kind != nil && *kind != "reventa" && *kind != "ingrediente" {
		return nil, 0, invalid("tipo inválido")
	}
	v, e := o.Balances(ctx, search, kind, control, limit, cursorValue)
	return v, 200, e
}
func (s *business) stockMovements(ctx context.Context, o *inventory.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	q := r.URL.Query()
	limit := 50
	if x := q.Get("limite"); x != "" {
		n, e := strconv.Atoi(x)
		if e != nil {
			return nil, 0, invalid("limite inválido")
		}
		limit = n
	}
	f := inventory.StockFilter{Type: q.Get("tipo"), From: q.Get("desde"), To: q.Get("hasta"), IngredientID: q.Get("insumo_id"), OriginID: q.Get("origen_id"), Limit: limit}
	if x := q.Get("cursor"); x != "" {
		f.Cursor = x
	}
	if v := q.Get("variante_id"); v != "" {
		f.VariantID = v
	}
	if f.Type != "" && f.Type != "entrada" && f.Type != "ajuste" && f.Type != "merma" && f.Type != "venta" && f.Type != "consumo_receta" && f.Type != "compra" && f.Type != "reversion" {
		return nil, 0, invalid("tipo inválido")
	}
	for _, d := range []string{f.From, f.To} {
		if d != "" {
			if _, e := time.Parse("2006-01-02", d); e != nil {
				return nil, 0, invalid("Fecha inválida; use YYYY-MM-DD")
			}
		}
	}
	v, e := o.Movements(ctx, f)
	return v, 200, e
}
func (s *business) createStockMovement(ctx context.Context, o *inventory.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var q struct {
		Variant    string `json:"variante_id"`
		Ingredient string `json:"insumo_id"`
		Type       string `json:"tipo"`
		Direction  string `json:"direccion"`
		Quantity   string `json:"cantidad"`
		Reason     string `json:"motivo"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	v, e := o.CreateMovement(ctx, q.Variant, q.Ingredient, q.Type, q.Direction, q.Quantity, q.Reason)
	return v, 201, e
}
func (s *business) reverseStockMovement(ctx context.Context, o *inventory.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var q struct {
		Movement string `json:"movimiento_id"`
		Quantity string `json:"cantidad"`
		Reason   string `json:"motivo"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	v, e := o.ReverseMovement(ctx, q.Movement, q.Quantity, q.Reason)
	return v, 201, e
}
func (s *business) toggleStock(ctx context.Context, o *inventory.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var q struct {
		Enabled *bool `json:"controla_stock"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	if q.Enabled == nil {
		return nil, 0, invalid("controla_stock es obligatorio")
	}
	v, e := o.EnableStock(ctx, r.PathValue("variante_id"), *q.Enabled)
	return v, 200, e
}
func (s *business) listIngredients(ctx context.Context, o *inventory.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	cursorValue := ""
	if cursor != nil {
		cursorValue = *cursor
	}
	search := queryOption(r, "busqueda")
	var active *bool
	if x := r.URL.Query().Get("activo"); x != "" {
		v, e := strconv.ParseBool(x)
		if e != nil {
			return nil, 0, invalid("activo inválido")
		}
		active = &v
	}
	v, e := o.Ingredients(ctx, search, active, limit, cursorValue)
	return v, 200, e
}
func (s *business) createIngredient(ctx context.Context, o *inventory.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var q struct {
		Name    string `json:"nombre"`
		Unit    string `json:"unidad_base"`
		Minimum string `json:"stock_minimo"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	v, e := o.CreateIngredient(ctx, q.Name, q.Unit, q.Minimum)
	return v, 201, e
}
func (s *business) updateIngredient(ctx context.Context, o *inventory.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var q struct {
		Name    *string `json:"nombre"`
		Minimum *string `json:"stock_minimo"`
		Active  *bool   `json:"activo"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	v, e := o.UpdateIngredient(ctx, r.PathValue("insumo_id"), q.Name, q.Minimum, q.Active)
	return v, 200, e
}
func (s *business) listRecipes(ctx context.Context, o *inventory.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	variant := queryOption(r, "variante_id")
	v, e := o.Recipes(ctx, variant)
	return v, 200, e
}
func (s *business) createRecipe(ctx context.Context, o *inventory.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var q struct {
		Variant    string                `json:"variante_id"`
		Components []inventory.Component `json:"componentes"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	v, e := o.CreateRecipe(ctx, q.Variant, q.Components)
	return v, 201, e
}
func (s *business) previewStock(ctx context.Context, o *inventory.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	v, e := o.Preview(ctx, r.PathValue("ronda_id"))
	return v, 200, e
}

var _ idempotentOperation = (*inventory.Operation)(nil)
