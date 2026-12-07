package postgres

import (
	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/orders"
	"app-resto/backend/internal/organization"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

type Transactions struct{ tx *database.Transactions }

func NewTransactions(tx *database.Transactions) *Transactions { return &Transactions{tx} }

type Repository struct {
	*orgpg.Repository
	q *db.Queries
}

func (t *Transactions) Within(ctx context.Context, user, commerce string, fn func(orders.Repository) error) error {
	return t.tx.Within(ctx, user, commerce, func(q *db.Queries) error { return fn(&Repository{orgpg.NewRepository(q), q}) })
}

var _ orders.Repository = (*Repository)(nil)

func (r *Repository) BranchActive(ctx context.Context, c, b string) (bool, error) {
	v, e := r.q.SucursalActiva(ctx, db.SucursalActivaParams{ComercioID: id(c), SucursalID: id(b)})
	return v, database.ApplicationError(e)
}

func id(s string) pgtype.UUID { v, _ := security.ID(s); return v }
func nullableID(value *string) pgtype.UUID {
	if value == nil {
		return pgtype.UUID{}
	}
	return id(*value)
}
func marshal(v interface{}) (json.RawMessage, error) {
	if b, ok := v.([]byte); ok {
		return json.RawMessage(b), nil
	}
	b, e := json.Marshal(v)
	return json.RawMessage(b), e
}
func conflict(n int64) error {
	if n == 0 {
		return apperror.New(apperror.Conflict, "El pedido cambió o ya no está abierto")
	}
	return nil
}
func conflictOnMissing(err error, message string) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.Conflict, message)
	}
	return database.ApplicationError(err)
}
func (r *Repository) Tables(ctx context.Context, c, b string) (json.RawMessage, error) {
	v, e := r.q.Mesas(ctx, db.MesasParams{ComercioID: id(c), SucursalID: id(b)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) Salons(ctx context.Context, c, b string) (json.RawMessage, error) {
	v, e := r.q.Salones(ctx, db.SalonesParams{ComercioID: id(c), SucursalID: id(b)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) CreateSalon(ctx context.Context, c, b, key, name string, order int) (json.RawMessage, error) {
	v, e := r.q.CrearSalon(ctx, db.CrearSalonParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), Nombre: name, Orden: int32(order)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}
func (r *Repository) UpdateSalon(ctx context.Context, c, b, key string, name *string, order *int, active *bool) (json.RawMessage, error) {
	v, e := r.q.ActualizarSalon(ctx, db.ActualizarSalonParams{Nombre: security.Text(name), Orden: optInt(order), Activo: optBool(active), ComercioID: id(c), SucursalID: id(b), ID: id(key)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}
func (r *Repository) SaveLayout(ctx context.Context, c, b, key string, version int64, mesas []byte) (int64, error) {
	n, e := r.q.GuardarPlano(ctx, db.GuardarPlanoParams{ComercioID: id(c), SucursalID: id(b), SalonID: id(key), VersionEsperada: version, Mesas: mesas})
	return n, database.ApplicationError(e)
}
func (r *Repository) SaveDraft(ctx context.Context, c, b, pedido, actor string, version int64, items []byte) (int64, error) {
	n, e := r.q.GuardarBorrador(ctx, db.GuardarBorradorParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), ActorID: id(actor), VersionEsperada: version, Items: items})
	return n, database.ApplicationError(e)
}
func (r *Repository) ValidateDraftPrices(ctx context.Context, c, b, pedido string) (bool, error) {
	v, e := r.q.ValidarPreciosBorrador(ctx, db.ValidarPreciosBorradorParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido)})
	return v, database.ApplicationError(e)
}
func (r *Repository) ConfirmRound(ctx context.Context, c, b, pedido, actor string, version int64) (json.RawMessage, error) {
	v, e := r.q.ConfirmarRonda(ctx, db.ConfirmarRondaParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), ActorID: id(actor), VersionEsperada: version})
	if e != nil {
		// The service already loaded the order: no row means a stale version, a closed/cancelled order or an empty draft.
		return nil, conflictOnMissing(e, "El pedido cambió, ya no está abierto o no tiene borrador para confirmar")
	}
	var confirmed struct {
		RoundID string `json:"ronda_id"`
	}
	if e = json.Unmarshal(v, &confirmed); e != nil || confirmed.RoundID == "" {
		return nil, apperror.New(apperror.Conflict, "No se pudo identificar la ronda confirmada")
	}
	if _, e = r.q.ConsumirStockRonda(ctx, db.ConsumirStockRondaParams{ComercioID: id(c), SucursalID: id(b), RondaID: id(confirmed.RoundID)}); e != nil {
		var pgErr *pgconn.PgError
		if errors.As(e, &pgErr) && pgErr.Code == "23514" && pgErr.Message == "insufficient stock" {
			return nil, apperror.New(apperror.Conflict, "Stock insuficiente para confirmar la ronda")
		}
		return nil, database.ApplicationError(e)
	}
	if _, e = r.q.ConsumirStockComboRonda(ctx, db.ConsumirStockComboRondaParams{ComercioID: id(c), SucursalID: id(b), RondaID: id(confirmed.RoundID)}); e != nil {
		var pgErr *pgconn.PgError
		if errors.As(e, &pgErr) && pgErr.Code == "23514" && pgErr.Message == "insufficient stock" {
			return nil, apperror.New(apperror.Conflict, "Stock insuficiente para confirmar la ronda")
		}
		return nil, database.ApplicationError(e)
	}
	return v, nil
}
func (r *Repository) RequestAccount(ctx context.Context, c, b, pedido string, version int64) (int64, error) {
	n, e := r.q.SolicitarCuenta(ctx, db.SolicitarCuentaParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), VersionEsperada: version})
	return n, database.ApplicationError(e)
}
func (r *Repository) KitchenCommands(ctx context.Context, c, b string, state, sector *string) (json.RawMessage, error) {
	v, e := r.q.Comandas(ctx, db.ComandasParams{ComercioID: id(c), SucursalID: id(b), EstadoCocina: security.Text(state), SectorID: nullableID(sector)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) KitchenOrderID(ctx context.Context, c, b, command string) (string, error) {
	v, e := r.q.PedidoComanda(ctx, db.PedidoComandaParams{ComercioID: id(c), SucursalID: id(b), ComandaID: id(command)})
	if e != nil {
		return "", database.ApplicationError(e)
	}
	return security.String(v), nil
}
func (r *Repository) UpdateKitchenState(ctx context.Context, c, b, command, item string, version int64, state string) (int64, error) {
	n, e := r.q.ActualizarEstadoCocina(ctx, db.ActualizarEstadoCocinaParams{EstadoCocina: state, ComercioID: id(c), SucursalID: id(b), ComandaID: id(command), ItemID: id(item), VersionEsperada: version})
	return n, database.ApplicationError(e)
}
func (r *Repository) CurrentCash(ctx context.Context, c, b string) (json.RawMessage, error) {
	v, e := r.q.CajaActual(ctx, db.CajaActualParams{ComercioID: id(c), SucursalID: id(b)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) CashBoxes(ctx context.Context, c, b string) (json.RawMessage, error) {
	v, e := r.q.CajasSucursal(ctx, db.CajasSucursalParams{ComercioID: id(c), SucursalID: id(b)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}
func (r *Repository) OpenCash(ctx context.Context, c, b, key, actor, initial string, box *string) (json.RawMessage, error) {
	v, e := r.q.AbrirCaja(ctx, db.AbrirCajaParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), ActorID: id(actor), SaldoInicial: initial, CajaID: nullableID(box)})
	if e != nil {
		return nil, conflictOnMissing(e, "Ya hay una caja abierta o no existe una caja habilitada")
	}
	return v, nil
}
func (r *Repository) CloseCash(ctx context.Context, c, b, sid, actor, declared string, version int64) (int64, error) {
	n, e := r.q.CerrarCaja(ctx, db.CerrarCajaParams{ComercioID: id(c), SucursalID: id(b), SesionID: id(sid), ActorID: id(actor), EfectivoDeclarado: declared, VersionEsperada: version})
	return n, database.ApplicationError(e)
}

func (r *Repository) RegisterCashMovement(ctx context.Context, c, b, sid, medium, actor, kind, amount, reason, reference string, version int64) (json.RawMessage, error) {
	idValue, err := security.NewID()
	if err != nil {
		return nil, err
	}
	v, err := r.q.RegistrarMovimientoManualCaja(ctx, db.RegistrarMovimientoManualCajaParams{ComercioID: id(c), SucursalID: id(b), SesionID: id(sid), MedioID: id(medium), ID: id(idValue), ActorID: id(actor), Tipo: kind, Importe: amount, Motivo: reason, Referencia: pgtype.Text{String: reference, Valid: reference != ""}, VersionEsperada: version})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperror.New(apperror.Conflict, "La sesión, versión o medio de pago cambió")
	}
	if err != nil {
		return nil, database.ApplicationError(err)
	}
	return marshal(v)
}
func (r *Repository) ConfirmAccount(ctx context.Context, c, b, pedido, account string, version int64) (json.RawMessage, error) {
	created, e := r.q.CrearCuenta(ctx, db.CrearCuentaParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), VersionEsperada: version, ID: id(account)})
	if e != nil {
		return nil, conflictOnMissing(e, "El pedido cambió, conserva un borrador o ya tiene una cuenta")
	}
	var meta struct {
		Numero  int   `json:"numero"`
		Version int64 `json:"version_pedido"`
	}
	if e = json.Unmarshal(created, &meta); e != nil {
		return nil, e
	}
	if meta.Numero != 1 {
		return nil, apperror.New(apperror.Conflict, "El pedido ya tiene cuentas; seleccione una cuenta explícita")
	}
	items, e := r.q.ItemsAsignablesPedido(ctx, db.ItemsAsignablesPedidoParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	itemsJSON := items
	distributed, e := r.q.GuardarAsignaciones(ctx, db.GuardarAsignacionesParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), VersionEsperada: meta.Version, Items: []byte(itemsJSON), CuentaID: id(account)})
	if e != nil {
		return nil, conflictOnMissing(e, "La distribución de la cuenta cambió")
	}
	var allocation struct {
		Version int64 `json:"version_pedido"`
	}
	if e = json.Unmarshal(distributed, &allocation); e != nil {
		return nil, e
	}
	confirmed, e := r.q.ConfirmarCuentaPorID(ctx, db.ConfirmarCuentaPorIDParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), CuentaID: id(account), VersionEsperada: allocation.Version})
	if e != nil {
		return nil, conflictOnMissing(e, "El pedido conserva consumo sin asignar o cambió")
	}
	return confirmed, nil
}
func (r *Repository) CreateAccount(ctx context.Context, c, b, pedido, account string, version int64, label *string, diner *int) (json.RawMessage, error) {
	v, e := r.q.CrearCuenta(ctx, db.CrearCuentaParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), VersionEsperada: version, ID: id(account), Etiqueta: security.Text(label), ComensalNro: optInt(diner)})
	if e != nil {
		return nil, conflictOnMissing(e, "El pedido cambió o la cuenta ya no puede crearse")
	}
	return v, nil
}
func (r *Repository) SaveAssignments(ctx context.Context, c, b, pedido, account string, version int64, items []byte) (json.RawMessage, error) {
	v, e := r.q.GuardarAsignaciones(ctx, db.GuardarAsignacionesParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), VersionEsperada: version, Items: items, CuentaID: id(account)})
	if e != nil {
		return nil, conflictOnMissing(e, "La distribución cambió o excede el consumo disponible")
	}
	return v, nil
}
func (r *Repository) ConfirmAccountByID(ctx context.Context, c, b, pedido, account string, version int64) (json.RawMessage, error) {
	v, e := r.q.ConfirmarCuentaPorID(ctx, db.ConfirmarCuentaPorIDParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), VersionEsperada: version, CuentaID: id(account)})
	if e != nil {
		return nil, conflictOnMissing(e, "La cuenta cambió, tiene asignaciones incompletas o conserva un borrador")
	}
	return v, nil
}
func (r *Repository) TransferConsumption(ctx context.Context, c, b, source, destination, sourceAccount, destinationAccount, transfer, actor, reason string, versionSource, versionDestination int64, items []byte) (json.RawMessage, error) {
	v, e := r.q.TrasladarConsumo(ctx, db.TrasladarConsumoParams{ComercioID: id(c), SucursalID: id(b), OrigenID: id(source), DestinoID: id(destination), VersionOrigen: versionSource, VersionDestino: versionDestination, CuentaOrigenID: id(sourceAccount), CuentaDestinoID: id(destinationAccount), Items: items, ID: id(transfer), ActorID: id(actor), Motivo: reason})
	if e != nil {
		return nil, conflictOnMissing(e, "El traslado cambió o las cuentas no están disponibles")
	}
	return v, nil
}
func (r *Repository) AccountSummary(ctx context.Context, c, b, pedido, account string) (json.RawMessage, error) {
	var accountID pgtype.UUID
	if account != "" {
		accountID = id(account)
	}
	v, e := r.q.ResumenCuenta(ctx, db.ResumenCuentaParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), CuentaID: accountID})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}
func (r *Repository) PaymentMediumClass(ctx context.Context, c, mediumID, code string) (string, error) {
	var mid pgtype.UUID
	if mediumID != "" {
		mid = id(mediumID)
	}
	v, e := r.q.ClaseMedioPagoActivo(ctx, db.ClaseMedioPagoActivoParams{ComercioID: id(c), ID: mid, Codigo: code})
	if errors.Is(e, pgx.ErrNoRows) {
		return "", nil
	}
	return v, database.ApplicationError(e)
}
func (r *Repository) ProcessPayments(ctx context.Context, c, b, pedido, account, actor string, version int64, payments []byte, closeOrder bool) (json.RawMessage, error) {
	var accountID pgtype.UUID
	if account != "" {
		accountID = id(account)
	}
	v, e := r.q.RegistrarPagos(ctx, db.RegistrarPagosParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), CuentaID: accountID, ActorID: id(actor), VersionEsperada: version, Pagos: payments, Cerrar: closeOrder})
	if e != nil {
		return nil, conflictOnMissing(e, "El saldo cambió, el pago supera la cuenta o falta una caja abierta")
	}
	return v, nil
}
func (r *Repository) RefundPayment(ctx context.Context, c, b, original, refund, medium, actor, amount, reason string) (json.RawMessage, error) {
	v, e := r.q.RegistrarReembolso(ctx, db.RegistrarReembolsoParams{ComercioID: id(c), SucursalID: id(b), PagoOriginalID: id(original), MedioID: id(medium), ID: id(refund), ActorID: id(actor), Importe: amount, Motivo: reason})
	if e != nil {
		// validar_reembolso_pago locks the original payment: a refund committed
		// concurrently can leave less to refund than the service read.
		var pgErr *pgconn.PgError
		if errors.As(e, &pgErr) && pgErr.Code == "23514" && pgErr.Message == "refund exceeds original payment" {
			return nil, apperror.New(apperror.Conflict, "El reembolso supera lo que queda del pago")
		}
		return nil, conflictOnMissing(e, "No hay una caja abierta para registrar el reembolso")
	}
	return v, nil
}
func (r *Repository) Table(ctx context.Context, c, b, key string) (json.RawMessage, error) {
	v, e := r.q.ObtenerMesa(ctx, db.ObtenerMesaParams{ComercioID: id(c), SucursalID: id(b), ID: id(key)})
	return v, database.ApplicationError(e)
}
func (r *Repository) CreateTable(ctx context.Context, c, b, key string, number, capacity int, state string, active bool, salon, name *string, x, y, width, height int) (json.RawMessage, error) {
	var sid pgtype.UUID
	if salon != nil {
		sid = id(*salon)
	}
	v, e := r.q.CrearMesa(ctx, db.CrearMesaParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), Numero: int32(number), Capacidad: int32(capacity), EstadoServicio: state, Activo: active, SalonID: sid, Nombre: security.Text(name), X: int32(x), Y: int32(y), Ancho: int32(width), Alto: int32(height)})
	return v, database.ApplicationError(e)
}
func (r *Repository) UpdateTable(ctx context.Context, c, b, key string, number *int, capacity *int, state *string, active *bool, salon, name *string, x, y, width, height *int) (json.RawMessage, error) {
	var sid pgtype.UUID
	if salon != nil {
		sid = id(*salon)
	}
	v, e := r.q.ActualizarMesa(ctx, db.ActualizarMesaParams{Numero: optInt(number), Capacidad: optInt(capacity), EstadoServicio: security.Text(state), Activo: optBool(active), SalonID: sid, SetNombre: name != nil, Nombre: security.Text(name), X: optInt(x), Y: optInt(y), Ancho: optInt(width), Alto: optInt(height), ComercioID: id(c), SucursalID: id(b), ID: id(key)})
	return v, database.ApplicationError(e)
}
func optInt(v *int) pgtype.Int4 {
	if v == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: int32(*v), Valid: true}
}
func optBool(v *bool) pgtype.Bool {
	if v == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *v, Valid: true}
}
func (r *Repository) NextNumber(ctx context.Context, c, b string) (int64, error) {
	v, e := r.q.SiguienteNumeroPedido(ctx, db.SiguienteNumeroPedidoParams{ComercioID: id(c), SucursalID: id(b)})
	return v, database.ApplicationError(e)
}
func (r *Repository) CreateOrder(ctx context.Context, c, b, key, actor string, n int64, channel string, table, name, phone, notes *string, people int, waiter *string) (string, error) {
	var mesa pgtype.UUID
	if table != nil {
		mesa = id(*table)
	}
	var wid pgtype.UUID
	if waiter != nil {
		wid = id(*waiter)
	}
	v, e := r.q.CrearPedido(ctx, db.CrearPedidoParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), MesaID: mesa, ActorID: id(actor), Numero: n, Canal: channel, NombreContacto: security.Text(name), TelefonoContacto: security.Text(phone), Observaciones: security.Text(notes), Comensales: int32(people), CamareroID: wid})
	if e != nil {
		return "", database.ApplicationError(e)
	}
	return security.String(v), nil
}
func (r *Repository) Order(ctx context.Context, c, b, key string) (json.RawMessage, error) {
	v, e := r.q.DetallePedido(ctx, db.DetallePedidoParams{ComercioID: id(c), SucursalID: id(b), ID: id(key)})
	return v, database.ApplicationError(e)
}
func (r *Repository) Orders(ctx context.Context, c, b string, state, channel, table *string) (json.RawMessage, error) {
	var tid pgtype.UUID
	if table != nil {
		tid = id(*table)
	}
	v, e := r.q.Pedidos(ctx, db.PedidosParams{ComercioID: id(c), SucursalID: id(b), Estado: security.Text(state), Canal: security.Text(channel), MesaID: tid})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) Sales(ctx context.Context, c, b string, f orders.ReadFilter) (json.RawMessage, error) {
	v, e := r.q.VentasPaginadas(ctx, db.VentasPaginadasParams{Page: int32(f.Page), PageSize: int32(f.PageSize), ComercioID: id(c), SucursalID: id(b), Estado: security.Text(optionalRead(f.State)), Canal: security.Text(optionalRead(f.Channel)), Q: security.Text(optionalRead(f.Q)), Desde: security.Text(optionalRead(f.From)), Hasta: security.Text(optionalRead(f.Until)), Medio: security.Text(optionalRead(f.Medium)), MedioID: id(f.MediumID)})
	return v, database.ApplicationError(e)
}
func (r *Repository) SaleParts(ctx context.Context, c, b, pedido string) (json.RawMessage, error) {
	v, e := r.q.VentaDetallePartes(ctx, db.VentaDetallePartesParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido)})
	return v, database.ApplicationError(e)
}
func (r *Repository) Payments(ctx context.Context, c, b string, f orders.ReadFilter) (json.RawMessage, error) {
	v, e := r.q.PagosPaginados(ctx, db.PagosPaginadosParams{Page: int32(f.Page), PageSize: int32(f.PageSize), ComercioID: id(c), SucursalID: id(b), Estado: security.Text(optionalRead(f.State)), Medio: security.Text(optionalRead(f.Medium)), MedioID: id(f.MediumID), Canal: security.Text(optionalRead(f.Channel)), Q: security.Text(optionalRead(f.Q)), Desde: security.Text(optionalRead(f.From)), Hasta: security.Text(optionalRead(f.Until))})
	return v, database.ApplicationError(e)
}
func (r *Repository) Payment(ctx context.Context, c, b, pago string) (json.RawMessage, error) {
	v, e := r.q.PagoDetalle(ctx, db.PagoDetalleParams{ComercioID: id(c), SucursalID: id(b), PagoID: id(pago)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) CashSessions(ctx context.Context, c, b string, f orders.ReadFilter) (json.RawMessage, error) {
	v, e := r.q.SesionesCajaPaginadas(ctx, db.SesionesCajaPaginadasParams{Page: int32(f.Page), PageSize: int32(f.PageSize), ComercioID: id(c), SucursalID: id(b), Estado: security.Text(optionalRead(f.State)), Desde: security.Text(optionalRead(f.From)), Hasta: security.Text(optionalRead(f.Until))})
	return v, database.ApplicationError(e)
}
func (r *Repository) CashSession(ctx context.Context, c, b, sid string, f orders.ReadFilter) (json.RawMessage, error) {
	v, e := r.q.SesionCajaDetalle(ctx, db.SesionCajaDetalleParams{ComercioID: id(c), SucursalID: id(b), SesionID: id(sid), Page: int32(f.Page), PageSize: int32(f.PageSize)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func optionalRead(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
func (r *Repository) UpdateOrder(ctx context.Context, c, b, key string, version int64, name, phone, notes organization.TextChange, people *int, waiterSet bool, waiter *string) error {
	var waiterID pgtype.UUID
	if waiter != nil {
		waiterID = id(*waiter)
	}
	n, e := r.q.ActualizarDatosPedido(ctx, db.ActualizarDatosPedidoParams{SetNombre: name.Set, NombreContacto: security.Text(name.Value), SetTelefono: phone.Set, TelefonoContacto: security.Text(phone.Value), SetObservaciones: notes.Set, Observaciones: security.Text(notes.Value), ComercioID: id(c), SucursalID: id(b), ID: id(key), VersionEsperada: version, Comensales: optInt(people), SetCamarero: waiterSet, CamareroID: waiterID})
	if e != nil {
		return database.ApplicationError(e)
	}
	return conflict(n)
}
func (r *Repository) BumpOrder(ctx context.Context, c, b, key string, version int64) error {
	n, e := r.q.IncrementarVersionPedido(ctx, db.IncrementarVersionPedidoParams{ComercioID: id(c), SucursalID: id(b), ID: id(key), VersionEsperada: version})
	if e != nil {
		return database.ApplicationError(e)
	}
	return conflict(n)
}
func (r *Repository) AddItem(ctx context.Context, c, b, pedido, key, variant, quantity string, notes *string) (string, error) {
	v, e := r.q.AgregarItemPedido(ctx, db.AgregarItemPedidoParams{ID: id(key), Cantidad: quantity, Observaciones: security.Text(notes), VarianteID: id(variant), ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido)})
	if e != nil {
		return "", database.ApplicationError(e)
	}
	return security.String(v), nil
}
func (r *Repository) UpdateItem(ctx context.Context, c, b, pedido, item, quantity string, notes organization.TextChange) error {
	n, e := r.q.ActualizarCantidadItem(ctx, db.ActualizarCantidadItemParams{Cantidad: quantity, SetObservaciones: notes.Set, Observaciones: security.Text(notes.Value), ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), ItemID: id(item)})
	if e != nil {
		return database.ApplicationError(e)
	}
	return conflict(n)
}
func (r *Repository) AnnullItem(ctx context.Context, c, b, pedido, item string) error {
	n, e := r.q.AnularItemPedido(ctx, db.AnularItemPedidoParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(pedido), ItemID: id(item)})
	if e != nil {
		return database.ApplicationError(e)
	}
	return conflict(n)
}
func (r *Repository) CancelOrder(ctx context.Context, c, b, key string, version int64) error {
	n, e := r.q.CancelarPedido(ctx, db.CancelarPedidoParams{ComercioID: id(c), SucursalID: id(b), ID: id(key), VersionEsperada: version})
	if e != nil {
		return database.ApplicationError(e)
	}
	return conflict(n)
}
func (r *Repository) CancelItems(ctx context.Context, c, b, key string) error {
	_, e := r.q.CancelarItemsPedido(ctx, db.CancelarItemsPedidoParams{ComercioID: id(c), SucursalID: id(b), ID: id(key)})
	return database.ApplicationError(e)
}
func (r *Repository) AuditOrder(ctx context.Context, in organization.AuditParams, reason string) error {
	e := r.q.RegistrarAuditoriaPedido(ctx, db.RegistrarAuditoriaPedidoParams{ID: id(in.ID), ComercioID: id(in.ComercioID), SucursalID: id(in.SucursalID), ActorID: id(in.ActorID), Accion: in.Accion, Entidad: in.Entidad, EntidadID: id(in.EntidadID), Antes: nullable(in.Antes), Despues: nullable(in.Despues), Motivo: security.Text(&reason)})
	if e != nil {
		return database.ApplicationError(e)
	}
	return nil
}
func nullable(v []byte) []byte {
	if len(v) == 0 {
		return nil
	}
	return v
}
func (r *Repository) Reserve(ctx context.Context, k idempotency.Key) (bool, error) {
	n, e := r.q.ReserveIdempotency(ctx, db.ReserveIdempotencyParams{ComercioID: id(k.Commerce), ActorID: id(k.Actor), Metodo: k.Method, Ruta: k.Path, Clave: k.Value, Huella: k.Hash[:]})
	return n == 1, database.ApplicationError(e)
}
func (r *Repository) Get(ctx context.Context, k idempotency.Key) (idempotency.Record, error) {
	v, e := r.q.GetIdempotency(ctx, db.GetIdempotencyParams{ComercioID: id(k.Commerce), ActorID: id(k.Actor), Metodo: k.Method, Ruta: k.Path, Clave: k.Value})
	if e != nil {
		return idempotency.Record{}, database.ApplicationError(e)
	}
	return idempotency.Record{Hash: v.Huella, Status: int(v.EstadoHttp.Int32), Body: v.Respuesta}, nil
}
func (r *Repository) Complete(ctx context.Context, k idempotency.Key, status int, body []byte) error {
	n, e := r.q.CompleteIdempotency(ctx, db.CompleteIdempotencyParams{ComercioID: id(k.Commerce), ActorID: id(k.Actor), Metodo: k.Method, Ruta: k.Path, Clave: k.Value, EstadoHttp: int32(status), Respuesta: body})
	if e != nil {
		return database.ApplicationError(e)
	}
	if n != 1 {
		return errors.New("idempotency completion failed")
	}
	return nil
}
