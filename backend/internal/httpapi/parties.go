package httpapi

import (
	"app-resto/backend/internal/parties"
	"app-resto/backend/internal/security"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type partyAction func(context.Context, *parties.Operation, *http.Request, http.ResponseWriter) (any, int, error)

func (s *business) partiesRoutes(m *http.ServeMux) {
	base := "/api/v1/comercios/{comercio_id}/sucursales/{sucursal_id}"
	m.HandleFunc("GET "+base+"/clientes", s.partyProtected(false, s.listCustomers))
	m.HandleFunc("POST "+base+"/clientes", s.partyProtected(true, s.createCustomer))
	m.HandleFunc("GET "+base+"/clientes/{cliente_id}", s.partyProtected(false, s.getCustomer))
	m.HandleFunc("PATCH "+base+"/clientes/{cliente_id}", s.partyProtected(true, s.updateCustomer))
	m.HandleFunc("GET "+base+"/clientes/{cliente_id}/ventas", s.partyProtected(false, s.customerSales))
	m.HandleFunc("POST "+base+"/pedidos/{pedido_id}/cliente", s.partyProtected(true, s.linkCustomer))
	m.HandleFunc("GET "+base+"/proveedores", s.partyProtected(false, s.listSuppliers))
	m.HandleFunc("POST "+base+"/proveedores", s.partyProtected(true, s.createSupplier))
	m.HandleFunc("GET "+base+"/proveedores/{proveedor_id}", s.partyProtected(false, s.getSupplier))
	m.HandleFunc("PATCH "+base+"/proveedores/{proveedor_id}", s.partyProtected(true, s.updateSupplier))
	m.HandleFunc("GET "+base+"/proveedores/{proveedor_id}/compras", s.partyProtected(false, s.supplierPurchases))
	m.HandleFunc("POST "+base+"/compras", s.partyProtected(true, s.createPurchase))
	m.HandleFunc("GET "+base+"/compras/{compra_id}", s.partyProtected(false, s.getPurchase))
}
func (s *business) partyProtected(write bool, action partyAction) http.HandlerFunc {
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
		for _, key := range []string{"comercio_id", "sucursal_id", "cliente_id", "proveedor_id", "compra_id", "pedido_id"} {
			v := r.PathValue(key)
			if v != "" && !security.ValidID(v) {
				s.failure(w, invalid("Identificador inválido"))
				return
			}
			if v != "" {
				r.SetPathValue(key, strings.ToLower(v))
			}
		}
		var data any
		var status int
		e = s.parties.Within(ctx, sc.user.ID, r.PathValue("comercio_id"), r.PathValue("sucursal_id"), func(o *parties.Operation) error {
			if write {
				var x error
				data, status = 0, 0
				data, status, x = executeRequiredIdempotent(ctx, w, r, o, func() (any, int, error) { return action(ctx, o, r, w) })
				return x
			}
			var x error
			data, status, x = action(ctx, o, r, w)
			return x
		})
		if e != nil {
			s.failure(w, e)
			return
		}
		writeJSON(w, status, data)
	}
}
func (s *business) listCustomers(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	v, e := o.Customers(ctx, queryOption(r, "busqueda"), cursor, limit)
	return v, 200, e
}
func (s *business) createCustomer(ctx context.Context, o *parties.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var in parties.Customer
	if e := decode(w, r, &in); e != nil {
		return nil, 0, e
	}
	v, e := o.CreateCustomer(ctx, in)
	return v, 201, e
}
func (s *business) getCustomer(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	v, e := o.Customer(ctx, r.PathValue("cliente_id"))
	return v, 200, e
}
func (s *business) updateCustomer(ctx context.Context, o *parties.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var in parties.CustomerPatch
	if e := decode(w, r, &in); e != nil {
		return nil, 0, e
	}
	in.SetTelefono = jsonFieldPresent(r, "telefono")
	in.SetEmail = jsonFieldPresent(r, "email")
	in.SetNotas = jsonFieldPresent(r, "notas")
	v, e := o.UpdateCustomer(ctx, r.PathValue("cliente_id"), in)
	return v, 200, e
}
func (s *business) customerSales(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	from, to := r.URL.Query().Get("desde"), r.URL.Query().Get("hasta")
	if e = validDateRange(from, to); e != nil {
		return nil, 0, e
	}
	cursorValue := ""
	if cursor != nil {
		cursorValue = *cursor
	}
	v, e := o.Sales(ctx, r.PathValue("cliente_id"), from, to, limit, cursorValue)
	return v, 200, e
}
func (s *business) linkCustomer(ctx context.Context, o *parties.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var in struct {
		Customer *string `json:"cliente_id"`
	}
	if e := decode(w, r, &in); e != nil {
		return nil, 0, e
	}
	v, e := o.LinkCustomer(ctx, r.PathValue("pedido_id"), in.Customer)
	return v, 200, e
}
func (s *business) listSuppliers(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	v, e := o.Suppliers(ctx, queryOption(r, "busqueda"), cursor, limit)
	return v, 200, e
}
func (s *business) createSupplier(ctx context.Context, o *parties.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var in parties.Supplier
	if e := decode(w, r, &in); e != nil {
		return nil, 0, e
	}
	v, e := o.CreateSupplier(ctx, in)
	return v, 201, e
}
func (s *business) getSupplier(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	v, e := o.Supplier(ctx, r.PathValue("proveedor_id"))
	return v, 200, e
}
func (s *business) updateSupplier(ctx context.Context, o *parties.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var in parties.SupplierPatch
	if e := decode(w, r, &in); e != nil {
		return nil, 0, e
	}
	in.SetTelefono = jsonFieldPresent(r, "telefono")
	in.SetEmail = jsonFieldPresent(r, "email")
	in.SetFiscal = jsonFieldPresent(r, "identificacion_fiscal")
	in.SetNotas = jsonFieldPresent(r, "notas")
	v, e := o.UpdateSupplier(ctx, r.PathValue("proveedor_id"), in)
	return v, 200, e
}
func jsonFieldPresent(r *http.Request, name string) bool {
	payload, err := io.ReadAll(r.Body)
	if err != nil {
		return false
	}
	r.Body = io.NopCloser(bytes.NewReader(payload))
	var fields map[string]json.RawMessage
	if json.Unmarshal(payload, &fields) != nil {
		return false
	}
	_, present := fields[name]
	return present
}
func (s *business) supplierPurchases(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	limit, cursor, e := listPage(r)
	if e != nil {
		return nil, 0, e
	}
	from, to := r.URL.Query().Get("desde"), r.URL.Query().Get("hasta")
	if e = validDateRange(from, to); e != nil {
		return nil, 0, e
	}
	cursorValue := ""
	if cursor != nil {
		cursorValue = *cursor
	}
	v, e := o.SupplierPurchases(ctx, r.PathValue("proveedor_id"), from, to, limit, cursorValue)
	return v, 200, e
}
func (s *business) createPurchase(ctx context.Context, o *parties.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
	var in parties.Purchase
	if e := decode(w, r, &in); e != nil {
		return nil, 0, e
	}
	v, e := o.CreatePurchase(ctx, in)
	return v, 201, e
}
func (s *business) getPurchase(ctx context.Context, o *parties.Operation, r *http.Request, _ http.ResponseWriter) (any, int, error) {
	v, e := o.Purchase(ctx, r.PathValue("compra_id"))
	return v, 200, e
}
func listPage(r *http.Request) (int, *string, error) {
	limit := 50
	if x := r.URL.Query().Get("limite"); x != "" {
		n, e := strconv.Atoi(x)
		if e != nil || n < 1 || n > 100 {
			return 0, nil, invalid("limite debe estar entre 1 y 100")
		}
		limit = n
	}
	cursor := queryOption(r, "cursor")
	return limit, cursor, nil
}
func validDateRange(from, to string) error {
	for _, d := range []string{from, to} {
		if d != "" {
			if _, e := time.Parse("2006-01-02", d); e != nil {
				return invalid("Fecha inválida; use YYYY-MM-DD")
			}
		}
	}
	if from != "" && to != "" && from > to {
		return invalid("El rango de fechas es inválido")
	}
	return nil
}
