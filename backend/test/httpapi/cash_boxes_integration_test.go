package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// testCashBoxes covers the branch cash box list and opening a session on a
// chosen box. The branch must have no open cash session yet; outsider is a
// member of another commerce and must not see these boxes.
func testCashBoxes(t *testing.T, h http.Handler, ap *pgxpool.Pool, c, outsider client, branch string) {
	t.Helper()
	ctx := context.Background()
	parts := strings.Split(branch, "/")
	commerceID, branchID := parts[4], parts[6]
	if _, err := ap.Exec(ctx, "INSERT INTO caja(id,comercio_id,sucursal_id,nombre) VALUES(gen_random_uuid(),$1::uuid,$2::uuid,'Barra'),(gen_random_uuid(),$1::uuid,$2::uuid,'Vieja')", commerceID, branchID); err != nil {
		t.Fatal(err)
	}
	if _, err := ap.Exec(ctx, "UPDATE caja SET activo=false WHERE comercio_id=$1::uuid AND sucursal_id=$2::uuid AND nombre='Vieja'", commerceID, branchID); err != nil {
		t.Fatal(err)
	}
	list := request(h, c, "GET", branch+"/caja/cajas", nil, false)
	status(t, list, 200)
	var boxes struct {
		Cajas []struct {
			ID     string `json:"id"`
			Nombre string `json:"nombre"`
			Activo bool   `json:"activo"`
		} `json:"cajas"`
	}
	if err := json.Unmarshal(list.body, &boxes); err != nil {
		t.Fatal(err)
	}
	if len(boxes.Cajas) != 3 || boxes.Cajas[0].Nombre != "Barra" || boxes.Cajas[1].Nombre != "Principal" || boxes.Cajas[2].Nombre != "Vieja" || !boxes.Cajas[0].Activo || !boxes.Cajas[1].Activo || boxes.Cajas[2].Activo {
		t.Fatalf("unexpected cash boxes: %s", list.body)
	}
	status(t, request(h, outsider, "GET", branch+"/caja/cajas", nil, false), 403)
	principal, inactive := boxes.Cajas[1].ID, boxes.Cajas[2].ID
	status(t, requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "10.00", "caja_id": "not-a-uuid"}, "cash-box-invalid"), 400)
	status(t, requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "10.00", "caja_id": inactive}, "cash-box-inactive"), 409)
	status(t, requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "10.00", "caja_id": "00000000-0000-4000-8000-000000000001"}, "cash-box-unknown"), 409)
	// Without caja_id the first box by name would be "Barra"; the chosen one wins.
	opened := requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "10.00", "caja_id": principal}, "cash-box-open")
	status(t, opened, 201)
	var session struct {
		CajaID string `json:"caja_id"`
	}
	if err := json.Unmarshal(opened.body, &session); err != nil || session.CajaID != principal {
		t.Fatalf("cash session opened on the wrong box: %s err=%v", opened.body, err)
	}
	status(t, requestKey(h, c, "POST", branch+"/caja/abrir", map[string]any{"saldo_inicial": "10.00", "caja_id": principal}, "cash-box-open-again"), 409)
}
