package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/orders"
	"app-resto/backend/internal/security"
)

func (s *business) orderRoutes(m *http.ServeMux) {
	base := "/api/v1/comercios/{comercio_id}/sucursales/{sucursal_id}"
	m.HandleFunc("GET "+base+"/salones", s.orderProtected(false, s.listSalons))
	m.HandleFunc("POST "+base+"/salones", s.orderProtected(true, s.createSalon))
	m.HandleFunc("PATCH "+base+"/salones/{id}", s.orderProtected(true, s.patchSalon))
	m.HandleFunc("PUT "+base+"/salones/{id}/plano", s.orderProtected(true, s.saveLayout))
	m.HandleFunc("GET "+base+"/mesas", s.orderProtected(false, s.listTables))
	m.HandleFunc("POST "+base+"/mesas", s.orderProtected(true, s.createTable))
	m.HandleFunc("PATCH "+base+"/mesas/{id}", s.orderProtected(true, s.patchTable))
	m.HandleFunc("GET "+base+"/pedidos", s.orderProtected(false, s.listOrders))
	m.HandleFunc("POST "+base+"/pedidos", s.orderProtected(true, s.createOrder))
	m.HandleFunc("GET "+base+"/pedidos/{id}", s.orderProtected(false, s.getOrder))
	m.HandleFunc("PATCH "+base+"/pedidos/{id}", s.orderProtected(true, s.patchOrder))
	m.HandleFunc("POST "+base+"/pedidos/{id}/items", s.orderProtected(true, s.addItem))
	m.HandleFunc("PATCH "+base+"/pedidos/{id}/items/{item_id}", s.orderProtected(true, s.patchItem))
	m.HandleFunc("POST "+base+"/pedidos/{id}/items/{item_id}/anular", s.orderProtected(true, s.voidItem))
	m.HandleFunc("POST "+base+"/pedidos/{id}/cancelar", s.orderProtected(true, s.cancelOrder))
	m.HandleFunc("PUT "+base+"/pedidos/{id}/borrador", s.orderProtected(true, s.saveDraft))
	m.HandleFunc("POST "+base+"/pedidos/{id}/confirmar", s.orderProtected(true, s.confirmRound))
	m.HandleFunc("POST "+base+"/pedidos/{id}/solicitar-cuenta", s.orderProtected(true, s.requestAccount))
	m.HandleFunc("GET "+base+"/comandas", s.orderProtected(false, s.listCommands))
	m.HandleFunc("PATCH "+base+"/comandas/{id}/items/{item_id}", s.orderProtected(true, s.updateKitchenState))
	m.HandleFunc("GET "+base+"/caja/actual", s.orderProtected(false, s.currentCash))
	m.HandleFunc("POST "+base+"/caja/abrir", s.orderProtected(true, s.openCash))
	m.HandleFunc("POST "+base+"/caja/cerrar", s.orderProtected(true, s.closeCash))
	m.HandleFunc("POST "+base+"/pedidos/{id}/cuenta/confirmar", s.orderProtected(true, s.confirmAccount))
	m.HandleFunc("POST "+base+"/pedidos/{id}/pagos", s.orderProtected(true, s.processPayments))
}

type orderOp func(context.Context, *orders.Operation, scope, http.ResponseWriter, *http.Request) (any, int, error)

func (s *business) orderProtected(write bool, op orderOp) http.HandlerFunc {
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
		var data any
		var status int
		e = s.orders.Within(ctx, sc.user.ID, r.PathValue("comercio_id"), r.PathValue("sucursal_id"), func(o *orders.Operation) error { var x error; data, status, x = op(ctx, o, sc, w, r); return x })
		if e != nil {
			s.failure(w, e)
			return
		}
		writeJSON(w, status, data)
	}
}
func writeJSON(w http.ResponseWriter, status int, data any) {
	if status == 204 {
		w.WriteHeader(status)
		return
	}
	write(w, status, data)
}
func (s *business) listTables(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, _ *http.Request) (any, int, error) {
	v, e := o.Tables(ctx)
	return v, 200, e
}
func (s *business) createTable(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, 0, e
	}
	var q struct {
		Numero    int     `json:"numero"`
		Capacidad int     `json:"capacidad"`
		Estado    string  `json:"estado_servicio"`
		Activo    *bool   `json:"activo"`
		SalonID   *string `json:"salon_id"`
		Nombre    *string `json:"nombre"`
		X         int     `json:"x"`
		Y         int     `json:"y"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, 0, e
	}
	if q.Estado == "" {
		q.Estado = "habilitada"
	}
	active := true
	if q.Activo != nil {
		active = *q.Activo
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		x, err := o.CreateTable(ctx, id, q.Numero, q.Capacidad, q.Estado, active, q.SalonID, q.Nombre, q.X, q.Y)
		return x, 201, err
	})
	return data, status, e
}
func (s *business) patchTable(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, 0, e
	}
	id := r.PathValue("id")
	var q struct {
		Numero    *int            `json:"numero"`
		Capacidad *int            `json:"capacidad"`
		Estado    *string         `json:"estado_servicio"`
		Activo    *bool           `json:"activo"`
		SalonID   *string         `json:"salon_id"`
		Nombre    json.RawMessage `json:"nombre"`
		X         *int            `json:"x"`
		Y         *int            `json:"y"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	name, e := textChange(q.Nombre)
	if e != nil {
		return nil, 0, e
	}
	var np *string
	if name.Set {
		np = name.Value
		if np == nil {
			empty := ""
			np = &empty
		}
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.UpdateTable(ctx, id, q.Numero, q.Capacidad, q.Estado, q.Activo, q.SalonID, np, q.X, q.Y)
		return v, 200, x
	})
	return data, status, e
}

func (s *business) listSalons(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, _ *http.Request) (any, int, error) {
	v, e := o.Salons(ctx)
	return v, 200, e
}
func (s *business) createSalon(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Name  string `json:"nombre"`
		Orden int    `json:"orden"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) { v, x := o.CreateSalon(ctx, id, q.Name, q.Orden); return v, 201, x })
}
func (s *business) patchSalon(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Name   *string `json:"nombre"`
		Orden  *int    `json:"orden"`
		Activo *bool   `json:"activo"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.UpdateSalon(ctx, r.PathValue("id"), q.Name, q.Orden, q.Activo)
		return v, 200, x
	})
}
func (s *business) saveLayout(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64                `json:"version_esperada"`
		Mesas   []orders.LayoutTable `json:"mesas"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.SaveLayout(ctx, r.PathValue("id"), q.Version, q.Mesas)
		return v, 200, x
	})
}
func (s *business) saveDraft(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64              `json:"version_esperada"`
		Items   []orders.DraftItem `json:"items"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	for i := range q.Items {
		if q.Items[i].ID == "" {
			id, e := security.NewID()
			if e != nil {
				return nil, 0, e
			}
			q.Items[i].ID = id
		}
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, e := o.SaveDraft(ctx, r.PathValue("id"), q.Version, q.Items)
		return v, 200, e
	})
}
func (s *business) confirmRound(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64 `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) { v, e := o.ConfirmRound(ctx, r.PathValue("id"), q.Version); return v, 200, e })
}
func (s *business) requestAccount(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64 `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, e := o.RequestAccount(ctx, r.PathValue("id"), q.Version)
		return v, 200, e
	})
}
func (s *business) listCommands(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	state := queryOption(r, "estado_cocina")
	if state != nil && *state != "pendiente" && *state != "en_preparacion" && *state != "listo" && *state != "entregado" && *state != "cancelado" {
		return nil, 0, invalid("Filtro de cocina inválido")
	}
	v, e := o.KitchenCommands(ctx, state)
	return v, 200, e
}
func (s *business) updateKitchenState(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		State   string `json:"estado_cocina"`
		Version int64  `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, e := o.UpdateKitchenState(ctx, r.PathValue("id"), r.PathValue("item_id"), q.State, q.Version)
		return v, 200, e
	})
}
func (s *business) currentCash(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, _ *http.Request) (any, int, error) {
	v, e := o.CurrentCash(ctx)
	return v, 200, e
}
func (s *business) openCash(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Initial string `json:"saldo_inicial"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) { v, x := o.OpenCash(ctx, id, q.Initial); return v, 201, x })
}
func (s *business) closeCash(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Declared string `json:"efectivo_declarado"`
		Version  int64  `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) { v, x := o.CloseCash(ctx, q.Declared, q.Version); return v, 200, x })
}
func (s *business) confirmAccount(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64 `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.ConfirmAccount(ctx, r.PathValue("id"), q.Version)
		return json.RawMessage(v), 200, x
	})
}
func (s *business) processPayments(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version  int64                 `json:"version_esperada"`
		Payments []orders.PaymentInput `json:"pagos"`
		Close    bool                  `json:"cerrar"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.ProcessPayments(ctx, r.PathValue("id"), q.Version, q.Payments, q.Close)
		return json.RawMessage(v), 200, x
	})
}
func (s *business) listOrders(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	state, channel, table := queryOption(r, "estado"), queryOption(r, "canal"), queryOption(r, "mesa_id")
	if state != nil && *state != "abierto" && *state != "cerrado" && *state != "cancelado" || channel != nil && *channel != "salon" && *channel != "mostrador" && *channel != "retiro" || table != nil && !security.ValidID(*table) {
		return nil, 0, invalid("Filtro de pedido inválido")
	}
	v, e := o.ListOrders(ctx, state, channel, table)
	return v, 200, e
}
func queryOption(r *http.Request, k string) *string {
	v := strings.TrimSpace(r.URL.Query().Get(k))
	if v == "" {
		return nil
	}
	return &v
}
func (s *business) getOrder(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	v, e := o.Order(ctx, r.PathValue("id"))
	return v, 200, e
}

type orderBody struct {
	Canal         string  `json:"canal"`
	MesaID        *string `json:"mesa_id"`
	Comensales    int     `json:"comensales"`
	CamareroID    *string `json:"camarero_id"`
	Nombre        *string `json:"nombre_contacto"`
	Telefono      *string `json:"telefono_contacto"`
	Observaciones *string `json:"observaciones"`
	Version       int64   `json:"version_esperada"`
	Variante      string  `json:"variante_id"`
	Cantidad      string  `json:"cantidad"`
	Motivo        string  `json:"motivo"`
	Numero        int     `json:"numero"`
	Capacidad     int     `json:"capacidad"`
	Estado        string  `json:"estado_servicio"`
	Activo        *bool   `json:"activo"`
}

func parseVersion(v int64) (int64, error) {
	if v < 1 {
		return 0, invalid("version_esperada es obligatoria")
	}
	return v, nil
}
func (s *business) createOrder(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, 0, e
	}
	var q orderBody
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	if q.Comensales == 0 {
		q.Comensales = 1
	} // Compatible with callers predating the required salon field.
	id, e := security.NewID()
	if e != nil {
		return nil, 0, e
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.CreateOrder(ctx, id, q.Canal, q.MesaID, q.Nombre, q.Telefono, q.Observaciones, q.Comensales, q.CamareroID)
		return v, 201, x
	})
	return data, status, e
}
func (s *business) patchOrder(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, 0, e
	}
	var q struct {
		Name    json.RawMessage `json:"nombre_contacto"`
		Phone   json.RawMessage `json:"telefono_contacto"`
		Notes   json.RawMessage `json:"observaciones"`
		Version int64           `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	version, e := parseVersion(q.Version)
	if e != nil {
		return nil, 0, e
	}
	name, e := textChange(q.Name)
	if e != nil {
		return nil, 0, e
	}
	phone, e := textChange(q.Phone)
	if e != nil {
		return nil, 0, e
	}
	notes, e := textChange(q.Notes)
	if e != nil {
		return nil, 0, e
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.UpdateOrder(ctx, r.PathValue("id"), version, name, phone, notes)
		return v, 200, x
	})
	return data, status, e
}
func (s *business) addItem(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, 0, e
	}
	var q orderBody
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	version, e := parseVersion(q.Version)
	if e != nil {
		return nil, 0, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, 0, e
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.AddItem(ctx, r.PathValue("id"), id, q.Variante, q.Cantidad, version, q.Observaciones)
		return v, 201, x
	})
	return data, status, e
}
func (s *business) patchItem(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, 0, e
	}
	var q struct {
		Quantity string          `json:"cantidad"`
		Notes    json.RawMessage `json:"observaciones"`
		Version  int64           `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	version, e := parseVersion(q.Version)
	if e != nil {
		return nil, 0, e
	}
	notes, e := textChange(q.Notes)
	if e != nil {
		return nil, 0, e
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.UpdateItem(ctx, r.PathValue("id"), r.PathValue("item_id"), version, q.Quantity, notes)
		return v, 200, x
	})
	return data, status, e
}
func (s *business) voidItem(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireOrderWrite(); e != nil {
		return nil, 0, e
	}
	var q orderBody
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	version, e := parseVersion(q.Version)
	if e != nil {
		return nil, 0, e
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.VoidItem(ctx, r.PathValue("id"), r.PathValue("item_id"), version, q.Motivo)
		return v, 200, x
	})
	return data, status, e
}
func (s *business) cancelOrder(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if e := o.RequireTableAdmin(); e != nil {
		return nil, 0, e
	}
	var q orderBody
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	version, e := parseVersion(q.Version)
	if e != nil {
		return nil, 0, e
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.CancelOrder(ctx, r.PathValue("id"), version, q.Motivo)
		return v, 200, x
	})
	return data, status, e
}

type requiredIdempotent interface {
	Idempotent(context.Context, idempotency.Key, func() (any, int, error)) (any, int, error)
}

func executeRequiredIdempotent(ctx context.Context, w http.ResponseWriter, r *http.Request, o requiredIdempotent, action func() (any, int, error)) (any, int, error) {
	values := r.Header.Values("Idempotency-Key")
	if len(values) != 1 || !idempotency.ValidKey(values[0]) {
		return nil, 0, invalid("Idempotency-Key es obligatoria y debe ser válida")
	}
	return executeIdempotent(ctx, w, r, o, action)
}
