package httpapi_test

import (
	"app-resto/backend/internal/money"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// testRefundFlow covers total and partial refunds: the refund shows in the
// payment, the sales history, the open session's expected cash and the audit,
// and refunding more than remains is a conflict.
func testRefundFlow(t *testing.T, h http.Handler, ap *pgxpool.Pool, c client, branch, variant string) {
	t.Helper()
	ctx := context.Background()
	root := strings.Split(branch, "/sucursales/")[0]
	commerceID := strings.Split(branch, "/")[4]
	status(t, requestKey(h, c, "PUT", branch+"/ofertas/"+variant, map[string]any{"precio": "10.0000", "disponible": true}, "refund-price"), 200)
	tableResult := requestKey(h, c, "POST", branch+"/mesas", map[string]any{"numero": 97, "capacidad": 2, "x": 30, "y": 7}, "refund-table")
	status(t, tableResult, 201)
	opened := requestKey(h, c, "POST", branch+"/pedidos", map[string]any{"canal": "salon", "mesa_id": objectID(t, tableResult)}, "refund-open")
	status(t, opened, 201)
	order := objectID(t, opened)
	path := branch + "/pedidos/" + order
	status(t, requestKey(h, c, "PUT", path+"/borrador", map[string]any{"version_esperada": 1, "items": []map[string]any{{"variante_id": variant, "cantidad": "1"}}}, "refund-draft"), 200)
	status(t, requestKey(h, c, "POST", path+"/confirmar", map[string]any{"version_esperada": 2}, "refund-confirm"), 200)
	confirmed := requestKey(h, c, "POST", path+"/cuenta/confirmar", map[string]any{"version_esperada": 3}, "refund-account")
	status(t, confirmed, 200)
	var account struct {
		Pedido struct {
			Version int64 `json:"version"`
		} `json:"pedido"`
	}
	if err := json.Unmarshal(confirmed.body, &account); err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(string(request(h, c, "GET", branch+"/caja/actual", nil, false).body)) == "null" {
		status(t, requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "50.00"}, "refund-open-cash"), 201)
	}
	expectedCash := func() money.Money {
		t.Helper()
		res := request(h, c, "GET", branch+"/caja/actual", nil, false)
		status(t, res, 200)
		var cash struct {
			Expected string `json:"efectivo_esperado"`
		}
		if err := json.Unmarshal(res.body, &cash); err != nil {
			t.Fatal(err)
		}
		m, err := money.Parse(cash.Expected)
		if err != nil {
			t.Fatalf("expected cash %q: %v", cash.Expected, err)
		}
		return m
	}
	cashBefore := expectedCash()
	paid := requestKey(h, c, "POST", path+"/pagos", map[string]any{"version_esperada": account.Pedido.Version, "pagos": []map[string]any{{"medio": "efectivo", "importe": "6.00", "efectivo_recibido": "6.00"}, {"medio": "debito", "importe": "4.00"}}, "cerrar": true}, "refund-pay")
	status(t, paid, 200)
	var payments struct {
		Payments []struct {
			ID     string `json:"id"`
			Medium string `json:"medio"`
		} `json:"pagos"`
	}
	if err := json.Unmarshal(paid.body, &payments); err != nil || len(payments.Payments) != 2 {
		t.Fatalf("payment response: %s err=%v", paid.body, err)
	}
	var cashPayment, cardPayment string
	for _, p := range payments.Payments {
		if p.Medium == "efectivo" {
			cashPayment = p.ID
		} else {
			cardPayment = p.ID
		}
	}
	if cashPayment == "" || cardPayment == "" {
		t.Fatalf("payments not identified: %s", paid.body)
	}
	refundPath := func(payment string) string { return branch + "/pagos/" + payment + "/reembolsos" }

	// Only the roles that cancel orders refund; reason and key are mandatory.
	status(t, requestKey(h, c, "POST", root+"/miembros", map[string]any{"email": "refund-cashier@example.test", "nombre": "Refund Cashier", "password": password, "rol": "cajero"}, "refund-member"), 201)
	cashier := login(t, h, "refund-cashier@example.test")
	status(t, requestKey(h, cashier, "POST", refundPath(cashPayment), map[string]any{"importe": "1.00", "motivo": "Plato frío"}, "refund-cashier-denied"), 403)
	status(t, requestKey(h, c, "POST", refundPath(cashPayment), map[string]any{"importe": "1.00"}, "refund-no-reason"), 400)
	status(t, requestKey(h, c, "POST", refundPath(cashPayment), map[string]any{"importe": "0", "motivo": "Plato frío"}, "refund-zero"), 400)
	status(t, request(h, c, "POST", refundPath(cashPayment), map[string]any{"importe": "1.00", "motivo": "Plato frío"}, true), 400)
	status(t, requestKey(h, c, "POST", refundPath("00000000-0000-4000-8000-000000000099"), map[string]any{"importe": "1.00", "motivo": "Plato frío"}, "refund-missing-payment"), 404)

	// Partial cash refund with the original medium by default; replay returns the same refund.
	partialBody := map[string]any{"importe": "2.50", "motivo": "Plato frío"}
	partial := requestKey(h, c, "POST", refundPath(cashPayment), partialBody, "refund-partial")
	status(t, partial, 201)
	replay := requestKey(h, c, "POST", refundPath(cashPayment), partialBody, "refund-partial")
	status(t, replay, 201)
	if string(partial.body) != string(replay.body) {
		t.Fatal("refund idempotency replay changed its response")
	}
	var refunded struct {
		Refund struct {
			ID          string `json:"id"`
			Type        string `json:"tipo"`
			State       string `json:"estado"`
			Original    string `json:"pago_original_id"`
			Reason      string `json:"motivo"`
			Amount      string `json:"importe"`
			MediumClass string `json:"medio_clase_snapshot"`
		} `json:"reembolso"`
		Payment struct {
			ID         string `json:"id"`
			Refunded   string `json:"reembolsado"`
			Refundable string `json:"reembolsable"`
			Refunds    []struct {
				ID     string `json:"id"`
				Amount string `json:"importe"`
				Reason string `json:"motivo"`
			} `json:"reembolsos"`
		} `json:"pago"`
	}
	if err := json.Unmarshal(partial.body, &refunded); err != nil || refunded.Refund.Type != "reembolso" || refunded.Refund.State != "reembolso" || refunded.Refund.Original != cashPayment || refunded.Refund.Reason != "Plato frío" || refunded.Refund.Amount != "2.50" || refunded.Refund.MediumClass != "efectivo" || refunded.Payment.ID != cashPayment || refunded.Payment.Refunded != "2.50" || refunded.Payment.Refundable != "3.50" || len(refunded.Payment.Refunds) != 1 || refunded.Payment.Refunds[0].ID != refunded.Refund.ID {
		t.Fatalf("partial refund response: %s err=%v", partial.body, err)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM pago WHERE pago_original_id=$1::uuid", cashPayment); n != 1 {
		t.Fatalf("refund replay duplicated the refund: %d", n)
	}
	if got, want := expectedCash().Format(2), cashBefore.Add(mustMoney(t, "3.50")).Format(2); got != want {
		t.Fatalf("expected cash after partial refund %s, want %s", got, want)
	}

	// More than what remains is a conflict and stores nothing.
	status(t, requestKey(h, c, "POST", refundPath(cashPayment), map[string]any{"importe": "3.51", "motivo": "Excede"}, "refund-over"), 409)
	// A refund is not refundable.
	status(t, requestKey(h, c, "POST", refundPath(refunded.Refund.ID), map[string]any{"importe": "1.00", "motivo": "Doble"}, "refund-of-refund"), 400)

	// The rest of the cash payment: a total refund leaves nothing to refund.
	total := requestKey(h, c, "POST", refundPath(cashPayment), map[string]any{"importe": "3.50", "motivo": "Cliente se retira"}, "refund-total")
	status(t, total, 201)
	if err := json.Unmarshal(total.body, &refunded); err != nil || refunded.Payment.Refunded != "6.00" || refunded.Payment.Refundable != "0.00" || len(refunded.Payment.Refunds) != 2 {
		t.Fatalf("total refund response: %s err=%v", total.body, err)
	}
	status(t, requestKey(h, c, "POST", refundPath(cashPayment), map[string]any{"importe": "0.01", "motivo": "Excede"}, "refund-after-total"), 409)
	if got := expectedCash().Format(2); got != cashBefore.Format(2) {
		t.Fatalf("expected cash after total refund %s, want %s", got, cashBefore.Format(2))
	}

	// A card payment refunded through another medium of medio_pago.
	var transferID string
	if err := ap.QueryRow(ctx, "SELECT id::text FROM medio_pago WHERE comercio_id=$1::uuid AND codigo='transferencia'", commerceID).Scan(&transferID); err != nil {
		t.Fatal(err)
	}
	card := requestKey(h, c, "POST", refundPath(cardPayment), map[string]any{"importe": "1.00", "motivo": "Cargo duplicado", "medio_id": transferID}, "refund-card")
	status(t, card, 201)
	var cardRefund struct {
		Refund struct {
			ID       string `json:"id"`
			MediumID string `json:"medio_id"`
		} `json:"reembolso"`
		Payment struct {
			Refundable string `json:"reembolsable"`
		} `json:"pago"`
	}
	if err := json.Unmarshal(card.body, &cardRefund); err != nil || cardRefund.Refund.MediumID != transferID || cardRefund.Payment.Refundable != "3.00" {
		t.Fatalf("card refund response: %s err=%v", card.body, err)
	}
	if got := expectedCash().Format(2); got != cashBefore.Format(2) {
		t.Fatalf("a non-cash refund changed expected cash: %s, want %s", got, cashBefore.Format(2))
	}

	// Concurrent refunds that together exceed the rest: the original payment's
	// lock lets exactly one through.
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i := range codes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i] = requestKey(h, c, "POST", refundPath(cardPayment), map[string]any{"importe": "2.00", "motivo": "Concurrente"}, fmt.Sprintf("refund-race-%d", i)).code
		}(i)
	}
	wg.Wait()
	if codes[0]+codes[1] != 201+409 {
		t.Fatalf("concurrent refunds returned %v, want one 201 and one 409", codes)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM pago WHERE pago_original_id=$1::uuid AND motivo='Concurrente'", cardPayment); n != 1 {
		t.Fatalf("concurrent refunds stored %d rows, want 1", n)
	}

	// The payment detail lists its refunds and what remains.
	detail := request(h, c, "GET", branch+"/pagos/"+cardPayment, nil, false)
	status(t, detail, 200)
	if !strings.Contains(string(detail.body), `"reembolsado":"3.00"`) || !strings.Contains(string(detail.body), `"reembolsable":"1.00"`) || !strings.Contains(string(detail.body), "Cargo duplicado") {
		t.Fatalf("payment detail without its refunds: %s", detail.body)
	}
	// Sales history: collected = 10.00 - 6.00 - 3.00 refunded.
	sales := request(h, c, "GET", branch+"/ventas?q="+order+"&page=1&page_size=5", nil, false)
	status(t, sales, 200)
	var salesPage struct {
		Items []struct {
			ID      string `json:"id"`
			Paid    string `json:"cobrado"`
			Balance string `json:"saldo"`
		} `json:"items"`
	}
	if err := json.Unmarshal(sales.body, &salesPage); err != nil || len(salesPage.Items) != 1 || salesPage.Items[0].ID != order || salesPage.Items[0].Paid != "1.00" || salesPage.Items[0].Balance != "9.00" {
		t.Fatalf("sales history ignores refunds: %s err=%v", sales.body, err)
	}
	saleDetail := request(h, c, "GET", branch+"/ventas/"+order, nil, false)
	status(t, saleDetail, 200)
	var saleParts struct {
		Payments []struct {
			Type string `json:"tipo"`
		} `json:"pagos"`
		Audit []struct {
			Action string `json:"accion"`
			Reason string `json:"motivo"`
		} `json:"auditoria"`
	}
	if err := json.Unmarshal(saleDetail.body, &saleParts); err != nil {
		t.Fatal(err)
	}
	saleRefunds, refundAudits := 0, 0
	for _, p := range saleParts.Payments {
		if p.Type == "reembolso" {
			saleRefunds++
		}
	}
	for _, a := range saleParts.Audit {
		if a.Action == "pago.reembolsar" && a.Reason != "" {
			refundAudits++
		}
	}
	if len(saleParts.Payments) != 6 || saleRefunds != 4 || refundAudits != 4 {
		t.Fatalf("sale detail without refunds or their audit: %s", saleDetail.body)
	}
	refundHistory := request(h, c, "GET", branch+"/pagos?estado=reembolso&page=1&page_size=50", nil, false)
	status(t, refundHistory, 200)
	if !strings.Contains(string(refundHistory.body), cardRefund.Refund.ID) || !strings.Contains(string(refundHistory.body), refunded.Refund.ID) {
		t.Fatalf("payment history omits refunds: %s", refundHistory.body)
	}
	// Audit with reason, outbox event and one negative movement per refund.
	if n := scalar(t, ap, "SELECT count(*) FROM auditoria a JOIN pago p ON p.id=a.entidad_id WHERE a.accion='pago.reembolsar' AND a.entidad='pago' AND a.motivo=p.motivo AND p.pago_original_id IN ($1::uuid,$2::uuid)", cashPayment, cardPayment); n != 4 {
		t.Fatalf("refund audit rows: %d, want 4", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM evento_salida e JOIN pago p ON p.id=e.entidad_id WHERE e.tipo='pago.reembolsar' AND p.pago_original_id IN ($1::uuid,$2::uuid)", cashPayment, cardPayment); n != 4 {
		t.Fatalf("refund outbox events: %d, want 4", n)
	}
	if n := scalar(t, ap, "SELECT count(*) FROM movimiento_dinero m JOIN pago p ON p.id=m.pago_id WHERE p.tipo='reembolso' AND m.importe_firmado=-p.importe AND p.pago_original_id IN ($1::uuid,$2::uuid)", cashPayment, cardPayment); n != 4 {
		t.Fatalf("refund cash movements: %d, want 4", n)
	}
	var sessionID string
	if err := ap.QueryRow(ctx, "SELECT sesion_caja_id::text FROM pago WHERE id=$1::uuid", refunded.Refund.ID).Scan(&sessionID); err != nil {
		t.Fatal(err)
	}
	session := request(h, c, "GET", branch+"/caja/sesiones/"+sessionID+"?page=1&page_size=100", nil, false)
	status(t, session, 200)
	if !strings.Contains(string(session.body), `"importe":"-3.50"`) || !strings.Contains(string(session.body), `"tipo":"reembolso"`) {
		t.Fatalf("cash session detail without refund movements: %s", session.body)
	}

	// Without an open cash session a refund cannot be recorded.
	active := request(h, c, "GET", branch+"/caja/actual", nil, false)
	var cash struct {
		Version   int64  `json:"version"`
		Expected  string `json:"efectivo_esperado"`
		SessionID string `json:"sesion_id"`
	}
	if err := json.Unmarshal(active.body, &cash); err != nil {
		t.Fatal(err)
	}
	status(t, requestKey(h, c, "POST", branch+"/caja/cerrar", map[string]any{"efectivo_declarado": cash.Expected, "version_esperada": cash.Version, "sesion_id": cash.SessionID}, "refund-close-cash"), 200)
	status(t, requestKey(h, c, "POST", refundPath(cardPayment), map[string]any{"importe": "1.00", "motivo": "Sin caja"}, "refund-no-cash"), 409)
	if n := scalar(t, ap, "SELECT count(*) FROM pago WHERE motivo='Sin caja'"); n != 0 {
		t.Fatalf("refund stored without an open cash session: %d", n)
	}
}

func mustMoney(t *testing.T, s string) money.Money {
	t.Helper()
	m, err := money.Parse(s)
	if err != nil {
		t.Fatal(err)
	}
	return m
}
