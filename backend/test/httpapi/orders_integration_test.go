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
	return result{code: w.Code, path: path, body: w.Body.Bytes(), cookies: w.Result().Cookies()}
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
	mostrador := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador", "nombre_contacto": "Mostrador histórico"}, "history-counter-order")
	status(t, mostrador, 201)
	retiro := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "retiro", "nombre_contacto": "Retiro histórico"}, "history-pickup-order")
	status(t, retiro, 201)
	status(t, request(h, c, "GET", branch+"/ventas?canal=mostrador&page=1&page_size=10", nil, false), 200)
	retiroSales := request(h, c, "GET", branch+"/ventas?canal=retiro&page=1&page_size=10", nil, false)
	status(t, retiroSales, 200)
	if !strings.Contains(string(retiroSales.body), objectID(t, retiro)) {
		t.Fatalf("pickup channel not in sales history: %s", retiroSales.body)
	}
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
	status(t, request(h, kitchen, "GET", branch+"/ventas", nil, false), 403)
	wrongTenant := strings.Replace(branch, a.ComercioID, "00000000-0000-0000-0000-000000000001", 1)
	status(t, request(h, c, "GET", wrongTenant+"/pagos", nil, false), 403)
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
	if n := scalar(t, ap, "SELECT count(*) FROM pedido WHERE comercio_id=$1", a.ComercioID); n != 3 {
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
	testCashBoxes(t, h, ap, otherClient, c, "/api/v1/comercios/"+other.ComercioID+"/sucursales/"+other.SucursalID)
	testCancellationFlow(t, h, ap, c, branch, variant)
	testDiningFlow(t, h, ap, c, branch, variant)
	testAccountsTransferFlow(t, h, ap, c, branch, variant)
	testRefundFlow(t, h, ap, c, branch, variant)
	_ = winning
}

func testAccountsTransferFlow(t *testing.T, h http.Handler, ap *pgxpool.Pool, c client, branch, variant string) {
	t.Helper()
	status(t, requestKey(h, c, "PUT", branch+"/ofertas/"+variant, map[string]any{"precio": "0.3333", "disponible": true}, "ef-flow-price"), 200)
	makeTable := func(n int, key string) string {
		r := requestKey(h, c, "POST", branch+"/mesas", map[string]any{"numero": n, "capacidad": 2, "estado_servicio": "habilitada", "activo": true, "x": n - 80, "y": 5}, key)
		status(t, r, 201)
		return objectID(t, r)
	}
	sourceTable, destinationTable := makeTable(91, "ef-flow-table-source"), makeTable(92, "ef-flow-table-destination")
	openOrder := func(table, key string) (string, int64) {
		r := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "salon", "mesa_id": table, "comensales": 2}, key)
		status(t, r, 201)
		var v struct {
			ID      string `json:"id"`
			Version int64  `json:"version"`
		}
		if err := json.Unmarshal(r.body, &v); err != nil || v.ID == "" {
			t.Fatalf("open order invalid: %s err=%v", r.body, err)
		}
		return v.ID, v.Version
	}
	source, sourceVersion := openOrder(sourceTable, "ef-flow-order-source")
	draft := requestKey(h, c, "PUT", branch+"/pedidos/"+source+"/borrador", map[string]any{"version_esperada": sourceVersion, "items": []map[string]any{{"variante_id": variant, "cantidad": "3"}}}, "ef-flow-draft")
	status(t, draft, 200)
	var draftOrder struct {
		Version int64 `json:"version"`
		Items   []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	if err := json.Unmarshal(draft.body, &draftOrder); err != nil || len(draftOrder.Items) != 1 {
		t.Fatalf("draft line missing: %s err=%v", draft.body, err)
	}
	itemID := draftOrder.Items[0].ID
	confirmedRound := requestKey(h, c, "POST", branch+"/pedidos/"+source+"/confirmar", map[string]any{"version_esperada": draftOrder.Version}, "ef-flow-confirm-round")
	status(t, confirmedRound, 200)
	var confirmedOrder struct {
		Version int64  `json:"version"`
		Total   string `json:"total_confirmado"`
	}
	if err := json.Unmarshal(confirmedRound.body, &confirmedOrder); err != nil || confirmedOrder.Total != "1.00" {
		t.Fatalf("four-decimal line total mismatch: %s err=%v", confirmedRound.body, err)
	}
	sourceVersion = confirmedOrder.Version
	type accountResponse struct {
		Order struct {
			Version int64 `json:"version"`
		} `json:"pedido"`
		Account struct {
			ID    string `json:"id"`
			Total string `json:"total"`
		} `json:"cuenta"`
	}
	createAccount := func(orderID string, version int64, key string) accountResponse {
		r := requestKey(h, c, "POST", branch+"/pedidos/"+orderID+"/cuentas", map[string]any{"version_esperada_pedido": version}, key)
		status(t, r, 201)
		var a accountResponse
		if err := json.Unmarshal(r.body, &a); err != nil || a.Account.ID == "" {
			t.Fatalf("account create invalid: %s err=%v", r.body, err)
		}
		return a
	}
	a := createAccount(source, sourceVersion, "ef-flow-account-a")
	sourceVersion = a.Order.Version
	b := createAccount(source, sourceVersion, "ef-flow-account-b")
	sourceVersion = b.Order.Version
	allocate := func(accountID, quantity, key string) {
		r := requestKey(h, c, "PUT", branch+"/pedidos/"+source+"/cuentas/"+accountID+"/asignaciones", map[string]any{"version_esperada": sourceVersion, "items": []map[string]any{{"item_id": itemID, "cantidad": quantity}}}, key)
		status(t, r, 200)
		var v struct {
			Version int64 `json:"version_pedido"`
			Items   []struct {
				Amount string `json:"importe"`
			} `json:"items"`
		}
		if err := json.Unmarshal(r.body, &v); err != nil || len(v.Items) != 1 {
			t.Fatalf("assignment invalid: %s err=%v", r.body, err)
		}
		sourceVersion = v.Version
		if accountID == a.Account.ID && v.Items[0].Amount != "0.33" {
			t.Fatalf("first split must carry rounded historical cents, got %s", r.body)
		}
		if accountID == b.Account.ID && v.Items[0].Amount != "0.67" {
			t.Fatalf("last split must receive the exact residual cents, got %s", r.body)
		}
	}
	allocate(a.Account.ID, "1", "ef-flow-assign-a")
	allocate(b.Account.ID, "2", "ef-flow-assign-b")
	confirmAccount := func(orderID, accountID string, version int64, key string) int64 {
		r := requestKey(h, c, "POST", branch+"/pedidos/"+orderID+"/cuentas/"+accountID+"/confirmar", map[string]any{"version_esperada": version}, key)
		status(t, r, 200)
		var v struct {
			Order struct {
				Version int64 `json:"version"`
			} `json:"pedido"`
		}
		if err := json.Unmarshal(r.body, &v); err != nil || v.Order.Version == 0 {
			t.Fatalf("account confirmation invalid: %s err=%v", r.body, err)
		}
		return v.Order.Version
	}
	sourceVersion = confirmAccount(source, a.Account.ID, sourceVersion, "ef-flow-confirm-a")
	active := request(h, c, "GET", branch+"/caja/actual", nil, false)
	status(t, active, 200)
	if strings.TrimSpace(string(active.body)) == "null" {
		status(t, requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "0.00"}, "ef-flow-open-cash"), 201)
	}
	payA := requestKey(h, c, "POST", branch+"/pedidos/"+source+"/cuentas/"+a.Account.ID+"/pagos", map[string]any{"version_esperada": sourceVersion, "pagos": []map[string]any{{"medio": "efectivo", "importe": "0.33", "efectivo_recibido": "0.33"}}, "cerrar": true}, "ef-flow-pay-a")
	status(t, payA, 200)
	var paidOrder struct {
		Order struct {
			Version int64 `json:"version"`
		} `json:"pedido"`
	}
	if err := json.Unmarshal(payA.body, &paidOrder); err != nil {
		t.Fatalf("partial account payment invalid: %s err=%v", payA.body, err)
	}
	sourceVersion = paidOrder.Order.Version
	tables := request(h, c, "GET", branch+"/mesas", nil, false)
	status(t, tables, 200)
	var tableRows []struct {
		ID       string `json:"id"`
		Occupied bool   `json:"ocupada"`
	}
	if err := json.Unmarshal(tables.body, &tableRows); err != nil {
		t.Fatal(err)
	}
	sourceOccupied := false
	for _, row := range tableRows {
		if row.ID == sourceTable {
			sourceOccupied = row.Occupied
		}
	}
	if !sourceOccupied {
		t.Fatalf("table released while a second account remains unpaid: %s", tables.body)
	}
	reassignPaid := requestKey(h, c, "PUT", branch+"/pedidos/"+source+"/cuentas/"+a.Account.ID+"/asignaciones", map[string]any{"version_esperada": sourceVersion, "items": []map[string]any{{"item_id": itemID, "cantidad": "1"}}}, "ef-flow-reassign-paid")
	status(t, reassignPaid, 409)
	destination, destinationVersion := openOrder(destinationTable, "ef-flow-order-destination")
	d := createAccount(destination, destinationVersion, "ef-flow-account-destination")
	destinationVersion = d.Order.Version
	commandsBefore := scalar(t, ap, "SELECT count(*) FROM comanda WHERE pedido_id=$1::uuid", source)
	stockBefore := scalar(t, ap, "SELECT count(*) FROM movimiento_stock WHERE item_pedido_id=$1::uuid", itemID)
	transfer := requestKey(h, c, "POST", branch+"/pedidos/"+source+"/traslados", map[string]any{"version_esperada_origen": sourceVersion, "version_esperada_destino": destinationVersion, "pedido_destino_id": destination, "cuenta_origen_id": b.Account.ID, "cuenta_destino_id": d.Account.ID, "motivo": "Reubicar consumo", "items": []map[string]any{{"item_id": itemID, "cantidad": "2", "cuenta_origen_id": b.Account.ID, "cuenta_destino_id": d.Account.ID}}}, "ef-flow-transfer")
	status(t, transfer, 201)
	if !strings.Contains(string(transfer.body), `"importe":"0.67"`) {
		t.Fatalf("transfer did not preserve exact account residual: %s", transfer.body)
	}
	if scalar(t, ap, "SELECT count(*) FROM comanda WHERE pedido_id=$1::uuid", source) != commandsBefore {
		t.Fatal("transfer re-sent or rewrote historical kitchen commands")
	}
	if scalar(t, ap, "SELECT count(*) FROM movimiento_stock WHERE item_pedido_id=$1::uuid", itemID) != stockBefore {
		t.Fatal("transfer consumed stock a second time")
	}
	var moved struct {
		VersionSource      int64 `json:"version_origen"`
		VersionDestination int64 `json:"version_destino"`
	}
	if err := json.Unmarshal(transfer.body, &moved); err != nil || moved.VersionSource == 0 || moved.VersionDestination == 0 {
		t.Fatalf("transfer versions missing: %s err=%v", transfer.body, err)
	}
	sourceVersion = confirmAccount(source, b.Account.ID, moved.VersionSource, "ef-flow-confirm-empty-source")
	closeEmpty := requestKey(h, c, "POST", branch+"/pedidos/"+source+"/cuentas/"+b.Account.ID+"/pagos", map[string]any{"version_esperada": sourceVersion, "pagos": []any{}, "cerrar": true}, "ef-flow-close-empty-source")
	status(t, closeEmpty, 200)
	confirmDest := confirmAccount(destination, d.Account.ID, moved.VersionDestination, "ef-flow-confirm-destination")
	payDest := requestKey(h, c, "POST", branch+"/pedidos/"+destination+"/cuentas/"+d.Account.ID+"/pagos", map[string]any{"version_esperada": confirmDest, "pagos": []map[string]any{{"medio": "efectivo", "importe": "0.67", "efectivo_recibido": "0.67"}}, "cerrar": true}, "ef-flow-pay-destination")
	status(t, payDest, 200)
	if stockAfter := scalar(t, ap, "SELECT count(*) FROM movimiento_stock WHERE item_pedido_id=$1::uuid", itemID); stockAfter != stockBefore {
		t.Fatalf("stock count changed during assignment/payment/transfer: before=%d after=%d", stockBefore, stockAfter)
	}
	tables = request(h, c, "GET", branch+"/mesas", nil, false)
	status(t, tables, 200)
	if err := json.Unmarshal(tables.body, &tableRows); err != nil {
		t.Fatal(err)
	}
	occupied := map[string]bool{}
	for _, row := range tableRows {
		occupied[row.ID] = row.Occupied
	}
	if occupied[sourceTable] || occupied[destinationTable] {
		t.Fatalf("settling all accounts did not release both tables: %s", tables.body)
	}
}

func testDiningFlow(t *testing.T, h http.Handler, ap *pgxpool.Pool, c client, branch, variant string) {
	t.Helper()
	createdSalon := requestKey(h, c, "POST", branch+"/salones", map[string]any{"nombre": "Terraza", "orden": 2}, "flow-salon")
	status(t, createdSalon, 201)
	salon := objectID(t, createdSalon)
	tableResult := requestKey(h, c, "POST", branch+"/mesas", map[string]any{"numero": 90, "capacidad": 4, "salon_id": salon, "nombre": nil, "x": 0, "y": 0, "estado_servicio": "habilitada"}, "flow-table")
	status(t, tableResult, 201)
	table := objectID(t, tableResult)
	status(t, requestKey(h, c, "PUT", branch+"/salones/"+salon+"/plano", map[string]any{"version_esperada": 1, "mesas": []map[string]any{{"id": table, "x": 6, "y": 3}}}, "flow-layout"), 200)
	var salons []struct {
		ID      string `json:"id"`
		Version int64  `json:"version_plano"`
		Tables  []struct {
			ID string `json:"id"`
			X  int    `json:"x"`
			Y  int    `json:"y"`
		} `json:"mesas"`
	}
	res := request(h, c, "GET", branch+"/salones", nil, false)
	status(t, res, 200)
	if e := json.Unmarshal(res.body, &salons); e != nil {
		t.Fatal(e)
	}
	found := false
	for _, s := range salons {
		if s.ID == salon && s.Version == 2 && len(s.Tables) == 1 && s.Tables[0].ID == table && s.Tables[0].X == 6 && s.Tables[0].Y == 3 {
			found = true
		}
	}
	if !found {
		t.Fatalf("salon plan did not persist after reload: %s", res.body)
	}
	open := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "salon", "mesa_id": table, "comensales": 3, "camarero_id": nil}, "flow-open")
	status(t, open, 201)
	var order struct {
		ID      string `json:"id"`
		Version int64  `json:"version"`
		Total   string `json:"total_confirmado"`
		Draft   string `json:"subtotal_borrador"`
		Rounds  []struct {
			ID    string `json:"id"`
			State string `json:"estado"`
			Items []struct {
				ID string `json:"id"`
			} `json:"items"`
		} `json:"rondas"`
	}
	if e := json.Unmarshal(open.body, &order); e != nil || order.ID == "" {
		t.Fatalf("order open response: %s err=%v", open.body, e)
	}
	saveDraft := func(version int64, quantity string, key string) result {
		t.Helper()
		return requestKey(h, c, "PUT", branch+"/pedidos/"+order.ID+"/borrador", map[string]any{"version_esperada": version, "items": []map[string]any{{"variante_id": variant, "cantidad": quantity}}}, key)
	}
	draft := saveDraft(order.Version, "1", "flow-draft-one")
	status(t, draft, 200)
	if e := json.Unmarshal(draft.body, &order); e != nil || order.Version != 2 || order.Draft != "1.00" || order.Total != "0.00" {
		t.Fatalf("unexpected persisted draft: %s err=%v", draft.body, e)
	}
	first := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/confirmar", map[string]any{"version_esperada": order.Version}, "flow-confirm-one")
	status(t, first, 200)
	replay := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/confirmar", map[string]any{"version_esperada": order.Version}, "flow-confirm-one")
	status(t, replay, 200)
	if string(first.body) != string(replay.body) {
		t.Fatal("round confirmation replay changed its response")
	}
	if e := json.Unmarshal(first.body, &order); e != nil || order.Version != 3 || order.Total != "1.00" || len(order.Rounds) != 1 || order.Rounds[0].State != "confirmada" {
		t.Fatalf("first confirmed round incorrect: %s err=%v", first.body, e)
	}
	secondDraft := saveDraft(order.Version, "2", "flow-draft-two")
	status(t, secondDraft, 200)
	if e := json.Unmarshal(secondDraft.body, &order); e != nil || order.Version != 4 || order.Draft != "2.00" {
		t.Fatalf("second draft incorrect: %s err=%v", secondDraft.body, e)
	}
	second := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/confirmar", map[string]any{"version_esperada": order.Version}, "flow-confirm-two")
	status(t, second, 200)
	if e := json.Unmarshal(second.body, &order); e != nil || order.Version != 5 || order.Total != "3.00" || len(order.Rounds) != 2 {
		t.Fatalf("second round confirmation incorrect: %s err=%v", second.body, e)
	}
	commands := request(h, c, "GET", branch+"/comandas", nil, false)
	status(t, commands, 200)
	// The branch KDS also lists commands from other flows in this test (e.g. the
	// cancelled attendance); only this order's commands are asserted here.
	var listed []map[string]json.RawMessage
	if e := json.Unmarshal(commands.body, &listed); e != nil {
		t.Fatal(e)
	}
	var all []map[string]json.RawMessage
	for _, row := range listed {
		var pedidoID string
		if e := json.Unmarshal(row["pedido_id"], &pedidoID); e == nil && pedidoID == order.ID {
			all = append(all, row)
		}
	}
	if len(all) != 2 {
		t.Fatalf("expected two digital commands: %s", commands.body)
	}
	var commandID, itemID string
	if e := json.Unmarshal(all[0]["id"], &commandID); e != nil {
		t.Fatal(e)
	}
	var firstItems []struct {
		ID string `json:"id"`
	}
	if e := json.Unmarshal(all[0]["items"], &firstItems); e != nil || len(firstItems) != 1 {
		t.Fatalf("command has no items: %s err=%v", commands.body, e)
	}
	itemID = firstItems[0].ID
	for i, state := range []string{"en_preparacion", "listo", "entregado"} {
		k := fmt.Sprintf("flow-kitchen-%d", i)
		updated := requestKey(h, c, "PATCH", branch+"/comandas/"+commandID+"/items/"+itemID, map[string]any{"estado_cocina": state, "version_esperada": order.Version}, k)
		status(t, updated, 200)
		if e := json.Unmarshal(updated.body, &order); e != nil {
			t.Fatal(e)
		}
	}
	// The kitchen queue drops a command once all its items are handed off.
	queue := kitchenQueue(t, h, c, branch)
	var secondCommandID string
	if e := json.Unmarshal(all[1]["id"], &secondCommandID); e != nil {
		t.Fatal(e)
	}
	if queue[commandID] || !queue[secondCommandID] {
		t.Fatalf("kitchen queue should list only the pending command: delivered=%v pending=%v", queue[commandID], queue[secondCommandID])
	}
	customer := requestKey(h, c, "POST", branch+"/clientes", map[string]any{"nombre": "Flow Customer", "telefono": "2645550199"}, "flow-customer")
	status(t, customer, 201)
	customerID := objectID(t, customer)
	status(t, requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/cliente", map[string]any{"cliente_id": customerID}, "flow-link-customer"), 200)
	order.Version++ // Linking a customer is versioned on the attendance.
	status(t, requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/solicitar-cuenta", map[string]any{"version_esperada": order.Version}, "flow-request-account"), 200)
	var latest struct {
		Version int64 `json:"version"`
	}
	detail := request(h, c, "GET", branch+"/pedidos/"+order.ID, nil, false)
	status(t, detail, 200)
	if e := json.Unmarshal(detail.body, &latest); e != nil {
		t.Fatal(e)
	}
	accountResult := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/cuenta/confirmar", map[string]any{"version_esperada": latest.Version}, "flow-account")
	status(t, accountResult, 200)
	cashMissing := request(h, c, "GET", branch+"/caja/actual", nil, false)
	status(t, cashMissing, 200)
	if strings.TrimSpace(string(cashMissing.body)) != "null" {
		t.Fatalf("expected no active cash session, got %s", cashMissing.body)
	}
	cashOpen := requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "100.00"}, "flow-cash-open")
	status(t, cashOpen, 201)
	var confirmed struct {
		Pedido struct {
			Version int64 `json:"version"`
		} `json:"pedido"`
		Cuenta struct {
			ID    string `json:"id"`
			Saldo string `json:"saldo"`
		} `json:"cuenta"`
	}
	if e := json.Unmarshal(accountResult.body, &confirmed); e != nil || confirmed.Pedido.Version == 0 {
		t.Fatalf("account response: %s err=%v", accountResult.body, e)
	}
	root := strings.Split(branch, "/sucursales/")[0]
	methods := request(h, c, "GET", root+"/medios-pago", nil, false)
	status(t, methods, 200)
	var methodPage struct {
		Items []struct {
			ID         string `json:"id"`
			Integrated bool   `json:"integrado"`
			Editable   bool   `json:"editable"`
		} `json:"items"`
		Total    int `json:"total"`
		Page     int `json:"page"`
		PageSize int `json:"page_size"`
	}
	if err := json.Unmarshal(methods.body, &methodPage); err != nil || methodPage.Total != 5 || len(methodPage.Items) != 5 || methodPage.Page != 1 || methodPage.PageSize != 5 {
		t.Fatalf("payment method list contract mismatch: %s err=%v", methods.body, err)
	}
	for _, method := range methodPage.Items {
		if method.Integrated == method.Editable {
			t.Fatalf("integrated/editable flags contradict: %s", methods.body)
		}
	}
	cashMethod := requestKey(h, c, "POST", root+"/medios-pago", map[string]any{"nombre": "Efectivo QR", "clase": "efectivo"}, "flow-method-cash")
	status(t, cashMethod, 201)
	cashMethodID := objectID(t, cashMethod)
	cashMethodReplay := requestKey(h, c, "POST", root+"/medios-pago", map[string]any{"nombre": "Efectivo QR", "clase": "efectivo"}, "flow-method-cash")
	status(t, cashMethodReplay, 201)
	if string(cashMethodReplay.body) != string(cashMethod.body) {
		t.Fatal("payment medium idempotency replay changed its response")
	}
	otherMethod := requestKey(h, c, "POST", root+"/medios-pago", map[string]any{"nombre": "Tarjeta empresa", "clase": "otro"}, "flow-method-other")
	status(t, otherMethod, 201)
	otherMethodID := objectID(t, otherMethod)
	// The medium's class in medio_pago, not a fixed list, decides whether cash received applies.
	for i, bad := range []map[string]any{
		{"medio_id": cashMethodID, "importe": "1.00"},
		{"medio_id": otherMethodID, "importe": "1.00", "efectivo_recibido": "1.00"},
		{"medio": "custom:00000000-0000-4000-8000-000000000000", "importe": "1.00"},
		{"medio": "cheque", "importe": "1.00"},
	} {
		status(t, requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/pagos", map[string]any{"version_esperada": confirmed.Pedido.Version, "pagos": []map[string]any{bad}, "cerrar": false}, fmt.Sprintf("flow-payment-bad-medium-%d", i)), 400)
	}
	// An owner-created medium can also be referenced by its code.
	partial := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/pagos", map[string]any{"version_esperada": confirmed.Pedido.Version, "pagos": []map[string]any{{"medio": "efectivo", "importe": "1.00", "efectivo_recibido": "1.50"}, {"medio": "custom:" + otherMethodID, "importe": "1.00"}}, "cerrar": false}, "flow-payment-partial")
	status(t, partial, 200)
	var paid struct {
		Pedido struct {
			Version int64  `json:"version"`
			State   string `json:"estado"`
			Pagado  string `json:"pagado"`
			Saldo   string `json:"saldo"`
		} `json:"pedido"`
		Cuenta struct {
			Saldo string `json:"saldo"`
		} `json:"cuenta"`
		Payments []any `json:"pagos"`
	}
	if e := json.Unmarshal(partial.body, &paid); e != nil || paid.Pedido.Version == 0 || paid.Cuenta.Saldo != "1.00" || paid.Pedido.Pagado != "2.00" || paid.Pedido.Saldo != "1.00" || len(paid.Payments) != 2 {
		t.Fatalf("partial payment response: %s err=%v", partial.body, e)
	}
	reloadedOrder := request(h, c, "GET", branch+"/pedidos/"+order.ID, nil, false)
	status(t, reloadedOrder, 200)
	if !strings.Contains(string(reloadedOrder.body), customerID) || !strings.Contains(string(reloadedOrder.body), "Flow Customer") {
		t.Fatalf("customer link did not survive order reload: %s", reloadedOrder.body)
	}
	customerSales := request(h, c, "GET", branch+"/clientes/"+customerID+"/ventas", nil, false)
	status(t, customerSales, 200)
	if !strings.Contains(string(customerSales.body), order.ID) || !strings.Contains(string(customerSales.body), `"cobrado":"2.00"`) || !strings.Contains(string(customerSales.body), `"saldo":"1.00"`) {
		t.Fatalf("customer sales omitted confirmed partially paid attendance: %s", customerSales.body)
	}
	// Paid attention needs a refund workflow; cancellation must never erase its ledger.
	status(t, requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/cancelar", map[string]any{"version_esperada": paid.Pedido.Version, "motivo": "No borrar cobros"}, "flow-cancel-paid"), 409)
	if scalar(t, ap, "SELECT count(*) FROM pago WHERE cuenta_id=$1::uuid", confirmed.Cuenta.ID) != 2 {
		t.Fatal("failed cancellation changed payment ledger")
	}
	if scalar(t, ap, "SELECT count(*) FROM cuenta_venta WHERE id=$1::uuid AND estado='confirmada'", confirmed.Cuenta.ID) != 1 {
		t.Fatal("failed cancellation annulled paid account")
	}
	over := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/pagos", map[string]any{"version_esperada": paid.Pedido.Version, "pagos": []map[string]any{{"medio": "credito", "importe": "2.00"}}, "cerrar": true}, "flow-payment-overpay")
	status(t, over, 409)
	closeBody := map[string]any{"version_esperada": paid.Pedido.Version, "pagos": []map[string]any{{"medio_id": cashMethodID, "importe": "1.00", "propina": "0.50", "efectivo_recibido": "2.00"}}, "cerrar": true}
	closed := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/pagos", closeBody, "flow-payment-close")
	status(t, closed, 200)
	again := requestKey(h, c, "POST", branch+"/pedidos/"+order.ID+"/pagos", closeBody, "flow-payment-close")
	status(t, again, 200)
	var firstReplay, secondReplay struct {
		Payments []struct {
			ID string `json:"id"`
		} `json:"pagos"`
	}
	if e := json.Unmarshal(closed.body, &firstReplay); e != nil {
		t.Fatal(e)
	}
	if e := json.Unmarshal(again.body, &secondReplay); e != nil {
		t.Fatal(e)
	}
	if len(firstReplay.Payments) != 1 || len(secondReplay.Payments) != 1 || firstReplay.Payments[0].ID != secondReplay.Payments[0].ID {
		t.Fatal("payment idempotency replay did not return the original payment")
	}
	if n := scalar(t, ap, "SELECT count(*) FROM pago p JOIN propina_pago t ON t.comercio_id=p.comercio_id AND t.sucursal_id=p.sucursal_id AND t.pago_id=p.id WHERE p.cuenta_id=$1::uuid AND p.medio_pago_id=$2::uuid AND p.vuelto=0.50 AND t.importe=0.50", confirmed.Cuenta.ID, cashMethodID); n != 1 {
		t.Fatalf("custom cash change/tip mismatch rows=%d", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM pago WHERE cuenta_id=$1::uuid", confirmed.Cuenta.ID); n != 3 {
		t.Fatalf("payment replay duplicated a cash movement: %d payments", n)
	}
	tables := request(h, c, "GET", branch+"/mesas", nil, false)
	status(t, tables, 200)
	var tableRows []struct {
		ID       string `json:"id"`
		Occupied bool   `json:"ocupada"`
	}
	if e := json.Unmarshal(tables.body, &tableRows); e != nil {
		t.Fatal(e)
	}
	for _, row := range tableRows {
		if row.ID == table && row.Occupied {
			t.Fatal("paid and closed order still occupies its table")
		}
	}
	var cash struct {
		Version   int64  `json:"version"`
		Expected  string `json:"efectivo_esperado"`
		SessionID string `json:"sesion_id"`
	}
	active := request(h, c, "GET", branch+"/caja/actual", nil, false)
	status(t, active, 200)
	if e := json.Unmarshal(active.body, &cash); e != nil || cash.Version != 1 || cash.Expected != "102.50" {
		t.Fatalf("cash movement total mismatch: %s err=%v", active.body, e)
	}
	var cashMediumID string
	if err := ap.QueryRow(context.Background(), "SELECT id::text FROM medio_pago WHERE comercio_id=$1::uuid AND codigo='efectivo'", strings.Split(branch, "/")[4]).Scan(&cashMediumID); err != nil {
		t.Fatal(err)
	}
	manualBody := map[string]any{"sesion_id": cash.SessionID, "version_esperada": cash.Version, "tipo": "ingreso", "medio_id": cashMediumID, "importe": "5.00", "motivo": "Fondo de caja", "referencia": "arqueo"}
	manual := requestKey(h, c, "POST", branch+"/caja/movimientos", manualBody, "flow-cash-manual")
	status(t, manual, 201)
	manualReplay := requestKey(h, c, "POST", branch+"/caja/movimientos", manualBody, "flow-cash-manual")
	status(t, manualReplay, 201)
	if string(manual.body) != string(manualReplay.body) {
		t.Fatal("manual cash idempotency replay changed its response")
	}
	status(t, requestKey(h, c, "POST", branch+"/caja/movimientos", manualBody, "flow-cash-manual-stale"), 409)
	active = request(h, c, "GET", branch+"/caja/actual", nil, false)
	status(t, active, 200)
	if e := json.Unmarshal(active.body, &cash); e != nil || cash.Version != 2 || cash.Expected != "107.50" {
		t.Fatalf("manual movement was not reflected in active cash: %s err=%v", active.body, e)
	}
	status(t, requestKey(h, c, "POST", branch+"/caja/cerrar", map[string]any{"efectivo_declarado": "107.50", "version_esperada": cash.Version, "sesion_id": "00000000-0000-0000-0000-000000000001"}, "flow-cash-close-stale-session"), 409)
	status(t, requestKey(h, c, "POST", branch+"/caja/cerrar", map[string]any{"efectivo_declarado": "107.50", "version_esperada": cash.Version, "sesion_id": cash.SessionID}, "flow-cash-close"), 200)
	// Historical reads survive closure and page over all attention, payment and cash rows.
	var paymentID, sessionID, localDate string
	ctx := context.Background()
	if err := ap.QueryRow(ctx, "SELECT id::text FROM pago WHERE cuenta_id=$1::uuid ORDER BY fecha,id LIMIT 1", confirmed.Cuenta.ID).Scan(&paymentID); err != nil {
		t.Fatal(err)
	}
	if err := ap.QueryRow(ctx, "SELECT sesion_caja_id::text FROM pago WHERE cuenta_id=$1::uuid LIMIT 1", confirmed.Cuenta.ID).Scan(&sessionID); err != nil {
		t.Fatal(err)
	}
	branchParts := strings.Split(branch, "/")
	branchID := branchParts[len(branchParts)-1]
	if err := ap.QueryRow(ctx, "SELECT (now() AT TIME ZONE zona_horaria)::date::text FROM sucursal WHERE id=$1::uuid", branchID).Scan(&localDate); err != nil {
		t.Fatal(err)
	}
	dateQuery := "?q=" + order.ID + "&desde=" + localDate + "&hasta=" + localDate + "&page=1&page_size=1"
	status(t, request(h, c, "GET", branch+"/ventas?desde=2026-13-01", nil, false), 400)
	status(t, request(h, c, "GET", branch+"/pagos?page_size=101", nil, false), 400)
	sales := request(h, c, "GET", branch+"/ventas"+dateQuery, nil, false)
	status(t, sales, 200)
	var salesPage struct {
		Items []struct {
			ID      string `json:"id"`
			Estado  string `json:"estado_atencion"`
			Total   string `json:"total_confirmado"`
			Paid    string `json:"cobrado"`
			Balance string `json:"saldo"`
		} `json:"items"`
		Total    int `json:"total"`
		Page     int `json:"page"`
		PageSize int `json:"page_size"`
	}
	if err := json.Unmarshal(sales.body, &salesPage); err != nil || salesPage.Total != 1 || salesPage.Page != 1 || salesPage.PageSize != 1 || len(salesPage.Items) != 1 || salesPage.Items[0].ID != order.ID || salesPage.Items[0].Estado != "cerrada" || salesPage.Items[0].Total != "3.00" || salesPage.Items[0].Paid != "3.00" || salesPage.Items[0].Balance != "0.00" {
		t.Fatalf("closed sale history mismatch: %s err=%v", sales.body, err)
	}
	filtered := request(h, c, "GET", branch+"/ventas?q="+order.ID+"&estado=cerrada&canal=salon&medio=efectivo&page=1&page_size=20", nil, false)
	status(t, filtered, 200)
	if !strings.Contains(string(filtered.body), order.ID) {
		t.Fatalf("sales filters did not find closed salon attendance: %s", filtered.body)
	}
	filteredCustom := request(h, c, "GET", branch+"/ventas?q="+order.ID+"&medio_id="+cashMethodID+"&page=1&page_size=20", nil, false)
	status(t, filteredCustom, 200)
	if !strings.Contains(string(filteredCustom.body), order.ID) {
		t.Fatalf("sales custom medium filter omitted payment: %s", filteredCustom.body)
	}
	saleDetail := request(h, c, "GET", branch+"/ventas/"+order.ID, nil, false)
	status(t, saleDetail, 200)
	var saleParts struct {
		Pedido    map[string]any   `json:"pedido"`
		Cuenta    map[string]any   `json:"cuenta"`
		Pagos     []map[string]any `json:"pagos"`
		Comandas  []any            `json:"comandas"`
		Auditoria []any            `json:"auditoria"`
	}
	if err := json.Unmarshal(saleDetail.body, &saleParts); err != nil || saleParts.Pedido["id"] != order.ID || len(saleParts.Pagos) != 3 || len(saleParts.Comandas) != 2 || len(saleParts.Auditoria) == 0 {
		t.Fatalf("sale detail incomplete: %s err=%v", saleDetail.body, err)
	}
	payments := request(h, c, "GET", branch+"/pagos?canal=salon&medio_id="+cashMethodID+"&estado=cobrado&desde="+localDate+"&hasta="+localDate+"&page=1&page_size=10", nil, false)
	status(t, payments, 200)
	var paymentPage struct {
		Items []struct {
			ID          string `json:"id"`
			Pedido      string `json:"pedido_id"`
			Account     string `json:"cuenta_id"`
			Owner       string `json:"responsable_nombre"`
			Medium      string `json:"medio"`
			MediumName  string `json:"medio_nombre_snapshot"`
			MediumClass string `json:"medio_clase_snapshot"`
			Amount      string `json:"importe"`
			CashID      string `json:"caja_id"`
			Session     string `json:"sesion_caja_id"`
		} `json:"items"`
		Total int `json:"total"`
	}
	if err := json.Unmarshal(payments.body, &paymentPage); err != nil || paymentPage.Total != 1 || len(paymentPage.Items) != 1 || paymentPage.Items[0].Pedido != order.ID || paymentPage.Items[0].Account != confirmed.Cuenta.ID || paymentPage.Items[0].Owner != "Orders Owner" || paymentPage.Items[0].Medium != "custom:"+cashMethodID || paymentPage.Items[0].MediumName != "Efectivo QR" || paymentPage.Items[0].MediumClass != "efectivo" || paymentPage.Items[0].Amount == "" || paymentPage.Items[0].CashID == "" || paymentPage.Items[0].Session != sessionID {
		t.Fatalf("payment history mismatch: %s err=%v", payments.body, err)
	}
	byCode := request(h, c, "GET", branch+"/pagos?medio=custom:"+cashMethodID+"&page=1&page_size=10", nil, false)
	status(t, byCode, 200)
	if err := json.Unmarshal(byCode.body, &paymentPage); err != nil || paymentPage.Total != 1 || paymentPage.Items[0].MediumName != "Efectivo QR" {
		t.Fatalf("payment history by custom medium code mismatch: %s err=%v", byCode.body, err)
	}
	disabledMethod := requestKey(h, c, "DELETE", root+"/medios-pago/"+cashMethodID, map[string]any{"version_esperada": 1}, "flow-method-disable")
	status(t, disabledMethod, 200)
	disabledReplay := requestKey(h, c, "DELETE", root+"/medios-pago/"+cashMethodID, map[string]any{"version_esperada": 1}, "flow-method-disable")
	status(t, disabledReplay, 200)
	if string(disabledMethod.body) != string(disabledReplay.body) {
		t.Fatalf("payment medium DELETE idempotency replay changed its response: first=%s replay=%s", disabledMethod.body, disabledReplay.body)
	}
	if !strings.Contains(string(disabledMethod.body), "Efectivo QR") {
		t.Fatalf("deactivated medium snapshot missing: %s", disabledMethod.body)
	}
	legacyHistory := request(h, c, "GET", branch+"/pagos?medio_id="+cashMethodID+"&page=1&page_size=10", nil, false)
	status(t, legacyHistory, 200)
	if !strings.Contains(string(legacyHistory.body), "Efectivo QR") {
		t.Fatalf("deactivated medium disappeared from payment history: %s", legacyHistory.body)
	}
	member := requestKey(h, c, "POST", root+"/miembros", map[string]any{"email": "history-cashier@example.test", "nombre": "History Cashier", "password": password, "rol": "cajero"}, "history-member")
	status(t, member, 201)
	cashier := login(t, h, "history-cashier@example.test")
	status(t, requestKey(h, cashier, "POST", root+"/medios-pago", map[string]any{"nombre": "No permitido", "clase": "otro"}, "cashier-method-denied"), 403)
	otherActorPayments := request(h, cashier, "GET", branch+"/pagos?desde="+localDate+"&hasta="+localDate+"&page=1&page_size=10", nil, false)
	status(t, otherActorPayments, 200)
	var otherActorPage struct {
		Items []map[string]any `json:"items"`
		Total int              `json:"total"`
	}
	if err := json.Unmarshal(otherActorPayments.body, &otherActorPage); err != nil || otherActorPage.Total != 3 || len(otherActorPage.Items) != 3 {
		t.Fatalf("cashier cannot see all historical payments when actor name is private: %s err=%v", otherActorPayments.body, err)
	}
	otherActorSale := request(h, cashier, "GET", branch+"/ventas/"+order.ID, nil, false)
	status(t, otherActorSale, 200)
	var otherSale struct {
		Payments []any `json:"pagos"`
	}
	if err := json.Unmarshal(otherActorSale.body, &otherSale); err != nil || len(otherSale.Payments) != 3 {
		t.Fatalf("cashier sale detail lost payments for private actor: %s err=%v", otherActorSale.body, err)
	}
	paymentDetail := request(h, c, "GET", branch+"/pagos/"+paymentID, nil, false)
	status(t, paymentDetail, 200)
	if !strings.Contains(string(paymentDetail.body), "Orders Owner") || !strings.Contains(string(paymentDetail.body), order.ID) {
		t.Fatalf("payment detail missing history links: %s", paymentDetail.body)
	}
	sessions := request(h, c, "GET", branch+"/caja/sesiones?page=1&page_size=1", nil, false)
	status(t, sessions, 200)
	if !strings.Contains(string(sessions.body), sessionID) || !strings.Contains(string(sessions.body), "107.50") {
		t.Fatalf("closed session missing from history: %s", sessions.body)
	}
	sessionsByLocalDate := request(h, c, "GET", branch+"/caja/sesiones?desde="+localDate+"&hasta="+localDate+"&page=1&page_size=10", nil, false)
	status(t, sessionsByLocalDate, 200)
	var sessionsPage struct {
		Items []map[string]any `json:"items"`
		Total int              `json:"total"`
	}
	if err := json.Unmarshal(sessionsByLocalDate.body, &sessionsPage); err != nil || sessionsPage.Total < 1 || !strings.Contains(string(sessionsByLocalDate.body), sessionID) {
		t.Fatalf("cash session date range omitted the local operating date: %s err=%v", sessionsByLocalDate.body, err)
	}
	noSessionsInFuture := request(h, c, "GET", branch+"/caja/sesiones?desde=9999-12-30&hasta=9999-12-31&page=1&page_size=10", nil, false)
	status(t, noSessionsInFuture, 200)
	if err := json.Unmarshal(noSessionsInFuture.body, &sessionsPage); err != nil || sessionsPage.Total != 0 || len(sessionsPage.Items) != 0 {
		t.Fatalf("cash session date range was ignored: %s err=%v", noSessionsInFuture.body, err)
	}
	sessionDetail := request(h, c, "GET", branch+"/caja/sesiones/"+sessionID+"?page=1&page_size=10", nil, false)
	status(t, sessionDetail, 200)
	var cashDetail struct {
		Expected   string            `json:"esperado"`
		Declared   string            `json:"declarado"`
		Difference string            `json:"diferencia"`
		Mediums    map[string]string `json:"medios"`
		ByMedium   []struct {
			ID    string `json:"medio_id"`
			Name  string `json:"nombre"`
			Class string `json:"clase"`
			Total string `json:"total"`
		} `json:"medios_detalle"`
		Movements []map[string]any `json:"movimientos"`
		Total     int              `json:"movimientos_total"`
		Page      int              `json:"page"`
		PageSize  int              `json:"page_size"`
	}
	if err := json.Unmarshal(sessionDetail.body, &cashDetail); err != nil || cashDetail.Expected != "107.50" || cashDetail.Declared != "107.50" || cashDetail.Difference != "0.00" || cashDetail.Mediums["efectivo"] != "6.00" || cashDetail.Mediums["custom:"+cashMethodID] != "1.50" || cashDetail.Mediums["custom:"+otherMethodID] != "1.00" || cashDetail.Total != 4 || len(cashDetail.Movements) != 4 || cashDetail.Page != 1 || cashDetail.PageSize != 10 || !strings.Contains(string(sessionDetail.body), "pago_id") || !strings.Contains(string(sessionDetail.body), order.ID) || !strings.Contains(string(sessionDetail.body), "Fondo de caja") || !strings.Contains(string(sessionDetail.body), "\"origen\":\"manual\"") {
		t.Fatalf("cash session reconciliation missing: %s", sessionDetail.body)
	}
	expectedByMedium := map[string]string{"Efectivo": "6.00", "Efectivo QR": "1.50", "Tarjeta empresa": "1.00"}
	if len(cashDetail.ByMedium) != len(expectedByMedium) {
		t.Fatalf("cash session totals by medium: %s", sessionDetail.body)
	}
	for _, m := range cashDetail.ByMedium {
		if expectedByMedium[m.Name] != m.Total || m.ID == "" {
			t.Fatalf("cash session total for %q is %s: %s", m.Name, m.Total, sessionDetail.body)
		}
	}
	status(t, request(h, client{}, "GET", branch+"/ventas", nil, false), 401)
	if n := scalar(t, ap, "SELECT count(*) FROM comanda c JOIN pedido p ON p.id=c.pedido_id WHERE p.id=$1", order.ID); n != 2 {
		t.Fatalf("round replays created duplicate commands: %d", n)
	}
}

func testCancellationFlow(t *testing.T, h http.Handler, ap *pgxpool.Pool, c client, branch, variant string) {
	t.Helper()
	tableResult := requestKey(h, c, "POST", branch+"/mesas", map[string]any{"numero": 95, "capacidad": 4, "x": 20, "y": 5}, "cancel-table")
	status(t, tableResult, 201)
	table := objectID(t, tableResult)
	opened := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "salon", "mesa_id": table}, "cancel-open")
	status(t, opened, 201)
	order := objectID(t, opened)
	path := branch + "/pedidos/" + order
	status(t, requestKey(h, c, "PUT", path+"/borrador", map[string]any{"version_esperada": 1, "items": []map[string]any{{"variante_id": variant, "cantidad": "1"}}}, "cancel-draft"), 200)
	status(t, requestKey(h, c, "POST", path+"/confirmar", map[string]any{"version_esperada": 2}, "cancel-confirm"), 200)
	confirmed := requestKey(h, c, "POST", path+"/cuenta/confirmar", map[string]any{"version_esperada": 3}, "cancel-account")
	status(t, confirmed, 200)
	var account struct {
		Pedido struct {
			Version int64 `json:"version"`
		} `json:"pedido"`
		Cuenta struct {
			ID string `json:"id"`
		} `json:"cuenta"`
	}
	if err := json.Unmarshal(confirmed.body, &account); err != nil {
		t.Fatal(err)
	}
	v := account.Pedido.Version
	// A stale cancellation must not annul accounts, items, or emit an event.
	beforeEvents := scalar(t, ap, "SELECT count(*) FROM evento_salida WHERE entidad_id=$1::uuid", order)
	status(t, requestKey(h, c, "POST", path+"/cancelar", map[string]any{"version_esperada": v - 1, "motivo": "stale"}, "cancel-stale"), 409)
	if scalar(t, ap, "SELECT count(*) FROM cuenta_venta WHERE id=$1::uuid AND estado='confirmada'", account.Cuenta.ID) != 1 {
		t.Fatal("stale cancellation changed confirmed account")
	}
	var command, item string
	if err := ap.QueryRow(context.Background(), "SELECT c.id::text,i.id::text FROM comanda c JOIN item_pedido i ON i.ronda_id=c.ronda_id WHERE c.pedido_id=$1::uuid", order).Scan(&command, &item); err != nil {
		t.Fatal(err)
	}
	cancelBody := map[string]any{"version_esperada": v, "motivo": "Cliente cancela atencion"}
	cancelled := requestKey(h, c, "POST", path+"/cancelar", cancelBody, "cancel-success")
	status(t, cancelled, 200)
	replay := requestKey(h, c, "POST", path+"/cancelar", cancelBody, "cancel-success")
	status(t, replay, 200)
	if string(cancelled.body) != string(replay.body) {
		t.Fatal("cancel replay changed response")
	}
	if scalar(t, ap, "SELECT count(*) FROM cuenta_venta WHERE id=$1::uuid AND estado='anulada' AND total=1", account.Cuenta.ID) != 1 {
		t.Fatal("unpaid confirmed account not annulled with history preserved")
	}
	if scalar(t, ap, "SELECT count(*) FROM item_pedido WHERE pedido_id=$1::uuid AND estado='activo'", order) != 0 {
		t.Fatal("cancel left active items")
	}
	if scalar(t, ap, "SELECT count(*) FROM item_pedido WHERE pedido_id=$1::uuid AND estado_cocina='cancelado'", order) != 1 {
		t.Fatal("cancel did not stop kitchen")
	}
	if scalar(t, ap, "SELECT count(*) FROM asignacion_item_cuenta WHERE cuenta_id=$1::uuid", account.Cuenta.ID) != 1 {
		t.Fatal("cancel erased account allocations")
	}
	if scalar(t, ap, "SELECT count(*) FROM evento_salida WHERE entidad_id=$1::uuid", order) != beforeEvents+1 {
		t.Fatal("cancel event missing or duplicated")
	}
	if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE entidad_id=$1::uuid AND accion='pedido.cancelar' AND motivo='Cliente cancela atencion'", order) != 1 {
		t.Fatal("cancel audit/reason missing")
	}
	for i, op := range []struct {
		method, suffix string
		body           map[string]any
	}{
		{"POST", "/confirmar", map[string]any{"version_esperada": v + 1}},
		{"POST", "/cuenta/confirmar", map[string]any{"version_esperada": v + 1}},
		{"PUT", "/borrador", map[string]any{"version_esperada": v + 1, "items": []map[string]any{{"variante_id": variant, "cantidad": "1"}}}},
		{"POST", "/items", map[string]any{"version_esperada": v + 1, "variante_id": variant, "cantidad": "1"}},
		{"POST", "/pagos", map[string]any{"version_esperada": v + 1, "pagos": []map[string]any{{"medio": "efectivo", "importe": "1.00", "efectivo_recibido": "1.00"}}, "cerrar": true}},
	} {
		status(t, requestKey(h, c, op.method, path+op.suffix, op.body, fmt.Sprintf("cancel-block-%d", i)), 409)
	}
	status(t, requestKey(h, c, "PATCH", branch+"/comandas/"+command+"/items/"+item, map[string]any{"version_esperada": v + 1, "estado_cocina": "en_preparacion"}, "cancel-kitchen"), 409)
	if kitchenQueue(t, h, c, branch)[command] {
		t.Fatal("cancelled order still in the kitchen queue")
	}
	if scalar(t, ap, "SELECT count(*) FROM pago WHERE cuenta_id=$1::uuid", account.Cuenta.ID) != 0 {
		t.Fatal("cancelled account accepted payment")
	}
	// Opening a new attendance proves the unique occupied-table guard was released.
	status(t, requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "salon", "mesa_id": table}, "cancel-reopen"), 201)
}

// kitchenQueue returns the ids of the commands the branch kitchen screen lists.
func kitchenQueue(t *testing.T, h http.Handler, c client, branch string) map[string]bool {
	t.Helper()
	res := request(h, c, "GET", branch+"/comandas", nil, false)
	status(t, res, 200)
	var rows []struct {
		ID string `json:"id"`
	}
	if e := json.Unmarshal(res.body, &rows); e != nil {
		t.Fatal(e)
	}
	ids := make(map[string]bool, len(rows))
	for _, r := range rows {
		ids[r.ID] = true
	}
	return ids
}
