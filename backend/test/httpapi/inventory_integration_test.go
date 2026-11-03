package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"testing"

	"app-resto/backend/internal/admin"
	"app-resto/backend/internal/database"
	"github.com/jackc/pgx/v5/pgxpool"
)

func scalarText(t *testing.T, p *pgxpool.Pool, query string, args ...any) string {
	t.Helper()
	var value string
	if err := p.QueryRow(context.Background(), query, args...).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func testInventoryParties(t *testing.T, h http.Handler, ap *pgxpool.Pool) {
	ctx := context.Background()
	appPool, e := database.Open(ctx, os.Getenv("TEST_DATABASE_URL"))
	if e != nil {
		t.Fatal(e)
	}
	defer appPool.Close()
	a, e := admin.Alta(ctx, ap, admin.Input{Comercio: "Stock and CRM", Slug: "stock-crm-wave", Sucursal: "Principal", Nombre: "Stock Owner", Email: "stock-owner@example.test"}, func() (string, error) { return password, nil })
	if e != nil {
		t.Fatal(e)
	}
	client := login(t, h, "stock-owner@example.test")
	root := "/api/v1/comercios/" + a.ComercioID
	branch := root + "/sucursales/" + a.SucursalID
	customer := requestKey(h, client, "POST", branch+"/clientes", map[string]any{"nombre": "Ana Cliente", "telefono": "2645550101", "email": nil}, "customer-create")
	status(t, customer, 201)
	customerID := objectID(t, customer)
	clearedCustomer := requestKey(h, client, "PATCH", branch+"/clientes/"+customerID, map[string]any{"telefono": nil}, "customer-clear-phone")
	status(t, clearedCustomer, 200)
	if n := scalar(t, ap, "SELECT count(*) FROM cliente WHERE comercio_id=$1::uuid AND id=$2::uuid AND telefono IS NULL", a.ComercioID, customerID); n != 1 {
		t.Fatal("customer nullable phone was not cleared")
	}
	supplier := requestKey(h, client, "POST", branch+"/proveedores", map[string]any{"nombre": "Distribuidora Uno", "identificacion_fiscal": "30123456789"}, "supplier-create")
	status(t, supplier, 201)
	supplierID := objectID(t, supplier)
	clearedSupplier := requestKey(h, client, "PATCH", branch+"/proveedores/"+supplierID, map[string]any{"identificacion_fiscal": nil}, "supplier-clear-fiscal")
	status(t, clearedSupplier, 200)
	if n := scalar(t, ap, "SELECT count(*) FROM proveedor WHERE comercio_id=$1::uuid AND id=$2::uuid AND identificacion_fiscal IS NULL", a.ComercioID, supplierID); n != 1 {
		t.Fatal("supplier nullable fiscal id was not cleared")
	}
	category := requestKey(h, client, "POST", root+"/categorias", map[string]any{"nombre": "Bebidas"}, "stock-category")
	status(t, category, 201)
	product := requestKey(h, client, "POST", root+"/productos", map[string]any{"categoria_id": objectID(t, category), "nombre": "Agua", "tipo": "reventa"}, "stock-product")
	status(t, product, 201)
	var variant string
	if e = ap.QueryRow(ctx, "SELECT id::text FROM variante_producto WHERE producto_id=$1::uuid AND activo", objectID(t, product)).Scan(&variant); e != nil {
		t.Fatal(e)
	}
	ingredient := requestKey(h, client, "POST", branch+"/insumos", map[string]any{"nombre": "Agua de receta", "unidad_base": "ml", "stock_minimo": "25"}, "ingredient-create")
	status(t, ingredient, 201)
	ingredientID := objectID(t, ingredient)
	recipe := requestKey(h, client, "POST", branch+"/recetas", map[string]any{"variante_id": variant, "componentes": []any{map[string]any{"insumo_id": ingredientID, "cantidad": "2"}}}, "recipe-create-v1")
	status(t, recipe, 201)
	toggle := requestKey(h, client, "PUT", branch+"/catalogo/variantes/"+variant+"/control-stock", map[string]any{"controla_stock": true}, "enable-stock")
	status(t, toggle, 200)
	entryBody := map[string]any{"variante_id": variant, "tipo": "entrada", "cantidad": "10", "motivo": "Saldo inicial"}
	entry := requestKey(h, client, "POST", branch+"/stock/movimientos", entryBody, "initial-stock")
	status(t, entry, 201)
	replay := requestKey(h, client, "POST", branch+"/stock/movimientos", entryBody, "initial-stock")
	status(t, replay, 201)
	ingredientEntry := requestKey(h, client, "POST", branch+"/stock/movimientos", map[string]any{"insumo_id": ingredientID, "tipo": "entrada", "cantidad": "10", "motivo": "Saldo inicial del ingrediente"}, "initial-ingredient-stock")
	status(t, ingredientEntry, 201)
	purchase := requestKey(h, client, "POST", branch+"/compras", map[string]any{"proveedor_id": supplierID, "numero_documento": "FC-A-0001", "lineas": []any{map[string]any{"variante_id": variant, "cantidad": "2", "costo_unitario": "12.5000"}, map[string]any{"insumo_id": ingredientID, "cantidad": "4", "costo_unitario": "1.2500"}}}, "purchase-receipt")
	status(t, purchase, 201)
	purchaseID := objectID(t, purchase)
	var ledgerRows int
	var balance string
	if e = ap.QueryRow(ctx, "SELECT count(*),sum(cantidad)::text FROM movimiento_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND item_stock_id=(SELECT id FROM item_stock WHERE variante_id=$3::uuid AND sucursal_id=$2::uuid)", a.ComercioID, a.SucursalID, variant).Scan(&ledgerRows, &balance); e != nil {
		t.Fatal(e)
	}
	if ledgerRows != 2 || balance != "12.000000" {
		t.Fatalf("ledger rows=%d balance=%s", ledgerRows, balance)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM movimiento_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND tipo='compra'", a.ComercioID, a.SucursalID); n != 2 {
		t.Fatalf("purchase stock movements=%d", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM pago WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid", a.ComercioID, a.SucursalID); n != 0 {
		t.Fatalf("receiving a purchase created a cash payment: %d", n)
	}
	offer := requestKey(h, client, "PUT", branch+"/ofertas/"+variant, map[string]any{"precio": "100.00", "disponible": true}, "stock-offer")
	status(t, offer, 200)
	saleOrder := requestKey(h, client, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador"}, "round-stock-order")
	status(t, saleOrder, 201)
	saleOrderID := objectID(t, saleOrder)
	draft := requestKey(h, client, "PUT", branch+"/pedidos/"+saleOrderID+"/borrador", map[string]any{"version_esperada": 1, "items": []any{map[string]any{"variante_id": variant, "cantidad": "1"}}}, "round-stock-draft")
	status(t, draft, 200)
	current := request(h, client, "GET", branch+"/pedidos/"+saleOrderID, nil, false)
	status(t, current, 200)
	var orderView struct {
		Version int64 `json:"version"`
	}
	if e = json.Unmarshal(current.body, &orderView); e != nil {
		t.Fatal(e)
	}
	confirmed := requestKey(h, client, "POST", branch+"/pedidos/"+saleOrderID+"/confirmar", map[string]any{"version_esperada": orderView.Version}, "confirm-stock-round")
	status(t, confirmed, 200)
	replayConfirmed := requestKey(h, client, "POST", branch+"/pedidos/"+saleOrderID+"/confirmar", map[string]any{"version_esperada": orderView.Version}, "confirm-stock-round")
	status(t, replayConfirmed, 200)
	if string(confirmed.body) != string(replayConfirmed.body) {
		t.Fatal("round confirmation replay changed its response")
	}
	// Stock consumption is part of the same transaction as round confirmation.
	// A shortage must leave the round draft, command, stock, and idempotency key untouched.
	shortOrder := requestKey(h, client, "POST", branch+"/pedidos", map[string]any{"canal": "retiro"}, "short-stock-order")
	status(t, shortOrder, 201)
	shortID := objectID(t, shortOrder)
	shortDraft := requestKey(h, client, "PUT", branch+"/pedidos/"+shortID+"/borrador", map[string]any{"version_esperada": 1, "items": []any{map[string]any{"variante_id": variant, "cantidad": "100"}}}, "short-stock-draft")
	status(t, shortDraft, 200)
	shortBody := map[string]any{"version_esperada": 2}
	shortPath := branch + "/pedidos/" + shortID + "/confirmar"
	shortFailed := requestKey(h, client, "POST", shortPath, shortBody, "short-stock-confirm")
	status(t, shortFailed, 409)
	if n := scalar(t, ap, "SELECT count(*) FROM comanda WHERE pedido_id=$1::uuid", shortID); n != 0 {
		t.Fatalf("failed stock confirmation committed %d commands", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM clave_idempotencia WHERE comercio_id=$1::uuid AND clave='short-stock-confirm'", a.ComercioID); n != 0 {
		t.Fatalf("failed stock confirmation retained idempotency key: %d", n)
	}
	status(t, requestKey(h, client, "POST", branch+"/stock/movimientos", map[string]any{"variante_id": variant, "tipo": "entrada", "cantidad": "100", "motivo": "Reposición para liberar confirmación"}, "short-stock-replenish"), 201)
	status(t, requestKey(h, client, "POST", branch+"/stock/movimientos", map[string]any{"insumo_id": ingredientID, "tipo": "entrada", "cantidad": "200", "motivo": "Reposición de receta"}, "short-ingredient-replenish"), 201)
	shortConfirmed := requestKey(h, client, "POST", shortPath, shortBody, "short-stock-confirm")
	status(t, shortConfirmed, 200)
	status(t, requestKey(h, client, "POST", shortPath, shortBody, "short-stock-confirm"), 200)
	if n := scalar(t, ap, "SELECT count(*) FROM comanda WHERE pedido_id=$1::uuid", shortID); n != 1 {
		t.Fatalf("successful confirmation replay produced %d commands", n)
	}
	// The hook is applied to dine-in, counter, and pickup through the shared round path.
	table := requestKey(h, client, "POST", branch+"/mesas", map[string]any{"numero": 1, "capacidad": 4, "estado_servicio": "habilitada", "activo": true}, "stock-salon-table")
	status(t, table, 201)
	for _, channel := range []string{"salon", "mostrador"} {
		body := map[string]any{"canal": channel}
		if channel == "salon" {
			body["mesa_id"] = objectID(t, table)
		}
		opened := requestKey(h, client, "POST", branch+"/pedidos", body, "stock-channel-"+channel)
		status(t, opened, 201)
		id := objectID(t, opened)
		d := requestKey(h, client, "PUT", branch+"/pedidos/"+id+"/borrador", map[string]any{"version_esperada": 1, "items": []any{map[string]any{"variante_id": variant, "cantidad": "1"}}}, "stock-channel-draft-"+channel)
		status(t, d, 200)
		res := requestKey(h, client, "POST", branch+"/pedidos/"+id+"/confirmar", map[string]any{"version_esperada": 2}, "stock-channel-confirm-"+channel)
		status(t, res, 200)
	}
	var roundID, userID string
	if e = ap.QueryRow(ctx, "SELECT id::text FROM ronda_pedido WHERE comercio_id=$1::uuid AND pedido_id=$2::uuid AND estado='confirmada'", a.ComercioID, saleOrderID).Scan(&roundID); e != nil {
		t.Fatal(e)
	}
	if e = ap.QueryRow(ctx, "SELECT usuario_id::text FROM miembro_comercio WHERE comercio_id=$1::uuid AND rol='propietario'", a.ComercioID).Scan(&userID); e != nil {
		t.Fatal(e)
	}
	for call := 0; call < 1; call++ {
		tx, e := appPool.Begin(ctx)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = tx.Exec(ctx, "SELECT set_config('app.comercio_id',$1,true),set_config('app.usuario_id',$2,true)", a.ComercioID, userID); e != nil {
			_ = tx.Rollback(ctx)
			t.Fatal(e)
		}
		var consumed int
		if e = tx.QueryRow(ctx, "SELECT consumir_stock_ronda($1::uuid,$2::uuid,$3::uuid)", a.ComercioID, a.SucursalID, roundID).Scan(&consumed); e != nil {
			_ = tx.Rollback(ctx)
			t.Fatal(e)
		}
		if consumed != 2 {
			_ = tx.Rollback(ctx)
			t.Fatalf("consumption count=%d on call %d", consumed, call)
		}
		if e = tx.Commit(ctx); e != nil {
			t.Fatal(e)
		}
	}
	// Changing the active recipe after the first successful call must not cause
	// the same confirmed round to consume a second ingredient set.
	recipe2 := requestKey(h, client, "POST", branch+"/recetas", map[string]any{"variante_id": variant, "componentes": []any{map[string]any{"insumo_id": ingredientID, "cantidad": "5"}}}, "recipe-create-v2")
	status(t, recipe2, 201)
	txRetry, e := appPool.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = txRetry.Exec(ctx, "SELECT set_config('app.comercio_id',$1,true),set_config('app.usuario_id',$2,true)", a.ComercioID, userID); e != nil {
		_ = txRetry.Rollback(ctx)
		t.Fatal(e)
	}
	var retryCount int
	if e = txRetry.QueryRow(ctx, "SELECT consumir_stock_ronda($1::uuid,$2::uuid,$3::uuid)", a.ComercioID, a.SucursalID, roundID).Scan(&retryCount); e != nil {
		_ = txRetry.Rollback(ctx)
		t.Fatal(e)
	}
	if retryCount != 2 {
		_ = txRetry.Rollback(ctx)
		t.Fatalf("recipe-change retry count=%d", retryCount)
	}
	if e = txRetry.Commit(ctx); e != nil {
		t.Fatal(e)
	}
	if balance := scalarText(t, ap, "SELECT sum(cantidad)::text FROM movimiento_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND item_stock_id=(SELECT id FROM item_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND insumo_id=$3::uuid)", a.ComercioID, a.SucursalID, ingredientID); balance != "8.000000" {
		t.Fatalf("recipe ingredient balance after recipe change=%s", balance)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM movimiento_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND tipo='venta' AND item_pedido_id IN (SELECT id FROM item_pedido WHERE ronda_id=$3::uuid)", a.ComercioID, a.SucursalID, roundID); n != 1 {
		t.Fatalf("round sale movements=%d", n)
	}
	// A global recipe resolves to a distinct branch stock item in another
	// branch; the round hook creates absent zero ledgers before validating stock.
	var secondBranch string
	if e = ap.QueryRow(ctx, "INSERT INTO sucursal(id,comercio_id,nombre,zona_horaria) VALUES(gen_random_uuid(),$1::uuid,'Sucursal Dos','America/Argentina/Buenos_Aires') RETURNING id::text", a.ComercioID).Scan(&secondBranch); e != nil {
		t.Fatal(e)
	}
	branch2 := root + "/sucursales/" + secondBranch
	toggle2 := requestKey(h, client, "PUT", branch2+"/catalogo/variantes/"+variant+"/control-stock", map[string]any{"controla_stock": true}, "enable-stock-branch-2")
	status(t, toggle2, 200)
	entry2 := requestKey(h, client, "POST", branch2+"/stock/movimientos", map[string]any{"variante_id": variant, "tipo": "entrada", "cantidad": "3", "motivo": "Recepción sucursal dos"}, "initial-stock-branch-2")
	status(t, entry2, 201)
	ingredientEntry2 := requestKey(h, client, "POST", branch2+"/stock/movimientos", map[string]any{"insumo_id": ingredientID, "tipo": "entrada", "cantidad": "10", "motivo": "Recepción ingrediente sucursal dos"}, "initial-ingredient-stock-branch-2")
	status(t, ingredientEntry2, 201)
	offer2 := requestKey(h, client, "PUT", branch2+"/ofertas/"+variant, map[string]any{"precio": "100.00", "disponible": true}, "stock-offer-branch-2")
	status(t, offer2, 200)
	order2 := requestKey(h, client, "POST", branch2+"/pedidos", map[string]any{"canal": "mostrador"}, "round-stock-order-branch-2")
	status(t, order2, 201)
	order2ID := objectID(t, order2)
	draft2 := requestKey(h, client, "PUT", branch2+"/pedidos/"+order2ID+"/borrador", map[string]any{"version_esperada": 1, "items": []any{map[string]any{"variante_id": variant, "cantidad": "1"}}}, "round-stock-draft-branch-2")
	status(t, draft2, 200)
	current2 := request(h, client, "GET", branch2+"/pedidos/"+order2ID, nil, false)
	status(t, current2, 200)
	if e = json.Unmarshal(current2.body, &orderView); e != nil {
		t.Fatal(e)
	}
	confirmed2 := requestKey(h, client, "POST", branch2+"/pedidos/"+order2ID+"/confirmar", map[string]any{"version_esperada": orderView.Version}, "confirm-stock-round-branch-2")
	status(t, confirmed2, 200)
	var round2 string
	if e = ap.QueryRow(ctx, "SELECT id::text FROM ronda_pedido WHERE comercio_id=$1::uuid AND pedido_id=$2::uuid AND estado='confirmada'", a.ComercioID, order2ID).Scan(&round2); e != nil {
		t.Fatal(e)
	}
	tx2, e := appPool.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = tx2.Exec(ctx, "SELECT set_config('app.comercio_id',$1,true),set_config('app.usuario_id',$2,true)", a.ComercioID, userID); e != nil {
		_ = tx2.Rollback(ctx)
		t.Fatal(e)
	}
	var consumed2 int
	if e = tx2.QueryRow(ctx, "SELECT consumir_stock_ronda($1::uuid,$2::uuid,$3::uuid)", a.ComercioID, secondBranch, round2).Scan(&consumed2); e != nil {
		_ = tx2.Rollback(ctx)
		t.Fatal(e)
	}
	if consumed2 != 2 {
		_ = tx2.Rollback(ctx)
		t.Fatalf("second branch consumption count=%d", consumed2)
	}
	if e = tx2.Commit(ctx); e != nil {
		t.Fatal(e)
	}
	if balance := scalarText(t, ap, "SELECT sum(cantidad)::text FROM movimiento_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND item_stock_id=(SELECT id FROM item_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND insumo_id=$3::uuid)", a.ComercioID, secondBranch, ingredientID); balance != "5.000000" {
		t.Fatalf("second branch recipe ingredient balance=%s", balance)
	}
	merma := requestKey(h, client, "POST", branch+"/stock/movimientos", map[string]any{"variante_id": variant, "tipo": "merma", "cantidad": "1", "motivo": "Envase roto"}, "waste-stock")
	status(t, merma, 201)
	reversal := requestKey(h, client, "POST", branch+"/stock/reversiones", map[string]any{"movimiento_id": objectID(t, merma), "cantidad": "1", "motivo": "Producto recuperado"}, "reverse-waste")
	status(t, reversal, 201)
	if n := scalar(t, ap, "SELECT count(*) FROM movimiento_stock WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND tipo='reversion'", a.ComercioID, a.SucursalID); n != 1 {
		t.Fatalf("reversal movements=%d", n)
	}
	order := requestKey(h, client, "POST", branch+"/pedidos", map[string]any{"canal": "mostrador"}, "stock-order")
	status(t, order, 201)
	orderID := objectID(t, order)
	linked := requestKey(h, client, "POST", branch+"/pedidos/"+orderID+"/cliente", map[string]any{"cliente_id": customerID}, "link-customer")
	status(t, linked, 200)
	var snapshot string
	if e = ap.QueryRow(ctx, "SELECT cliente_nombre_snapshot FROM pedido WHERE comercio_id=$1::uuid AND id=$2::uuid", a.ComercioID, orderID).Scan(&snapshot); e != nil {
		t.Fatal(e)
	}
	if snapshot != "Ana Cliente" {
		t.Fatalf("customer snapshot=%q", snapshot)
	}
	unlinked := requestKey(h, client, "POST", branch+"/pedidos/"+orderID+"/cliente", map[string]any{"cliente_id": nil}, "unlink-customer")
	status(t, unlinked, 200)
	if n := scalar(t, ap, "SELECT count(*) FROM pedido WHERE comercio_id=$1::uuid AND id=$2::uuid AND cliente_id IS NULL AND cliente_nombre_snapshot='Ana Cliente'", a.ComercioID, orderID); n != 1 {
		t.Fatal("nullable client link did not clear while keeping its snapshot")
	}
	listed := request(h, client, "GET", branch+"/proveedores/"+supplierID+"/compras?desde=2000-01-01", nil, false)
	status(t, listed, 200)
	var page struct {
		Items []map[string]any `json:"items"`
	}
	if e = json.Unmarshal(listed.body, &page); e != nil {
		t.Fatal(e)
	}
	if len(page.Items) != 1 || page.Items[0]["id"] != purchaseID {
		t.Fatalf("supplier purchases=%s", listed.body)
	}
}
