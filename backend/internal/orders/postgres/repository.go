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
func (r *Repository) Tables(ctx context.Context, c, b string) (json.RawMessage, error) {
	v, e := r.q.Mesas(ctx, db.MesasParams{ComercioID: id(c), SucursalID: id(b)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return marshal(v)
}
func (r *Repository) Table(ctx context.Context, c, b, key string) (json.RawMessage, error) {
	v, e := r.q.ObtenerMesa(ctx, db.ObtenerMesaParams{ComercioID: id(c), SucursalID: id(b), ID: id(key)})
	return v, database.ApplicationError(e)
}
func (r *Repository) CreateTable(ctx context.Context, c, b, key string, number, capacity int, state string, active bool) (json.RawMessage, error) {
	v, e := r.q.CrearMesa(ctx, db.CrearMesaParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), Numero: int32(number), Capacidad: int32(capacity), EstadoServicio: state, Activo: active})
	return v, database.ApplicationError(e)
}
func (r *Repository) UpdateTable(ctx context.Context, c, b, key string, number *int, capacity *int, state *string, active *bool) (json.RawMessage, error) {
	v, e := r.q.ActualizarMesa(ctx, db.ActualizarMesaParams{Numero: optInt(number), Capacidad: optInt(capacity), EstadoServicio: security.Text(state), Activo: optBool(active), ComercioID: id(c), SucursalID: id(b), ID: id(key)})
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
func (r *Repository) CreateOrder(ctx context.Context, c, b, key, actor string, n int64, channel string, table, name, phone, notes *string) (string, error) {
	var mesa pgtype.UUID
	if table != nil {
		mesa = id(*table)
	}
	v, e := r.q.CrearPedido(ctx, db.CrearPedidoParams{ID: id(key), ComercioID: id(c), SucursalID: id(b), MesaID: mesa, ActorID: id(actor), Numero: n, Canal: channel, NombreContacto: security.Text(name), TelefonoContacto: security.Text(phone), Observaciones: security.Text(notes)})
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
func (r *Repository) UpdateOrder(ctx context.Context, c, b, key string, version int64, name, phone, notes organization.TextChange) error {
	n, e := r.q.ActualizarDatosPedido(ctx, db.ActualizarDatosPedidoParams{SetNombre: name.Set, NombreContacto: security.Text(name.Value), SetTelefono: phone.Set, TelefonoContacto: security.Text(phone.Value), SetObservaciones: notes.Set, Observaciones: security.Text(notes.Value), ComercioID: id(c), SucursalID: id(b), ID: id(key), VersionEsperada: version})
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
