package httpapi_test

import (
	"app-resto/backend/internal/admin"
	"bytes"
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func testPlatform(t *testing.T, h http.Handler, ap, pool *pgxpool.Pool) {
	ctx := context.Background()
	_, err := admin.CreatePlatform(ctx, ap, "Platform operator", "platform@example.test", func() (string, error) { return password, nil })
	if err != nil {
		t.Fatal(err)
	}
	const base = "/api/v1/plataforma"
	enter := func() client {
		r := request(h, client{}, "POST", base+"/auth/login", map[string]string{"email": "platform@example.test", "password": password}, false)
		status(t, r, 200)
		var payload struct {
			CSRF string `json:"csrf_token"`
		}
		_ = json.Unmarshal(r.body, &payload)
		return client{r.cookies[0], payload.CSRF}
	}
	c := enter()
	if c.cookie.Name != "resto_platform_session" || c.cookie.Path != base || !c.cookie.HttpOnly {
		t.Fatal("wrong cookie scope")
	}
	status(t, request(h, c, "GET", "/api/v1/auth/session", nil, false), 401)
	status(t, request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": "platform@example.test", "password": password}, false), 401)
	regular := login(t, h, "owner-b@example.com")
	status(t, request(h, regular, "GET", base+"/comercios", nil, false), 401)
	status(t, request(h, client{}, "POST", base+"/auth/login", map[string]string{"email": "owner-b@example.com", "password": password}, false), 401)
	status(t, request(h, c, "GET", base+"/comercios?pagina=0", nil, false), 400)
	input := map[string]string{"comercio": "Platform trade", "slug": "platform-trade", "sucursal": "Main", "email": "platform-owner@example.test", "nombre": "New owner", "password": password, "modo": "nuevo"}
	status(t, request(h, c, "POST", base+"/comercios", input, false), 403)
	for _, patch := range []map[string]any{{"extra": true}, {"comercio": nil}} {
		body := map[string]any{}
		for k, v := range input {
			body[k] = v
		}
		for k, v := range patch {
			body[k] = v
		}
		status(t, request(h, c, "POST", base+"/comercios", body, true), 400)
	}
	oversized := map[string]string{"comercio": strings.Repeat("x", 33000)}
	status(t, request(h, c, "POST", base+"/comercios", oversized, true), 400)
	r := request(h, c, "POST", base+"/comercios", input, true)
	status(t, r, 201)
	var created admin.Result
	if err := json.Unmarshal(r.body, &created); err != nil {
		t.Fatal(err)
	}
	status(t, request(h, c, "POST", base+"/comercios", input, true), 409)
	detail := base + "/comercios/" + created.ComercioID
	status(t, request(h, c, "GET", detail, nil, false), 200)
	detailResponse := request(h, c, "GET", detail, nil, false)
	if strings.Contains(string(detailResponse.body), "password") {
		t.Fatal("secret in detail")
	}
	if strings.Contains(string(detailResponse.body), "ultimo_numero_pedido") {
		t.Fatal("technical branch counter leaked through platform detail")
	}
	owner := login(t, h, input["email"])
	status(t, request(h, owner, "GET", base+"/comercios", nil, false), 401)
	existing := map[string]string{"comercio": "Another trade", "slug": "platform-second", "sucursal": "Main", "email": input["email"], "modo": "existente"}
	var priorHash string
	_ = ap.QueryRow(ctx, "SELECT password_hash FROM usuario WHERE id=$1", created.UsuarioID).Scan(&priorHash)
	second := request(h, c, "POST", base+"/comercios", existing, true)
	status(t, second, 201)
	var other admin.Result
	_ = json.Unmarshal(second.body, &other)
	if other.UsuarioID != created.UsuarioID {
		t.Fatal("identity duplicated")
	}
	existing["slug"] = "platform-missing"
	existing["email"] = "missing-owner@example.test"
	status(t, request(h, c, "POST", base+"/comercios", existing, true), 404)
	_, err = ap.Exec(ctx, "UPDATE usuario SET estado='inactivo' WHERE id=$1", created.UsuarioID)
	if err != nil {
		t.Fatal(err)
	}
	existing["email"] = input["email"]
	status(t, request(h, c, "POST", base+"/comercios", existing, true), 400)
	_, _ = ap.Exec(ctx, "UPDATE usuario SET estado='activo' WHERE id=$1", created.UsuarioID)
	var afterHash string
	_ = ap.QueryRow(ctx, "SELECT password_hash FROM usuario WHERE id=$1", created.UsuarioID).Scan(&afterHash)
	if afterHash != priorHash {
		t.Fatal("existing password changed")
	}
	change := map[string]string{"estado": "inactivo", "estado_esperado": "activo", "motivo": "Manual suspension"}
	status(t, request(h, c, "PATCH", detail+"/estado", change, true), 200)
	status(t, request(h, owner, "GET", "/api/v1/comercios/"+created.ComercioID, nil, false), 403)
	status(t, request(h, owner, "GET", "/api/v1/comercios/"+other.ComercioID, nil, false), 200)
	if scalar(t, ap, "SELECT count(*) FROM auditoria_plataforma WHERE comercio_id=$1", created.ComercioID) != 2 {
		t.Fatal("missing actor audit")
	}
	status(t, request(h, c, "PATCH", detail+"/estado", change, true), 409)
	change["estado"] = "activo"
	change["estado_esperado"] = "inactivo"
	status(t, request(h, c, "PATCH", detail+"/estado", change, true), 200)
	status(t, request(h, owner, "GET", "/api/v1/comercios/"+created.ComercioID, nil, false), 200)
	var deniedCount int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM administrador_plataforma").Scan(&deniedCount); err == nil {
		t.Fatal("direct platform table access allowed")
	}
	_, err = ap.Exec(ctx, `CREATE FUNCTION fail_platform_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit failed'; END; $$; CREATE TRIGGER fail_platform_audit BEFORE INSERT ON auditoria_plataforma FOR EACH ROW EXECUTE FUNCTION fail_platform_audit()`)
	if err != nil {
		t.Fatal(err)
	}
	input["slug"] = "rollback-platform"
	input["email"] = "rollback-platform@example.test"
	status(t, request(h, c, "POST", base+"/comercios", input, true), 500)
	if scalar(t, ap, "SELECT count(*) FROM comercio WHERE slug='rollback-platform'") != 0 || scalar(t, ap, "SELECT count(*) FROM usuario WHERE email='rollback-platform@example.test'") != 0 {
		t.Fatal("partial alta survived")
	}
	change["estado"] = "inactivo"
	change["estado_esperado"] = "activo"
	status(t, request(h, c, "PATCH", detail+"/estado", change, true), 500)
	status(t, request(h, owner, "GET", "/api/v1/comercios/"+created.ComercioID, nil, false), 200)
	_, _ = ap.Exec(ctx, "DROP TRIGGER fail_platform_audit ON auditoria_plataforma; DROP FUNCTION fail_platform_audit()")
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); codes <- request(h, c, "PATCH", detail+"/estado", change, true).code }()
	}
	wg.Wait()
	close(codes)
	seen := map[int]int{}
	for code := range codes {
		seen[code]++
	}
	if seen[200] != 1 || seen[409] != 1 {
		t.Fatalf("concurrent states: %v", seen)
	}
	// Authorization must happen before decoding even a malformed body.
	observed := &observedReader{reader: bytes.NewReader([]byte("malformed"))}
	req := httptest.NewRequest("POST", base+"/comercios", observed)
	req.Header.Set("Origin", origin)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 401 || observed.reads != 0 {
		t.Fatal("unauthorized body decoded")
	}
	req = httptest.NewRequest("POST", base+"/comercios", strings.NewReader(`{}`))
	req.AddCookie(c.cookie)
	req.Header.Set("Origin", "https://evil.example")
	w = httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 403 {
		t.Fatal("bad origin accepted")
	}
	status(t, request(h, c, "POST", base+"/auth/logout", nil, true), 204)
	status(t, request(h, c, "GET", base+"/auth/session", nil, false), 401)
	c = enter()
	_, _ = ap.Exec(ctx, "UPDATE administrador_plataforma SET estado='inactivo' WHERE email='platform@example.test'")
	status(t, request(h, c, "GET", base+"/auth/session", nil, false), 401)
	for i := 0; i < 5; i++ {
		status(t, request(h, client{}, "POST", base+"/auth/login", map[string]string{"email": "absent-platform@example.test", "password": password}, false), 401)
	}
	status(t, request(h, client{}, "POST", base+"/auth/login", map[string]string{"email": "absent-platform@example.test", "password": password}, false), 429)
}
