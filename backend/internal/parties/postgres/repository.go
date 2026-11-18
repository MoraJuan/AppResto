package postgres

import (
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/organization"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/parties"
	"app-resto/backend/internal/security"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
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

func (t *Transactions) Within(ctx context.Context, u, c string, fn func(parties.Repository) error) error {
	return t.tx.Within(ctx, u, c, func(q *db.Queries) error { return fn(&Repository{orgpg.NewRepository(q), q}) })
}
func id(v string) pgtype.UUID { x, _ := security.ID(v); return x }
func text(v *string) pgtype.Text {
	if v == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *v, Valid: true}
}
func boolean(v *bool) pgtype.Bool {
	if v == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *v, Valid: true}
}
func raw(v any) (json.RawMessage, error) {
	if b, ok := v.([]byte); ok {
		return json.RawMessage(b), nil
	}
	b, e := json.Marshal(v)
	return json.RawMessage(b), e
}
func (r *Repository) BranchActive(ctx context.Context, c, b string) (bool, error) {
	v, e := r.q.SucursalActiva(ctx, db.SucursalActivaParams{ComercioID: id(c), SucursalID: id(b)})
	return v, database.ApplicationError(e)
}
func (r *Repository) Customers(ctx context.Context, c string, search, cursor *string, limit int) (json.RawMessage, error) {
	p := db.ListCustomersParams{ComercioID: id(c), Busqueda: text(search), Limite: int32(limit + 1)}
	if cursor != nil {
		if n, k, e := decodeCursor(*cursor); e == nil {
			p.CursorNombre = pgtype.Text{String: n, Valid: true}
			p.CursorID = id(k)
		} else {
			return nil, invalidCursor()
		}
	}
	rows, e := r.q.ListCustomers(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	items := make([]map[string]any, 0, len(rows))
	for _, x := range rows {
		items = append(items, map[string]any{"id": x.ID, "nombre": x.Nombre, "telefono": nullableText(x.Telefono), "email": nullableText(x.Email), "activo": x.Activo, "creado_en": x.CreadoEn.Time.UTC().Format(time.RFC3339Nano)})
	}
	var next any
	if more {
		last := rows[len(rows)-1]
		next = encodeCursor(last.Nombre, last.ID)
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func (r *Repository) CreateCustomer(ctx context.Context, c string, in parties.Customer) (json.RawMessage, error) {
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	v, e := r.q.CreateCustomer(ctx, db.CreateCustomerParams{ID: id(key), ComercioID: id(c), Nombre: in.Nombre, Telefono: text(in.Telefono), Email: text(in.Email), Notas: text(in.Notas)})
	return v, database.ApplicationError(e)
}
func (r *Repository) GetCustomer(ctx context.Context, c, k string) (json.RawMessage, error) {
	v, e := r.q.GetCustomer(ctx, db.GetCustomerParams{ComercioID: id(c), ID: id(k)})
	return v, database.ApplicationError(e)
}
func (r *Repository) UpdateCustomer(ctx context.Context, c, k string, in parties.CustomerPatch) (json.RawMessage, error) {
	p := db.UpdateCustomerParams{Nombre: text(in.Nombre), Telefono: text(in.Telefono), Email: text(in.Email), Notas: text(in.Notas), Activo: boolean(in.Activo), ComercioID: id(c), ID: id(k), SetTelefono: in.SetTelefono, SetEmail: in.SetEmail, SetNotas: in.SetNotas}
	v, e := r.q.UpdateCustomer(ctx, p)
	return v, database.ApplicationError(e)
}
func (r *Repository) LinkOrderCustomer(ctx context.Context, c, b, order string, customer *string) (json.RawMessage, error) {
	var v []byte
	var e error
	if customer == nil {
		v, e = r.q.ClearOrderCustomer(ctx, db.ClearOrderCustomerParams{ComercioID: id(c), SucursalID: id(b), PedidoID: id(order)})
	} else {
		v, e = r.q.LinkCustomerToOrder(ctx, db.LinkCustomerToOrderParams{ClienteID: id(*customer), ComercioID: id(c), SucursalID: id(b), PedidoID: id(order)})
	}
	return v, database.ApplicationError(e)
}
func (r *Repository) CustomerSales(ctx context.Context, c, b, customer, from, to string, limit int, cursor string) (json.RawMessage, error) {
	p := db.CustomerSalesParams{ComercioID: id(c), SucursalID: id(b), ClienteID: id(customer), Limite: int32(limit + 1)}
	var e error
	p.Desde, e = date(from)
	if e != nil {
		return nil, e
	}
	p.Hasta, e = date(to)
	if e != nil {
		return nil, e
	}
	if cursor != "" {
		day, key, err := decodeDateCursor(cursor)
		if err != nil {
			return nil, invalidCursor()
		}
		p.CursorFecha = pgtype.Date{Time: day, Valid: true}
		p.CursorID = id(key)
	}
	rows, e := r.q.CustomerSales(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	items := make([]map[string]any, 0, len(rows))
	for _, x := range rows {
		items = append(items, map[string]any{"id": x.PID, "numero": x.Numero, "estado": x.Estado, "dia_operativo": x.DiaOperativo.Time.Format("2006-01-02"), "creado_en": x.CreadoEn.Time.UTC().Format(time.RFC3339Nano), "cerrado_en": nullableTime(x.CerradoEn), "cliente_nombre_snapshot": nullableText(x.ClienteNombreSnapshot), "cliente_telefono_snapshot": nullableText(x.ClienteTelefonoSnapshot), "total": x.Total, "cobrado": x.Cobrado, "saldo": x.Saldo})
	}
	var next any
	if more && len(rows) > 0 {
		last := rows[len(rows)-1]
		next = encodeDateCursor(last.DiaOperativo.Time.Format("2006-01-02"), last.PID)
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func (r *Repository) Suppliers(ctx context.Context, c string, search, cursor *string, limit int) (json.RawMessage, error) {
	p := db.ListSuppliersParams{ComercioID: id(c), Busqueda: text(search), Limite: int32(limit + 1)}
	if cursor != nil {
		if n, k, e := decodeCursor(*cursor); e == nil {
			p.CursorNombre = pgtype.Text{String: n, Valid: true}
			p.CursorID = id(k)
		} else {
			return nil, invalidCursor()
		}
	}
	rows, e := r.q.ListSuppliers(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	items := make([]map[string]any, 0, len(rows))
	for _, x := range rows {
		items = append(items, map[string]any{"id": x.ID, "nombre": x.Nombre, "telefono": nullableText(x.Telefono), "email": nullableText(x.Email), "identificacion_fiscal": nullableText(x.IdentificacionFiscal), "activo": x.Activo, "creado_en": x.CreadoEn.Time.UTC().Format(time.RFC3339Nano)})
	}
	var next any
	if more {
		last := rows[len(rows)-1]
		next = encodeCursor(last.Nombre, last.ID)
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func (r *Repository) CreateSupplier(ctx context.Context, c string, in parties.Supplier) (json.RawMessage, error) {
	key, e := security.NewID()
	if e != nil {
		return nil, e
	}
	v, e := r.q.CreateSupplier(ctx, db.CreateSupplierParams{ID: id(key), ComercioID: id(c), Nombre: in.Nombre, Telefono: text(in.Telefono), Email: text(in.Email), IdentificacionFiscal: text(in.IdentificacionFiscal), Notas: text(in.Notas)})
	return v, database.ApplicationError(e)
}
func (r *Repository) GetSupplier(ctx context.Context, c, k string) (json.RawMessage, error) {
	v, e := r.q.GetSupplier(ctx, db.GetSupplierParams{ComercioID: id(c), ID: id(k)})
	return v, database.ApplicationError(e)
}
func (r *Repository) UpdateSupplier(ctx context.Context, c, k string, in parties.SupplierPatch) (json.RawMessage, error) {
	p := db.UpdateSupplierParams{Nombre: text(in.Nombre), Telefono: text(in.Telefono), Email: text(in.Email), IdentificacionFiscal: text(in.IdentificacionFiscal), Notas: text(in.Notas), Activo: boolean(in.Activo), ComercioID: id(c), ID: id(k), SetTelefono: in.SetTelefono, SetEmail: in.SetEmail, SetFiscal: in.SetFiscal, SetNotas: in.SetNotas}
	v, e := r.q.UpdateSupplier(ctx, p)
	return v, database.ApplicationError(e)
}
func (r *Repository) CreatePurchase(ctx context.Context, c, b, actor string, in parties.Purchase) (json.RawMessage, error) {
	total, e := purchaseTotal(in.Lines)
	if e != nil {
		return nil, e
	}
	purchaseID, e := security.NewID()
	if e != nil {
		return nil, e
	}
	head, e := r.q.CreatePurchaseHeader(ctx, db.CreatePurchaseHeaderParams{ID: id(purchaseID), ComercioID: id(c), SucursalID: id(b), ProveedorID: id(in.SupplierID), NumeroDocumento: text(in.Document), ActorID: id(actor), Total: total, Observaciones: text(in.Notes)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	var rows []map[string]any
	for _, line := range in.Lines {
		meta, e := r.q.StockItemForPurchase(ctx, db.StockItemForPurchaseParams{ComercioID: id(c), SucursalID: id(b), VarianteID: optionalID(line.VariantID), InsumoID: optionalID(line.IngredientID)})
		if e != nil {
			return nil, database.ApplicationError(e)
		}
		lineID, e := security.NewID()
		if e != nil {
			return nil, e
		}
		amount, e := lineTotal(line.Quantity, line.UnitCost)
		if e != nil {
			return nil, e
		}
		rows = append(rows, map[string]any{"id": lineID, "comercio_id": c, "sucursal_id": b, "compra_id": purchaseID, "item_stock_id": meta.SID, "nombre_snapshot": fmt.Sprint(meta.Nombre), "unidad_snapshot": meta.Unidad, "cantidad": line.Quantity, "costo_unitario": line.UnitCost, "importe": amount})
	}
	body, _ := json.Marshal(rows)
	if _, e = r.q.CreatePurchaseLines(ctx, body); e != nil {
		return nil, database.ApplicationError(e)
	}
	v, e := r.q.GetPurchase(ctx, db.GetPurchaseParams{ComercioID: id(c), SucursalID: id(b), ID: id(purchaseID)})
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	_ = head
	return v, nil
}
func optionalID(v string) pgtype.UUID {
	if v == "" {
		return pgtype.UUID{}
	}
	return id(v)
}
func (r *Repository) GetPurchase(ctx context.Context, c, b, k string) (json.RawMessage, error) {
	v, e := r.q.GetPurchase(ctx, db.GetPurchaseParams{ComercioID: id(c), SucursalID: id(b), ID: id(k)})
	return v, database.ApplicationError(e)
}
func (r *Repository) SupplierPurchases(ctx context.Context, c, b, supplier, from, to string, limit int, cursor string) (json.RawMessage, error) {
	p := db.SupplierPurchasesParams{ComercioID: id(c), SucursalID: id(b), ProveedorID: id(supplier), Limite: int32(limit + 1)}
	var e error
	p.Desde, e = date(from)
	if e != nil {
		return nil, e
	}
	p.Hasta, e = date(to)
	if e != nil {
		return nil, e
	}
	if cursor != "" {
		day, key, err := decodeDateCursor(cursor)
		if err != nil {
			return nil, invalidCursor()
		}
		p.CursorFecha = pgtype.Date{Time: day, Valid: true}
		p.CursorID = id(key)
	}
	rows, e := r.q.SupplierPurchases(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	more := len(rows) > limit
	if more {
		rows = rows[:limit]
	}
	items := make([]map[string]any, 0, len(rows))
	for _, x := range rows {
		items = append(items, map[string]any{"id": x.ID, "proveedor_id": x.ProveedorID, "proveedor_nombre_snapshot": x.ProveedorNombreSnapshot, "numero_documento": nullableText(x.NumeroDocumento), "estado": x.Estado, "recibido_en": x.RecibidoEn.Time.UTC().Format(time.RFC3339Nano), "dia_operativo": x.DiaOperativo.Time.Format("2006-01-02"), "total": x.Total})
	}
	var next any
	if more && len(rows) > 0 {
		last := rows[len(rows)-1]
		next = encodeDateCursor(last.DiaOperativo.Time.Format("2006-01-02"), last.ID)
	}
	return raw(map[string]any{"items": items, "siguiente_cursor": next})
}
func (r *Repository) Audit(ctx context.Context, p organization.AuditParams) error {
	return r.Repository.Audit(ctx, p)
}
func date(s string) (pgtype.Date, error) {
	if s == "" {
		return pgtype.Date{}, nil
	}
	v, e := time.Parse("2006-01-02", s)
	if e != nil {
		return pgtype.Date{}, fmt.Errorf("invalid date")
	}
	return pgtype.Date{Time: v, Valid: true}, nil
}
func nullableText(v pgtype.Text) any {
	if !v.Valid {
		return nil
	}
	return v.String
}
func nullableTime(v pgtype.Timestamptz) any {
	if !v.Valid {
		return nil
	}
	return v.Time.UTC().Format(time.RFC3339Nano)
}
func encodeCursor(name, key string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(name + "|" + key))
}
func encodeDateCursor(day, key string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(day + "|" + key))
}
func decodeDateCursor(v string) (time.Time, string, error) {
	b, e := base64.RawURLEncoding.DecodeString(v)
	if e != nil {
		return time.Time{}, "", e
	}
	parts := strings.SplitN(string(b), "|", 2)
	if len(parts) != 2 || !security.ValidID(parts[1]) {
		return time.Time{}, "", fmt.Errorf("invalid cursor")
	}
	day, e := time.Parse("2006-01-02", parts[0])
	return day, parts[1], e
}
func decodeCursor(v string) (string, string, error) {
	b, e := base64.RawURLEncoding.DecodeString(v)
	if e != nil {
		return "", "", e
	}
	parts := strings.SplitN(string(b), "|", 2)
	if len(parts) != 2 || !security.ValidID(parts[1]) {
		return "", "", fmt.Errorf("invalid cursor")
	}
	return parts[0], parts[1], nil
}
func invalidCursor() error                                       { return fmt.Errorf("invalid page cursor") }
func purchaseTotal(lines []parties.PurchaseLine) (string, error) { return parties.MoneyTotal(lines) }
func lineTotal(quantity, cost string) (string, error) {
	q, ok := newRat(quantity)
	if !ok {
		return "", fmt.Errorf("invalid quantity")
	}
	c, ok := newRat(cost)
	if !ok {
		return "", fmt.Errorf("invalid cost")
	}
	return newRatMul(q, c).FloatString(4), nil
}
func newRat(v string) (*big.Rat, bool) { return new(big.Rat).SetString(v) }
func newRatMul(a, b *big.Rat) *big.Rat { return new(big.Rat).Mul(a, b) }
