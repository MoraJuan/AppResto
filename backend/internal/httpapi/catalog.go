package httpapi

import (
	"app-resto/backend/internal/catalog"
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

type catalogAction func(context.Context, *catalog.Operation, *http.Request, http.ResponseWriter) (any, int, error)

func (s *business) catalogRoutes(mux *http.ServeMux) {
	root := "/api/v1/comercios/{comercio_id}"
	mux.HandleFunc("GET "+root+"/eventos", s.catalogProtected(false, s.events))
	mux.HandleFunc("GET "+root+"/sucursales/{sucursal_id}/eventos", s.catalogProtected(false, s.events))
	mux.HandleFunc("GET "+root+"/categorias", s.catalogProtected(false, func(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
		v, e := o.Categories(ctx)
		return v, 200, e
	}))
	mux.HandleFunc("GET "+root+"/productos", s.catalogProtected(false, func(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
		v, e := o.Products(ctx)
		return v, 200, e
	}))
	mux.HandleFunc("GET "+root+"/sucursales/{sucursal_id}/catalogo", s.catalogProtected(false, func(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
		branch, e := o.Branch(ctx, r.PathValue("sucursal_id"))
		if e != nil {
			return nil, 0, e
		}
		cats, e := o.Categories(ctx)
		if e != nil {
			return nil, 0, e
		}
		products, e := o.Products(ctx)
		if e != nil {
			return nil, 0, e
		}
		offers, e := o.Offers(ctx, r.PathValue("sucursal_id"))
		return map[string]any{"sucursal": branch, "categorias": cats, "productos": products, "ofertas": offers}, 200, e
	}))
	mux.HandleFunc("GET "+root+"/sucursales/{sucursal_id}/ofertas", s.catalogProtected(false, func(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
		v, e := o.Offers(ctx, r.PathValue("sucursal_id"))
		return v, 200, e
	}))
	for _, route := range []struct{ path, kind string }{{"/categorias", "category"}, {"/productos", "product"}, {"/productos/{producto_id}/variantes", "variant"}} {
		mux.HandleFunc("POST "+root+route.path, s.catalogMutation(route.kind, true))
	}
	for _, route := range []struct{ path, kind string }{{"/categorias/{id}", "category"}, {"/productos/{id}", "product"}, {"/variantes/{id}", "variant"}} {
		mux.HandleFunc("PATCH "+root+route.path, s.catalogMutation(route.kind, false))
	}
	mux.HandleFunc("PUT "+root+"/sucursales/{sucursal_id}/ofertas/{variante_id}", s.catalogProtected(true, func(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
		var in struct {
			Precio     *string `json:"precio"`
			Disponible *bool   `json:"disponible"`
		}
		if e := decode(w, r, &in); e != nil {
			return nil, 0, e
		}
		if in.Precio == nil || in.Disponible == nil {
			return nil, 0, invalid("Precio y disponibilidad son obligatorios")
		}
		v, e := o.SaveOffer(ctx, r.PathValue("sucursal_id"), r.PathValue("variante_id"), catalog.Offer{Precio: *in.Precio, Disponible: *in.Disponible})
		return v, 200, e
	}))
}
func (s *business) catalogMutation(kind string, create bool) http.HandlerFunc {
	return s.catalogProtected(true, func(ctx context.Context, o *catalog.Operation, r *http.Request, w http.ResponseWriter) (any, int, error) {
		_, in, e := readJSONObject(w, r)
		if e != nil {
			return nil, 0, e
		}
		if in == nil {
			return nil, 0, invalid("Se requiere un objeto JSON")
		}
		var v json.RawMessage
		id := r.PathValue("id")
		code := 200
		if create {
			code = 201
		}
		switch kind {
		case "category":
			v, e = o.SaveCategory(ctx, id, in)
		case "product":
			v, e = o.SaveProduct(ctx, id, in)
		case "variant":
			v, e = o.SaveVariant(ctx, id, r.PathValue("producto_id"), in)
		}
		return v, code, e
	})
}
func (s *business) catalogProtected(mutation bool, action catalogAction) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mutation && !s.origin(r) {
			s.failure(w, denied())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		sc, err := s.authenticated(ctx, r)
		if err != nil {
			s.failure(w, err)
			return
		}
		if mutation && !security.CSRFValid(sc.token, r.Header.Get("X-CSRF-Token")) {
			s.failure(w, denied())
			return
		}
		for _, key := range []string{"comercio_id", "sucursal_id", "id", "producto_id", "variante_id"} {
			if id := r.PathValue(key); id != "" && !security.ValidID(id) {
				s.failure(w, invalid("Identificador inválido"))
				return
			}
		}
		for _, key := range []string{"comercio_id", "sucursal_id", "id", "producto_id", "variante_id"} {
			r.SetPathValue(key, strings.ToLower(r.PathValue(key)))
		}
		var data any
		var code int
		err = s.catalog.Within(ctx, sc.user.ID, r.PathValue("comercio_id"), r.PathValue("sucursal_id"), mutation, func(o *catalog.Operation) error {
			var e error
			if mutation {
				data, code, e = executeIdempotent(ctx, w, r, o, func() (any, int, error) { return action(ctx, o, r, w) })
			} else {
				data, code, e = action(ctx, o, r, w)
			}
			return e
		})
		if err != nil {
			s.failure(w, err)
			return
		}
		write(w, code, data)
	}
}
