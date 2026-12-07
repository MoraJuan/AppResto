package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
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
	m.HandleFunc("GET "+base+"/ventas", s.orderProtected(false, s.listSales))
	m.HandleFunc("GET "+base+"/ventas/{id}", s.orderProtected(false, s.getSale))
	m.HandleFunc("GET "+base+"/pagos", s.orderProtected(false, s.listPayments))
	m.HandleFunc("GET "+base+"/pagos/{id}", s.orderProtected(false, s.getPayment))
	m.HandleFunc("POST "+base+"/pagos/{id}/reembolsos", s.orderProtected(true, s.refundPayment))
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
	m.HandleFunc("GET "+base+"/caja/cajas", s.orderProtected(false, s.listCashBoxes))
	m.HandleFunc("GET "+base+"/caja/sesiones", s.orderProtected(false, s.listCashSessions))
	m.HandleFunc("GET "+base+"/caja/sesiones/{id}", s.orderProtected(false, s.getCashSession))
	m.HandleFunc("POST "+base+"/caja/abrir", s.orderProtected(true, s.openCash))
	m.HandleFunc("POST "+base+"/caja/cerrar", s.orderProtected(true, s.closeCash))
	m.HandleFunc("POST "+base+"/caja/movimientos", s.orderProtected(true, s.registerCashMovement))
	m.HandleFunc("POST "+base+"/pedidos/{id}/cuenta/confirmar", s.orderProtected(true, s.confirmAccount))
	m.HandleFunc("POST "+base+"/pedidos/{id}/pagos", s.orderProtected(true, s.processPayments))
	m.HandleFunc("POST "+base+"/pedidos/{id}/cuentas", s.orderProtected(true, s.createAccount))
	m.HandleFunc("PUT "+base+"/pedidos/{id}/cuentas/{cuenta_id}/asignaciones", s.orderProtected(true, s.saveAssignments))
	m.HandleFunc("POST "+base+"/pedidos/{id}/cuentas/{cuenta_id}/confirmar", s.orderProtected(true, s.confirmSpecificAccount))
	m.HandleFunc("POST "+base+"/pedidos/{id}/cuentas/{cuenta_id}/pagos", s.orderProtected(true, s.processPayments))
	m.HandleFunc("POST "+base+"/pedidos/{origen_id}/traslados", s.orderProtected(true, s.transferConsumption))
	s.expenseRoutes(m, base)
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
		Ancho     *int    `json:"ancho"`
		Alto      *int    `json:"alto"`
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
	width, height := 1, 1
	if q.Ancho != nil { width = *q.Ancho }
	if q.Alto != nil { height = *q.Alto }
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		x, err := o.CreateTable(ctx, id, q.Numero, q.Capacidad, q.Estado, active, q.SalonID, q.Nombre, q.X, q.Y, width, height)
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
		Ancho     *int            `json:"ancho"`
		Alto      *int            `json:"alto"`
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
		v, x := o.UpdateTable(ctx, id, q.Numero, q.Capacidad, q.Estado, q.Activo, q.SalonID, np, q.X, q.Y, q.Ancho, q.Alto)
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
	sector := queryOption(r, "sector_id")
	if sector != nil && !security.ValidID(*sector) {
		return nil, 0, invalid("sector_id inválido")
	}
	if state != nil && *state != "pendiente" && *state != "en_preparacion" && *state != "listo" && *state != "entregado" && *state != "cancelado" {
		return nil, 0, invalid("Filtro de cocina inválido")
	}
	v, e := o.KitchenCommands(ctx, state, sector)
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
func (s *business) listCashBoxes(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, _ *http.Request) (any, int, error) {
	v, e := o.CashBoxes(ctx)
	return v, 200, e
}
func (s *business) openCash(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Initial string  `json:"saldo_inicial"`
		Box     *string `json:"caja_id"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	id, e := security.NewID()
	if e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) { v, x := o.OpenCash(ctx, id, q.Initial, q.Box); return v, 201, x })
}
func (s *business) closeCash(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Declared  string `json:"efectivo_declarado"`
		Version   int64  `json:"version_esperada"`
		SessionID string `json:"sesion_id"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.CloseCash(ctx, q.Declared, q.SessionID, q.Version)
		return v, 200, x
	})
}

func (s *business) registerCashMovement(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	if err := requireWriteKey(r); err != nil {
		return nil, 0, err
	}
	var q struct {
		SessionID string `json:"sesion_id"`
		Version   int64  `json:"version_esperada"`
		Type      string `json:"tipo"`
		MediumID  string `json:"medio_id"`
		Amount    string `json:"importe"`
		Reason    string `json:"motivo"`
		Reference string `json:"referencia"`
	}
	if err := decode(w, r, &q); err != nil {
		return nil, 0, err
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, err := o.RegisterCashMovement(ctx, q.SessionID, q.MediumID, q.Type, q.Amount, q.Reason, q.Reference, q.Version)
		return v, http.StatusCreated, err
	})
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
func (s *business) createAccount(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64  `json:"version_esperada_pedido"`
		Label   string `json:"etiqueta"`
		Diner   *int   `json:"comensal_nro"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.CreateAccount(ctx, r.PathValue("id"), q.Label, q.Diner, q.Version)
		return json.RawMessage(v), 201, x
	})
}
func (s *business) saveAssignments(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64                    `json:"version_esperada"`
		Items   []orders.AllocationInput `json:"items"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.SaveAssignments(ctx, r.PathValue("id"), r.PathValue("cuenta_id"), q.Version, q.Items)
		return json.RawMessage(v), 200, x
	})
}
func (s *business) confirmSpecificAccount(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		Version int64 `json:"version_esperada"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.ConfirmAccountByID(ctx, r.PathValue("id"), r.PathValue("cuenta_id"), q.Version)
		return json.RawMessage(v), 200, x
	})
}
func (s *business) transferConsumption(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q struct {
		VersionSource        int64                      `json:"version_esperada_origen"`
		VersionDestination   int64                      `json:"version_esperada_destino"`
		DestinationID        string                     `json:"pedido_destino_id"`
		SourceAccountID      string                     `json:"cuenta_origen_id"`
		DestinationAccountID string                     `json:"cuenta_destino_id"`
		Reason               string                     `json:"motivo"`
		Items                []orders.TransferItemInput `json:"items"`
	}
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	for i := range q.Items {
		if q.Items[i].SourceAccountID == "" {
			q.Items[i].SourceAccountID = q.SourceAccountID
		}
		if q.Items[i].DestinationAccountID == "" {
			q.Items[i].DestinationAccountID = q.DestinationAccountID
		}
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.TransferConsumption(ctx, r.PathValue("origen_id"), q.DestinationID, q.SourceAccountID, q.DestinationAccountID, q.Reason, q.VersionSource, q.VersionDestination, q.Items)
		return json.RawMessage(v), 201, x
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
		v, x := o.ProcessPayments(ctx, r.PathValue("id"), r.PathValue("cuenta_id"), q.Version, q.Payments, q.Close)
		return json.RawMessage(v), 200, x
	})
}
func (s *business) refundPayment(ctx context.Context, o *orders.Operation, _ scope, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var q orders.RefundInput
	if e := decode(w, r, &q); e != nil {
		return nil, 0, e
	}
	return executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.RefundPayment(ctx, r.PathValue("id"), q)
		return json.RawMessage(v), http.StatusCreated, x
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

func historyFilter(r *http.Request) (orders.ReadFilter, error) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) > 120 {
		return orders.ReadFilter{}, invalid("Filtro de búsqueda demasiado largo")
	}
	page, size := 1, 20
	var err error
	if raw := r.URL.Query().Get("page"); raw != "" {
		page, err = strconv.Atoi(raw)
		if err != nil || page < 1 || page > 1000000 {
			return orders.ReadFilter{}, invalid("page inválido")
		}
	}
	if raw := r.URL.Query().Get("page_size"); raw != "" {
		size, err = strconv.Atoi(raw)
		if err != nil || size < 1 || size > 100 {
			return orders.ReadFilter{}, invalid("page_size debe estar entre 1 y 100")
		}
	}
	f := orders.ReadFilter{Q: q, State: strings.TrimSpace(r.URL.Query().Get("estado")), Channel: strings.TrimSpace(r.URL.Query().Get("canal")), Medium: strings.TrimSpace(r.URL.Query().Get("medio")), MediumID: strings.TrimSpace(r.URL.Query().Get("medio_id")), From: strings.TrimSpace(r.URL.Query().Get("desde")), Until: strings.TrimSpace(r.URL.Query().Get("hasta")), Page: page, PageSize: size}
	if f.MediumID != "" && !security.ValidID(f.MediumID) {
		return orders.ReadFilter{}, invalid("medio_id inválido")
	}
	for _, d := range []string{f.From, f.Until} {
		if d != "" {
			t, e := time.Parse("2006-01-02", d)
			if e != nil || t.Format("2006-01-02") != d {
				return orders.ReadFilter{}, invalid("Las fechas deben usar YYYY-MM-DD")
			}
		}
	}
	if f.From != "" && f.Until != "" && f.From > f.Until {
		return orders.ReadFilter{}, invalid("desde no puede ser posterior a hasta")
	}
	return f, nil
}
func (s *business) listSales(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	f, e := historyFilter(r)
	if e != nil {
		return nil, 0, e
	}
	if f.State != "" && f.State != "abierta" && f.State != "cerrada" && f.State != "cancelada" && f.State != "abierto" && f.State != "cerrado" && f.State != "cancelado" {
		return nil, 0, invalid("Filtro de estado de venta inválido")
	}
	if f.Channel != "" && f.Channel != "salon" && f.Channel != "mostrador" && f.Channel != "retiro" {
		return nil, 0, invalid("Filtro de canal inválido")
	}
	if f.MediumID == "" && f.Medium != "" && !validPaymentMedium(f.Medium) {
		return nil, 0, invalid("Filtro de medio inválido")
	}
	v, e := o.Sales(ctx, f)
	return v, 200, e
}
func (s *business) getSale(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	v, e := o.Sale(ctx, r.PathValue("id"))
	return json.RawMessage(v), 200, e
}
func (s *business) listPayments(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	f, e := historyFilter(r)
	if e != nil {
		return nil, 0, e
	}
	if f.State != "" && f.State != "cobrado" && f.State != "reembolso" && f.State != "cobro" {
		return nil, 0, invalid("Filtro de estado de pago inválido")
	}
	if f.MediumID == "" && f.Medium != "" && !validPaymentMedium(f.Medium) {
		return nil, 0, invalid("Filtro de medio inválido")
	}
	if f.Channel != "" && f.Channel != "salon" && f.Channel != "mostrador" && f.Channel != "retiro" {
		return nil, 0, invalid("Filtro de canal inválido")
	}
	v, e := o.Payments(ctx, f)
	return v, 200, e
}
func (s *business) getPayment(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	v, e := o.Payment(ctx, r.PathValue("id"))
	return json.RawMessage(v), 200, e
}
func (s *business) listCashSessions(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	f, e := historyFilter(r)
	if e != nil {
		return nil, 0, e
	}
	if f.Q != "" || f.Channel != "" || f.Medium != "" || f.MediumID != "" {
		return nil, 0, invalid("Sesiones de caja solo admiten estado y paginación")
	}
	if f.State != "" && f.State != "abierta" && f.State != "cerrada" {
		return nil, 0, invalid("Filtro de estado de caja inválido")
	}
	v, e := o.CashSessions(ctx, f)
	return v, 200, e
}
func (s *business) getCashSession(ctx context.Context, o *orders.Operation, _ scope, _ http.ResponseWriter, r *http.Request) (any, int, error) {
	f, e := historyFilter(r)
	if e != nil {
		return nil, 0, e
	}
	if f.Q != "" || f.State != "" || f.Channel != "" || f.Medium != "" || f.From != "" || f.Until != "" {
		return nil, 0, invalid("El detalle de sesión solo admite paginación de movimientos")
	}
	v, e := o.CashSession(ctx, r.PathValue("id"), f)
	return json.RawMessage(v), 200, e
}
// validPaymentMedium checks the shape of a medio_pago code used as a history
// filter; an unknown code simply matches no payments.
func validPaymentMedium(v string) bool { return len(v) >= 1 && len(v) <= 80 }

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
		People  json.RawMessage `json:"comensales"`
		Waiter  json.RawMessage `json:"camarero_id"`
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
	var people *int
	if len(q.People) > 0 {
		var value int
		if e = json.Unmarshal(q.People, &value); e != nil || value < 1 || value > 1000 {
			return nil, 0, invalid("comensales debe estar entre 1 y 1000")
		}
		people = &value
	}
	waiterSet := len(q.Waiter) > 0
	var waiter *string
	if waiterSet && string(q.Waiter) != "null" {
		var value string
		if e = json.Unmarshal(q.Waiter, &value); e != nil || !security.ValidID(value) {
			return nil, 0, invalid("camarero_id debe ser un miembro activo o null")
		}
		waiter = &value
	}
	data, status, e := executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) {
		v, x := o.UpdateOrder(ctx, r.PathValue("id"), version, name, phone, notes, people, waiterSet, waiter)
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
