package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"testing"

	"app-resto/backend/internal/admin"

	"github.com/jackc/pgx/v5/pgxpool"
)

type expenseBody struct {
	ID         string `json:"id"`
	Concept    string `json:"concepto"`
	Category   string `json:"categoria"`
	Amount     string `json:"importe"`
	State      string `json:"estado"`
	MediumID   string `json:"medio_id"`
	MediumKind string `json:"medio_clase_snapshot"`
	SessionID  string `json:"sesion_caja_id"`
	Version    int64  `json:"version_sesion"`
	Reversion  *struct {
		Reason    string `json:"motivo"`
		SessionID string `json:"sesion_caja_id"`
	} `json:"reversion"`
}

type expensePage struct {
	Items  []expenseBody `json:"items"`
	Next   *string       `json:"siguiente_cursor"`
	Totals struct {
		Total      string `json:"total"`
		Count      int    `json:"cantidad"`
		ByCategory []struct {
			Category string `json:"categoria"`
			Total    string `json:"total"`
			Count    int    `json:"cantidad"`
		} `json:"por_categoria"`
	} `json:"totales"`
}

func decodeInto[T any](t *testing.T, r result) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(r.body, &v); err != nil {
		t.Fatalf("path=%s body=%s: %v", r.path, r.body, err)
	}
	return v
}

func testExpenses(t *testing.T, h http.Handler, ap *pgxpool.Pool) {
	ctx := context.Background()
	a, err := admin.Alta(ctx, ap, admin.Input{Comercio: "Gastos", Slug: "gastos-caja", Sucursal: "Principal", Nombre: "Gastos Owner", Email: "expenses-owner@example.test"}, func() (string, error) { return password, nil })
	if err != nil {
		t.Fatal(err)
	}
	owner := login(t, h, "expenses-owner@example.test")
	root := "/api/v1/comercios/" + a.ComercioID
	branch := root + "/sucursales/" + a.SucursalID
	for _, role := range []string{"cajero", "mozo"} {
		status(t, request(h, owner, "POST", root+"/miembros", map[string]any{"email": "expenses-" + role + "@example.test", "nombre": role, "password": password, "rol": role}, true), 201)
	}
	cashier := login(t, h, "expenses-cajero@example.test")
	waiter := login(t, h, "expenses-mozo@example.test")
	cashMedium := scalarText(t, ap, "SELECT id::text FROM medio_pago WHERE comercio_id=$1::uuid AND codigo='efectivo'", a.ComercioID)
	debitMedium := scalarText(t, ap, "SELECT id::text FROM medio_pago WHERE comercio_id=$1::uuid AND codigo='debito'", a.ComercioID)

	categories := request(h, cashier, "GET", branch+"/gastos/categorias", nil, false)
	status(t, categories, 200)
	if cats := decodeInto[struct {
		Items []struct {
			Code string `json:"codigo"`
		} `json:"items"`
	}](t, categories); len(cats.Items) < 4 || cats.Items[0].Code != "insumos" {
		t.Fatalf("expense categories: %s", categories.body)
	}

	// Without an open session there is nowhere to record the expense.
	status(t, requestKey(h, cashier, "POST", branch+"/gastos", map[string]any{"sesion_id": "00000000-0000-4000-8000-000000000099", "version_esperada": 1, "concepto": "Sin caja", "categoria": "otros", "medio_id": cashMedium, "importe": "1.00"}, "expense-no-cash"), 409)

	status(t, requestKey(h, owner, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "1000.00"}, "expense-open-cash"), 201)
	type cashState struct {
		Version   int64  `json:"version"`
		Expected  string `json:"efectivo_esperado"`
		SessionID string `json:"sesion_id"`
	}
	var cash cashState
	current := func() {
		t.Helper()
		r := request(h, cashier, "GET", branch+"/caja/actual", nil, false)
		status(t, r, 200)
		cash = decodeInto[cashState](t, r)
	}
	current()
	if cash.Expected != "1000.00" || cash.SessionID == "" {
		t.Fatalf("unexpected open cash: %+v", cash)
	}
	session := cash.SessionID

	cashBody := map[string]any{"sesion_id": session, "version_esperada": cash.Version, "concepto": " Verdulería ", "categoria": "insumos", "medio_id": cashMedium, "importe": "150.005"}
	status(t, request(h, cashier, "POST", branch+"/gastos", cashBody, true), 400)
	status(t, requestKey(h, waiter, "POST", branch+"/gastos", cashBody, "expense-waiter"), 403)
	status(t, requestKey(h, cashier, "POST", branch+"/gastos", map[string]any{"sesion_id": session, "version_esperada": cash.Version, "concepto": "Viaje", "categoria": "viajes", "medio_id": cashMedium, "importe": "10.00"}, "expense-bad-category"), 400)
	status(t, requestKey(h, cashier, "POST", branch+"/gastos", map[string]any{"sesion_id": session, "version_esperada": cash.Version, "concepto": "Cero", "categoria": "otros", "medio_id": cashMedium, "importe": "0.004"}, "expense-zero"), 400)

	created := requestKey(h, cashier, "POST", branch+"/gastos", cashBody, "expense-cash")
	status(t, created, 201)
	cashExpense := decodeInto[expenseBody](t, created)
	if cashExpense.Amount != "150.01" || cashExpense.Concept != "Verdulería" || cashExpense.State != "vigente" || cashExpense.SessionID != session || cashExpense.MediumKind != "efectivo" || cashExpense.Version != cash.Version+1 || cashExpense.Reversion != nil {
		t.Fatalf("unexpected cash expense: %s", created.body)
	}
	replay := requestKey(h, cashier, "POST", branch+"/gastos", cashBody, "expense-cash")
	status(t, replay, 201)
	if string(replay.body) != string(created.body) {
		t.Fatal("expense idempotency replay changed its response")
	}
	status(t, requestKey(h, cashier, "POST", branch+"/gastos", cashBody, "expense-cash-stale"), 409)
	current()
	if cash.Expected != "849.99" || cash.Version != cashExpense.Version {
		t.Fatalf("cash expense did not lower expected cash: %+v", cash)
	}

	debit := requestKey(h, owner, "POST", branch+"/gastos", map[string]any{"sesion_id": session, "version_esperada": cash.Version, "concepto": "Internet", "categoria": "servicios", "medio_id": debitMedium, "importe": "200"}, "expense-debit")
	status(t, debit, 201)
	debitExpense := decodeInto[expenseBody](t, debit)
	current()
	if debitExpense.Amount != "200.00" || debitExpense.MediumKind != "otro" || cash.Expected != "849.99" {
		t.Fatalf("non-cash expense changed expected cash: %s %+v", debit.body, cash)
	}

	status(t, request(h, waiter, "GET", branch+"/gastos", nil, false), 403)
	status(t, request(h, cashier, "GET", branch+"/gastos?categoria=viajes", nil, false), 400)
	status(t, request(h, cashier, "GET", branch+"/gastos?cursor=nope", nil, false), 400)
	first := request(h, cashier, "GET", branch+"/gastos?sesion_id="+session+"&limite=1", nil, false)
	status(t, first, 200)
	page := decodeInto[expensePage](t, first)
	if len(page.Items) != 1 || page.Items[0].ID != debitExpense.ID || page.Next == nil || page.Totals.Total != "350.01" || page.Totals.Count != 2 || len(page.Totals.ByCategory) != 2 || page.Totals.ByCategory[0].Category != "insumos" || page.Totals.ByCategory[0].Total != "150.01" || page.Totals.ByCategory[1].Total != "200.00" {
		t.Fatalf("unexpected first expense page: %s", first.body)
	}
	second := request(h, cashier, "GET", branch+"/gastos?sesion_id="+session+"&limite=1&cursor="+url.QueryEscape(*page.Next), nil, false)
	status(t, second, 200)
	page = decodeInto[expensePage](t, second)
	if len(page.Items) != 1 || page.Items[0].ID != cashExpense.ID || page.Next != nil {
		t.Fatalf("unexpected second expense page: %s", second.body)
	}

	detail := request(h, cashier, "GET", branch+"/caja/sesiones/"+session+"?page=1&page_size=10", nil, false)
	status(t, detail, 200)
	sessionDetail := decodeInto[struct {
		Expected  string `json:"esperado"`
		Movements []struct {
			Origin string `json:"origen"`
			Reason string `json:"motivo"`
			Amount string `json:"importe"`
		} `json:"movimientos"`
	}](t, detail)
	if sessionDetail.Expected != "849.99" || len(sessionDetail.Movements) != 2 || sessionDetail.Movements[0].Origin != "gasto" || sessionDetail.Movements[0].Reason != "Verdulería" || sessionDetail.Movements[0].Amount != "-150.01" {
		t.Fatalf("expense movement missing from session detail: %s", detail.body)
	}

	revertPath := branch + "/gastos/" + cashExpense.ID + "/revertir"
	status(t, requestKey(h, cashier, "POST", revertPath, map[string]any{"motivo": " "}, "expense-revert-empty"), 400)
	status(t, requestKey(h, waiter, "POST", revertPath, map[string]any{"motivo": "Cargado por error"}, "expense-revert-waiter"), 403)
	status(t, requestKey(h, cashier, "POST", branch+"/gastos/00000000-0000-4000-8000-000000000099/revertir", map[string]any{"motivo": "No existe"}, "expense-revert-missing"), 404)
	reverted := requestKey(h, cashier, "POST", revertPath, map[string]any{"motivo": "Cargado por error"}, "expense-revert")
	status(t, reverted, 200)
	revertedExpense := decodeInto[expenseBody](t, reverted)
	if revertedExpense.State != "revertido" || revertedExpense.Reversion == nil || revertedExpense.Reversion.Reason != "Cargado por error" || revertedExpense.Reversion.SessionID != session || revertedExpense.Amount != "150.01" {
		t.Fatalf("unexpected reverted expense: %s", reverted.body)
	}
	revertReplay := requestKey(h, cashier, "POST", revertPath, map[string]any{"motivo": "Cargado por error"}, "expense-revert")
	status(t, revertReplay, 200)
	if string(revertReplay.body) != string(reverted.body) {
		t.Fatal("revert idempotency replay changed its response")
	}
	status(t, requestKey(h, cashier, "POST", revertPath, map[string]any{"motivo": "Otra vez"}, "expense-revert-twice"), 409)
	current()
	if cash.Expected != "1000.00" {
		t.Fatalf("revert did not restore expected cash: %+v", cash)
	}

	byCategory := request(h, cashier, "GET", branch+"/gastos?categoria=insumos", nil, false)
	status(t, byCategory, 200)
	page = decodeInto[expensePage](t, byCategory)
	if len(page.Items) != 1 || page.Items[0].State != "revertido" || page.Totals.Total != "0.00" || page.Totals.Count != 0 || len(page.Totals.ByCategory) != 0 {
		t.Fatalf("reverted expense counted in totals: %s", byCategory.body)
	}
	day := scalarText(t, ap, "SELECT dia_operativo::text FROM gasto WHERE id=$1::uuid", debitExpense.ID)
	inRange := request(h, cashier, "GET", branch+"/gastos?estado=vigente&desde="+day+"&hasta="+day, nil, false)
	status(t, inRange, 200)
	page = decodeInto[expensePage](t, inRange)
	if len(page.Items) != 1 || page.Items[0].ID != debitExpense.ID || page.Totals.Total != "200.00" {
		t.Fatalf("unexpected expenses in range: %s", inRange.body)
	}
	future := request(h, cashier, "GET", branch+"/gastos?desde=9999-12-30&hasta=9999-12-31", nil, false)
	status(t, future, 200)
	if page = decodeInto[expensePage](t, future); len(page.Items) != 0 || page.Totals.Total != "0.00" {
		t.Fatalf("expenses outside the range: %s", future.body)
	}

	if n := scalar(t, ap, "SELECT count(*) FROM movimiento_dinero WHERE comercio_id=$1::uuid AND origen_tipo='gasto'", a.ComercioID); n != 3 {
		t.Fatalf("expense movements = %d, want two expenses and one compensation", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM movimiento_dinero r JOIN movimiento_dinero o ON o.id=r.reversion_de_id WHERE r.gasto_id=$1::uuid AND o.gasto_id=$1::uuid AND r.importe_firmado=-o.importe_firmado", cashExpense.ID); n != 1 {
		t.Fatal("compensation does not reference and offset the original movement")
	}
	if n := scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1::uuid AND entidad='gasto'", a.ComercioID); n != 3 {
		t.Fatalf("expense audits = %d, want 3", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1::uuid AND entidad='gasto' AND accion='caja.gasto.revertir' AND motivo='Cargado por error'", a.ComercioID); n != 1 {
		t.Fatal("revert reason was not audited")
	}

	// A revert needs an open session to hold the compensation.
	status(t, requestKey(h, owner, "POST", branch+"/caja/cerrar", map[string]any{"efectivo_declarado": "1000.00", "version_esperada": cash.Version, "sesion_id": session}, "expense-close-cash"), 200)
	status(t, requestKey(h, cashier, "POST", branch+"/gastos/"+debitExpense.ID+"/revertir", map[string]any{"motivo": "Caja cerrada"}, "expense-revert-closed"), 409)
	listed := request(h, cashier, "GET", branch+"/gastos?sesion_id="+session, nil, false)
	status(t, listed, 200)
	if page = decodeInto[expensePage](t, listed); len(page.Items) != 2 {
		t.Fatalf("closed session expenses not listed: %s", listed.body)
	}
}
