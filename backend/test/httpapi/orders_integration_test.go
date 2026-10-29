package httpapi_test

import (
	"app-resto/backend/internal/admin"
	"app-resto/backend/internal/bootstrap"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/database"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func requestKey(h http.Handler, c client, method, path string, body any, key string) result {
	var payload []byte
	if body != nil {
		payload, _ = json.Marshal(body)
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(payload))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	r.Header.Set("Idempotency-Key", key)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	r.Header.Set("X-CSRF-Token", c.csrf)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return result{w.Code, w.Body.Bytes(), w.Result().Cookies()}
}

func testOrders(t *testing.T, _ http.Handler, ap *pgxpool.Pool) {
	ctx := context.Background()
	pool, e := database.Open(ctx, os.Getenv("TEST_DATABASE_URL"))
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Close()
	if _, e = pool.Exec(ctx, "SELECT 1"); e != nil {
		t.Fatal(e)
	}
	h, e := bootstrap.Business(pool, config.Config{Port: "8080", AllowedOrigins: []string{origin}, SessionTTL: 24 * time.Hour}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if e != nil {
		t.Fatal(e)
	}
	a, e := admin.Alta(ctx, ap, admin.Input{Comercio: "orders", Slug: "orders-s02", Sucursal: "Principal", Nombre: "Orders Owner", Email: "orders-owner@example.test"}, func() (string, error) { return password, nil })
	if e != nil {
		t.Fatal(e)
	}
	c := login(t, h, "orders-owner@example.test")
	root := "/api/v1/comercios/" + a.ComercioID
	branch := root + "/sucursales/" + a.SucursalID
	table := requestKey(h, c, "POST", branch+"/mesas", map[string]any{"numero": 1, "capacidad": 4, "estado_servicio": "habilitada", "activo": true}, "table-one")
	status(t, table, 201)
	mesa := objectID(t, table)
	if strings.Contains(string(request(h, c, "GET", root+"/sucursales", nil, false).body), "ultimo_numero_pedido") {
		t.Fatal("technical counter leaked through branch API")
	}
	missingKey := request(h, c, "POST", branch+"/mesas", map[string]any{"numero": 2, "capacidad": 2}, true)
	status(t, missingKey, 400)
	category := requestKey(h, c, "POST", root+"/categorias", map[string]any{"nombre": "Prueba"}, "category-one")
	status(t, category, 201)
	cat := objectID(t, category)
	product := requestKey(h, c, "POST", root+"/productos", map[string]any{"categoria_id": cat, "nombre": "Agua", "tipo": "elaborado"}, "product-one")
	status(t, product, 201)
	var variant string
	if e = ap.QueryRow(ctx, "SELECT id::text FROM variante_producto WHERE producto_id=$1::uuid AND activo", objectID(t, product)).Scan(&variant); e != nil {
		t.Fatal(e)
	}
	offer := requestKey(h, c, "PUT", branch+"/ofertas/"+variant, map[string]any{"precio": "1.0000", "disponible": true}, "offer-one")
	status(t, offer, 200)
	input := map[string]any{"canal": "salon", "mesa_id": mesa, "nombre_contacto": "Ana"}
	created := requestKey(h, c, "POST", branch+"/pedidos", input, "order-one")
	status(t, created, 201)
	var order struct {
		ID      string `json:"id"`
		Version int    `json:"version"`
		Items   []any  `json:"items"`
		Total   string `json:"total"`
	}
	if e = json.Unmarshal(created.body, &order); e != nil {
		t.Fatal(e)
	}
	if order.ID == "" || order.Version != 1 || order.Total != "0.00" || len(order.Items) != 0 {
		t.Fatalf("unexpected direct empty order: %s", created.body)
	}
	mesas := request(h, c, "GET", branch+"/mesas", nil, false)
	status(t, mesas, 200)
	var mesaRows []struct {
		ID       string `json:"id"`
		OpenID   string `json:"pedido_abierto_id"`
		Occupied bool   `json:"ocupada"`
	}
	if e = json.Unmarshal(mesas.body, &mesaRows); e != nil {
		t.Fatal(e)
	}
	if len(mesaRows) != 1 || mesaRows[0].ID != mesa || mesaRows[0].OpenID != order.ID || !mesaRows[0].Occupied {
		t.Fatalf("table occupancy did not reflect the open order: %s", mesas.body)
	}
	replay := requestKey(h, c, "POST", branch+"/pedidos", input, "order-one")
	status(t, replay, 201)
	if string(created.body) != string(replay.body) {
		t.Fatalf("idempotent replay differed: %s / %s", created.body, replay.body)
	}
	duplicate := requestKey(h, c, "POST", branch+"/pedidos", input, "order-two")
	status(t, duplicate, 409)
	itemInput := map[string]any{"variante_id": variant, "cantidad": "1.005", "version_esperada": 1}
	added := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/items", itemInput, "item-one")
	status(t, added, 201)
	var itemResp struct {
		Version int    `json:"version"`
		Total   string `json:"total"`
		Items   []struct {
			Importe  string `json:"importe"`
			Precio   string `json:"precio_unitario"`
			Cantidad string `json:"cantidad"`
		} `json:"items"`
	}
	if e = json.Unmarshal(added.body, &itemResp); e != nil {
		t.Fatal(e)
	}
	if itemResp.Version != 2 || itemResp.Total != "1.01" || len(itemResp.Items) != 1 || itemResp.Items[0].Importe != "1.01" || itemResp.Items[0].Precio != "1.0000" || itemResp.Items[0].Cantidad != "1.005000" {
		t.Fatalf("exact decimal snapshot mismatch: %s", added.body)
	}
	status(t, requestKey(h, c, "PUT", branch+"/ofertas/"+variant, map[string]any{"precio": "1.0000", "disponible": false}, "offer-disable"), 200)
	status(t, requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/items", map[string]any{"variante_id": variant, "cantidad": "1", "version_esperada": 2}, "unavailable-item"), 404)
	status(t, requestKey(h, c, "PUT", branch+"/ofertas/"+variant, map[string]any{"precio": "1.0000", "disponible": true}, "offer-enable"), 200)
	stale := requestKey(h, c, "PATCH", branch+"/pedidos/"+order.ID, map[string]any{"observaciones": "stale", "version_esperada": 1}, "stale-one")
	status(t, stale, 409)
	if n := scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1 AND entidad IN ('mesa','pedido','item_pedido')", a.ComercioID); n < 3 {
		t.Fatalf("missing order audit rows: %d", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM evento_salida WHERE comercio_id=$1 AND entidad IN ('mesa','pedido','item_pedido')", a.ComercioID); n < 3 {
		t.Fatalf("missing S01 outbox events: %d", n)
	}
	// The kitchen role can read orders but cannot create, edit, or manage tables.
	member := request(h, c, "POST", root+"/miembros", map[string]any{"email": "orders-kitchen@example.test", "nombre": "Kitchen", "password": password, "rol": "cocina"}, true)
	status(t, member, 201)
	kitchen := login(t, h, "orders-kitchen@example.test")
	status(t, request(h, kitchen, "GET", branch+"/mesas", nil, false), 200)
	status(t, request(h, kitchen, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador"}, true), 403)
	status(t, request(h, kitchen, "POST", branch+"/mesas", map[string]any{"numero": 99, "capacidad": 1}, true), 403)
	// Audit failure rolls back the order, sequence reservation and idempotency key together.
	if _, e = ap.Exec(ctx, "REVOKE INSERT ON auditoria FROM app_resto_app"); e != nil {
		t.Fatal(e)
	}
	rolled := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador"}, "audit-rollback")
	status(t, rolled, 403)
	if _, e = ap.Exec(ctx, "GRANT INSERT ON auditoria TO app_resto_app"); e != nil {
		t.Fatal(e)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM pedido WHERE comercio_id=$1", a.ComercioID); n != 1 {
		t.Fatalf("order survived audit rollback: %d", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM clave_idempotencia WHERE comercio_id=$1 AND clave='audit-rollback'", a.ComercioID); n != 0 {
		t.Fatalf("idempotency key survived rollback: %d", n)
	}
	// The required reason and expected version preserve the item's history, then cancellation releases the table.
	itemID := ""
	if e = ap.QueryRow(ctx, "SELECT id::text FROM item_pedido WHERE pedido_id=$1::uuid", order.ID).Scan(&itemID); e != nil {
		t.Fatal(e)
	}
	voided := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/items/"+itemID+"/anular", map[string]any{"motivo": "CorrecciÃ³n", "version_esperada": 2}, "void-item")
	status(t, voided, 200)
	cancelled := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/cancelar", map[string]any{"motivo": "Fin de prueba", "version_esperada": 3}, "cancel-order")
	status(t, cancelled, 200)
	mozoMember := request(h, c, "POST", root+"/miembros", map[string]any{"email": "orders-waiter@example.test", "nombre": "Waiter", "password": password, "rol": "mozo"}, true)
	status(t, mozoMember, 201)
	mozo := login(t, h, "orders-waiter@example.test")
	mozoCreated := requestKey(h, mozo, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador", "observaciones": "Nota"}, "waiter-order")
	status(t, mozoCreated, 201)
	var mozoOrder struct {
		ID      string `json:"id"`
		Version int    `json:"version"`
	}
	if e = json.Unmarshal(mozoCreated.body, &mozoOrder); e != nil {
		t.Fatal(e)
	}
	mozoPatch := requestKey(h, mozo, "PATCH", branch+"/pedidos/"+mozoOrder.ID, map[string]any{"observaciones": nil, "version_esperada": 1}, "waiter-patch")
	status(t, mozoPatch, 200)
	mozoAdded := requestKey(h, mozo, "POST", branch+"/pedidos/"+mozoOrder.ID+"/items", map[string]any{"variante_id": variant, "cantidad": "1", "observaciones": "Sin hielo", "version_esperada": 2}, "waiter-item")
	status(t, mozoAdded, 201)
	var mozoItem struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
		Version int `json:"version"`
	}
	if e = json.Unmarshal(mozoAdded.body, &mozoItem); e != nil || len(mozoItem.Items) != 1 {
		t.Fatalf("mozo item response: %s err=%v", mozoAdded.body, e)
	}
	mozoItemPatch := requestKey(h, mozo, "PATCH", branch+"/pedidos/"+mozoOrder.ID+"/items/"+mozoItem.Items[0].ID, map[string]any{"cantidad": "2", "observaciones": nil, "version_esperada": 3}, "waiter-item-patch")
	status(t, mozoItemPatch, 200)
	status(t, requestKey(h, mozo, "POST", branch+"/pedidos/"+mozoOrder.ID+"/items/"+mozoItem.Items[0].ID+"/anular", map[string]any{"motivo": "No autorizado", "version_esperada": 4}, "waiter-void"), 403)
	// Two real transactions racing for one table produce one winner; rolled-back number allocation leaves no gaps.
	type raceResult struct {
		status int
		id     string
	}
	race := make(chan raceResult, 2)
	var wg sync.WaitGroup
	for _, key := range []string{"table-race-a", "table-race-b"} {
		wg.Add(1)
		go func(key string) {
			defer wg.Done()
			res := requestKey(h, c, "POST", branch+"/pedidos", input, key)
			var v struct {
				ID string `json:"id"`
			}
			_ = json.Unmarshal(res.body, &v)
			race <- raceResult{res.code, v.ID}
		}(key)
	}
	wg.Wait()
	close(race)
	var winning string
	wins := 0
	for res := range race {
		if res.status == 201 {
			winning = res.id
			wins++
		} else if res.status != 409 {
			t.Fatalf("table race returned %d", res.status)
		}
	}
	if wins != 1 {
		t.Fatalf("expected one table winner, got %d", wins)
	}
	freed := requestKey(h, c, "POST", branch+"/pedidos/"+winning+"/cancelar", map[string]any{"motivo": "Liberar mesa", "version_esperada": 1}, "cancel-race-winner")
	status(t, freed, 200)
	// Concurrent non-table orders reserve a strictly contiguous branch sequence.
	orders := make(chan int, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			res := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador"}, fmt.Sprintf("counter-%d", i))
			orders <- res.code
		}(i)
	}
	wg.Wait()
	close(orders)
	for code := range orders {
		if code != 201 {
			t.Fatalf("concurrent counter request returned %d", code)
		}
	}
	var count, max, min int64
	if e = ap.QueryRow(ctx, "SELECT count(*),max(numero),min(numero) FROM pedido WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid", a.ComercioID, a.SucursalID).Scan(&count, &max, &min); e != nil {
		t.Fatal(e)
	}
	if min != 1 || max != count {
		t.Fatalf("branch order sequence has a gap: count=%d min=%d max=%d", count, min, max)
	}
	// Isolated app role cannot read tables owned by another tenant.
	other, e := admin.Alta(ctx, ap, admin.Input{Comercio: "orders-other", Slug: "orders-other-s02", Sucursal: "Principal", Nombre: "Other Owner", Email: "orders-other@example.test"}, func() (string, error) { return password, nil })
	if e != nil {
		t.Fatal(e)
	}
	tx, e := pool.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback(ctx)
	if _, e = tx.Exec(ctx, "SET LOCAL ROLE app_resto_app"); e != nil {
		t.Fatal(e)
	}
	if _, e = tx.Exec(ctx, "SELECT set_config('app.usuario_id',$1,true),set_config('app.comercio_id',$2,true)", a.UsuarioID, a.ComercioID); e != nil {
		t.Fatal(e)
	}
	var visible int
	if e = tx.QueryRow(ctx, "SELECT count(*) FROM mesa WHERE comercio_id=$1::uuid", other.ComercioID).Scan(&visible); e != nil || visible != 0 {
		t.Fatalf("cross-tenant mesa visibility=%d err=%v", visible, e)
	}
	if _, e = tx.Exec(ctx, "ROLLBACK"); e != nil {
		t.Fatal(e)
	}
	// A competing tenant context cannot create an order for this commerce through the service.
	otherClient := login(t, h, "orders-other@example.test")
	status(t, request(h, otherClient, "GET", branch+"/pedidos", nil, false), 403)
	_ = winning
}
