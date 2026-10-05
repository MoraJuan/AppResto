package httpapi_test

import . "app-resto/backend/internal/httpapi"

import (
	"app-resto/backend/internal/admin"
	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/bootstrap"
	"app-resto/backend/internal/catalog"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log/slog"
	"net/http"
	"os"
	"sync"
	"testing"
	"time"
)

func testCatalog(t *testing.T, ap, _ *pgxpool.Pool) {
	ctx := context.Background()
	// Several connections exercise the catalog lock rather than the legacy
	// integration pool's size of one.
	pool, err := database.Open(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	h, err := bootstrap.Business(pool, config.Config{Port: "8080", AllowedOrigins: []string{origin}, SessionTTL: 24 * time.Hour}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	seed := func(slug, email string) admin.Result {
		r, e := admin.Alta(ctx, ap, admin.Input{Comercio: slug, Slug: slug, Sucursal: "Principal", Nombre: "Cat Owner", Email: email}, func() (string, error) { return password, nil })
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	a := seed("catalog-a", "catalog-owner-a@example.test")
	b := seed("catalog-b", "catalog-owner-b@example.test")
	ca := login(t, h, "catalog-owner-a@example.test")
	cb := login(t, h, "catalog-owner-b@example.test")
	base := "/api/v1/comercios/" + a.ComercioID
	other := "/api/v1/comercios/" + b.ComercioID
	create := func(path string, body any) string {
		r := request(h, ca, "POST", base+path, body, true)
		status(t, r, 201)
		return objectID(t, r)
	}
	cat := create("/categorias", map[string]any{"nombre": "Bebidas", "orden": 1})
	catOther := request(h, cb, "POST", other+"/categorias", map[string]any{"nombre": "Otro"}, true)
	status(t, catOther, 201)
	p := create("/productos", map[string]any{"categoria_id": cat, "nombre": "Café", "tipo": "elaborado"})
	if scalar(t, ap, "SELECT count(*) FROM variante_producto WHERE producto_id=$1 AND activo", p) != 1 {
		t.Fatal("first variant missing")
	}
	if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1 AND entidad IN ('producto','variante_producto')", a.ComercioID) != 2 {
		t.Fatal("product/variant audit not atomic")
	}
	variants := func() []catalog.Product {
		r := request(h, ca, "GET", base+"/productos", nil, false)
		status(t, r, 200)
		var ps []catalog.Product
		if e := json.Unmarshal(r.body, &ps); e != nil {
			t.Fatal(e)
		}
		return ps
	}
	v := variants()[0].Variantes[0].ID
	secondBranch := create("/sucursales", map[string]any{"nombre": "Centro"})
	branchPath := func(id string) string { return base + "/sucursales/" + id }
	status(t, request(h, ca, "GET", branchPath(a.SucursalID)+"/catalogo", nil, false), 200)
	status(t, request(h, ca, "GET", branchPath(b.SucursalID)+"/catalogo", nil, false), 404)
	status(t, request(h, cb, "GET", base+"/productos", nil, false), 403)
	// PostgreSQL isolation remains effective without HTTP authorization.
	otherID, _ := security.ID(b.ComercioID)
	if e := database.NewTransactions(pool).Within(ctx, a.UsuarioID, b.ComercioID, func(q *db.Queries) error {
		rows, e := q.CatalogCategories(ctx, otherID)
		if e != nil {
			return e
		}
		if string(rows) != "[]" {
			t.Fatal("RLS exposed another commerce's catalog")
		}
		return nil
	}); e != nil {
		t.Fatal(e)
	}
	newID, _ := security.UUID()
	rlsError := database.NewTransactions(pool).Within(ctx, a.UsuarioID, b.ComercioID, func(q *db.Queries) error {
		_, e := q.CatalogCreateCategory(ctx, db.CatalogCreateCategoryParams{ID: newID, ComercioID: otherID, Data: []byte(`{"nombre":"Forbidden","orden":0,"activo":true}`)})
		return database.ApplicationError(e)
	})
	var denied *apperror.Error
	if !errors.As(rlsError, &denied) || denied.Kind != apperror.Denied {
		t.Fatalf("RLS did not reject catalog write: %v", rlsError)
	}
	status(t, request(h, ca, "POST", base+"/productos", map[string]any{"categoria_id": objectID(t, catOther), "nombre": "Invalid", "tipo": "reventa"}, true), 404)
	if scalar(t, ap, "SELECT count(*) FROM producto WHERE nombre='Invalid'") != 0 {
		t.Fatal("partial product persisted")
	}
	offerPath := branchPath(a.SucursalID) + "/ofertas/" + v
	for _, price := range []any{"0", "-1", "1.00001", "NaN", 123} {
		status(t, request(h, ca, "PUT", offerPath, map[string]any{"precio": price, "disponible": true}, true), 400)
	}
	status(t, request(h, ca, "PUT", offerPath, map[string]any{"precio": "1250.1234", "disponible": true}, false), 403)
	status(t, request(h, ca, "PUT", offerPath, map[string]any{"precio": "1250.1234", "disponible": true}, true), 200)
	status(t, request(h, ca, "PUT", offerPath, map[string]any{"precio": "1250.1234", "disponible": true}, true), 200)
	status(t, request(h, ca, "PUT", branchPath(secondBranch)+"/ofertas/"+v, map[string]any{"precio": "2000", "disponible": false}, true), 200)
	if scalar(t, ap, "SELECT count(*) FROM oferta_sucursal WHERE variante_id=$1", v) != 2 {
		t.Fatal("offer repeated or branch missing")
	}
	assertOffer := func(branch, price string, available bool) {
		r := request(h, ca, "GET", branchPath(branch)+"/ofertas", nil, false)
		status(t, r, 200)
		var rows []struct {
			Precio     string `json:"precio"`
			Disponible bool   `json:"disponibilidad_efectiva"`
		}
		if e := json.Unmarshal(r.body, &rows); e != nil {
			t.Fatal(e)
		}
		if len(rows) != 1 || rows[0].Precio != price || rows[0].Disponible != available {
			t.Fatalf("unexpected offer: %s", r.body)
		}
	}
	assertOffer(a.SucursalID, "1250.1234", true)
	assertOffer(secondBranch, "2000.0000", false)
	status(t, request(h, ca, "PATCH", base+"/categorias/"+cat, map[string]any{"activo": false}, true), 200)
	assertOffer(a.SucursalID, "1250.1234", false)
	status(t, request(h, ca, "PATCH", base+"/categorias/"+cat, map[string]any{"activo": true}, true), 200)
	status(t, request(h, ca, "PATCH", base+"/productos/"+p, map[string]any{"nombre": "Café actualizado", "descripcion": nil}, true), 200)
	status(t, request(h, ca, "PATCH", base+"/variantes/"+v, map[string]any{"activo": false}, true), 409)
	v2 := create("/productos/"+p+"/variantes", map[string]any{"nombre": "Grande", "unidad": "unidad"})
	// Concurrent last-variant deactivation must leave exactly one active variant.
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for _, id := range []string{v, v2} {
		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			codes <- request(h, ca, "PATCH", base+"/variantes/"+id, map[string]any{"activo": false}, true).code
		}(id)
	}
	wg.Wait()
	close(codes)
	counts := map[int]int{}
	for code := range codes {
		counts[code]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatalf("last variant concurrency: %v", counts)
	}
	status(t, request(h, ca, "PATCH", base+"/productos/"+p, map[string]any{"activo": false}, true), 200)
	for _, id := range []string{v, v2} {
		status(t, request(h, ca, "PATCH", base+"/variantes/"+id, map[string]any{"activo": false}, true), 200)
	}
	status(t, request(h, ca, "PATCH", base+"/productos/"+p, map[string]any{"activo": true}, true), 409)
	status(t, request(h, ca, "PATCH", base+"/variantes/"+v, map[string]any{"activo": true, "sku": nil}, true), 200)
	status(t, request(h, ca, "PATCH", base+"/productos/"+p, map[string]any{"activo": true}, true), 200)
	status(t, request(h, ca, "PATCH", base+"/productos/"+p, map[string]any{"activo": nil}, true), 400)
	status(t, request(h, ca, "PATCH", base+"/productos/"+p, map[string]any{"controla_stock": true}, true), 400)
	// Database invariant also rejects products created without a first variant.
	tx, e := ap.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	_, e = tx.Exec(ctx, "INSERT INTO producto(id,comercio_id,categoria_id,nombre,tipo) VALUES(gen_random_uuid(),$1,$2,'Incomplete','reventa')", a.ComercioID, cat)
	if e != nil {
		t.Fatal(e)
	}
	if tx.Commit(ctx) == nil {
		t.Fatal("database accepted product without active variant")
	}
	if scalar(t, ap, "SELECT count(*) FROM producto WHERE nombre='Incomplete'") != 0 {
		t.Fatal("incomplete product persisted")
	}
	// Role changes and revoked memberships are checked on every request.
	for i, role := range []string{"encargado", "cajero", "mozo", "cocina"} {
		email := role + "-catalog@example.test"
		create("/miembros", map[string]any{"email": email, "nombre": role, "password": password, "rol": role})
		staff := login(t, h, email)
		status(t, request(h, staff, "GET", branchPath(a.SucursalID)+"/catalogo", nil, false), 200)
		want := 403
		if i == 0 {
			want = 200
		}
		status(t, request(h, staff, "PATCH", base+"/categorias/"+cat, map[string]any{"orden": 2}, true), want)
		status(t, request(h, staff, "PATCH", base+"/sucursales/"+a.SucursalID, map[string]any{"nombre": "Forbidden"}, true), 403)
		if role == "encargado" {
			if _, e := ap.Exec(ctx, "UPDATE miembro_comercio SET activo=false WHERE comercio_id=$1 AND usuario_id=(SELECT id FROM usuario WHERE email=$2)", a.ComercioID, email); e != nil {
				t.Fatal(e)
			}
			status(t, request(h, staff, "GET", branchPath(a.SucursalID)+"/catalogo", nil, false), 403)
		}
	}
	status(t, request(h, ca, "PATCH", base+"/sucursales/"+secondBranch, map[string]any{"activo": false}, true), 200)
	status(t, request(h, ca, "GET", branchPath(secondBranch)+"/catalogo", nil, false), 404)
	status(t, request(h, ca, "PUT", branchPath(secondBranch)+"/ofertas/"+v, map[string]any{"precio": "1", "disponible": true}, true), 404)
	if _, e := ap.Exec(ctx, "UPDATE comercio SET estado='inactivo' WHERE id=$1", a.ComercioID); e != nil {
		t.Fatal(e)
	}
	status(t, request(h, ca, "GET", branchPath(a.SucursalID)+"/catalogo", nil, false), 403)
	if _, e := ap.Exec(ctx, "UPDATE comercio SET estado='activo' WHERE id=$1", a.ComercioID); e != nil {
		t.Fatal(e)
	}
	status(t, request(h, ca, "POST", "/api/v1/auth/logout", nil, true), 204)
	status(t, request(h, ca, "GET", branchPath(a.SucursalID)+"/catalogo", nil, false), http.StatusUnauthorized)
}
