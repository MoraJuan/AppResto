package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"app-resto/backend/internal/admin"
	"app-resto/backend/internal/bootstrap"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/httpapi"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/outbox"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

const origin = "http://localhost:8080"
const password = "test-password-12345"

type client struct {
	cookie *http.Cookie
	csrf   string
}

type observedReader struct {
	reader io.Reader
	reads  int
}

func (r *observedReader) Read(p []byte) (int, error) { r.reads++; return r.reader.Read(p) }

type result struct {
	code    int
	path    string
	body    []byte
	cookies []*http.Cookie
}

func request(h http.Handler, c client, method, path string, body any, csrf bool) result {
	var payload []byte
	if body != nil {
		payload, _ = json.Marshal(body)
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(payload))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	if csrf {
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return result{w.Code, path, w.Body.Bytes(), w.Result().Cookies()}
}
func status(t *testing.T, r result, want int) {
	t.Helper()
	if r.code != want {
		t.Fatalf("path=%s status=%d want=%d response=%s", r.path, r.code, want, r.body)
	}
}
func login(t *testing.T, h http.Handler, email string) client {
	t.Helper()
	r := request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": email, "password": password}, false)
	status(t, r, 200)
	var body struct {
		CSRF string `json:"csrf_token"`
	}
	if err := json.Unmarshal(r.body, &body); err != nil {
		t.Fatal(err)
	}
	if len(r.cookies) != 1 || body.CSRF == "" {
		t.Fatal("missing cookie/CSRF")
	}
	return client{r.cookies[0], body.CSRF}
}
func objectID(t *testing.T, r result) string {
	t.Helper()
	var obj struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(r.body, &obj); err != nil {
		t.Fatal(err)
	}
	if obj.ID == "" {
		t.Fatal("missing id")
	}
	return obj.ID
}
func migrate(t *testing.T, dsn, command string) {
	t.Helper()
	dir, err := filepath.Abs("../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("goose", "-dir", dir, command)
	for _, e := range os.Environ() {
		if !strings.HasPrefix(e, "GOOSE_DBSTRING=") && !strings.HasPrefix(e, "GOOSE_DRIVER=") {
			cmd.Env = append(cmd.Env, e)
		}
	}
	cmd.Env = append(cmd.Env, "GOOSE_DBSTRING="+dsn, "GOOSE_DRIVER=postgres")
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("migration %s failed: %s", command, output)
	}
}
func scalar(t *testing.T, p *pgxpool.Pool, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := p.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestIntegration(t *testing.T) {
	if os.Getenv("RUN_INTEGRATION") != "1" {
		t.Skip("start postgres-test and set RUN_INTEGRATION=1")
	}
	ctx := context.Background()
	adminDSN := os.Getenv("TEST_ADMIN_DATABASE_URL")
	appDSN := os.Getenv("TEST_DATABASE_URL")
	ap, err := database.Open(ctx, adminDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer ap.Close()
	var dbname, host string
	if err := ap.QueryRow(ctx, "SELECT current_database(),inet_server_addr()::text").Scan(&dbname, &host); err != nil {
		t.Fatal(err)
	}
	parsed, err := pgxpool.ParseConfig(adminDSN)
	if err != nil || parsed.ConnConfig.Host != "postgres-test" || dbname != "app_resto_test" {
		t.Fatal("refusing to reset a non-test database")
	}
	clearTestFixtures(t, ap)
	if err := admin.Provision(ctx, ap, "integration_app_password"); err != nil {
		t.Fatal(err)
	}
	// goose reset requires its version table; a fresh tmpfs database has none.
	if scalar(t, ap, "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='goose_db_version'") > 0 {
		migrate(t, adminDSN, "reset")
	}
	migrate(t, adminDSN, "up")
	// Verify down/up on the dedicated DB before introducing fixtures.
	migrate(t, adminDSN, "down")
	migrate(t, adminDSN, "up")
	poolConfig, err := pgxpool.ParseConfig(appDSN)
	if err != nil {
		t.Fatal(err)
	}
	poolConfig.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if err := database.CheckApplicationRole(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if err := database.CheckApplicationRole(ctx, ap); err == nil {
		t.Fatal("administrator accepted as application role")
	}
	cfg := config.Config{Port: "8080", AllowedOrigins: []string{origin}, SessionTTL: 24 * time.Hour}
	var logs bytes.Buffer
	t.Cleanup(func() {
		if t.Failed() {
			t.Logf("business logs:\n%s", logs.String())
		}
	})
	handler, err := bootstrap.Business(pool, cfg, slog.New(slog.NewTextHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	h := httpapi.Handler(pool, handler)
	seed := func(slug, email string) admin.Result {
		t.Helper()
		out, err := admin.Alta(ctx, ap, admin.Input{Comercio: slug, Slug: slug, Sucursal: "Principal", Nombre: "Owner", Email: email}, func() (string, error) { return password, nil })
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	a := seed("comercio-a", "owner-a@example.com")
	b := seed("comercio-b", "owner-b@example.com")
	pathA := "/api/v1/comercios/" + a.ComercioID
	pathB := "/api/v1/comercios/" + b.ComercioID
	ca := login(t, h, " OWNER-A@EXAMPLE.COM ")
	cb := login(t, h, "owner-b@example.com")

	t.Run("S01 idempotency and events", func(t *testing.T) {
		cp, err := pgxpool.ParseConfig(appDSN)
		if err != nil {
			t.Fatal(err)
		}
		cp.MaxConns = 6
		multi, err := pgxpool.NewWithConfig(ctx, cp)
		if err != nil {
			t.Fatal(err)
		}
		defer multi.Close()
		bh, err := bootstrap.Business(multi, cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
		if err != nil {
			t.Fatal(err)
		}
		handler := httpapi.Handler(multi, bh)
		keyed := func(c client, method, path, key string, body string) result {
			r := httptest.NewRequest(method, path, strings.NewReader(body))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("Origin", origin)
			r.Header.Set("X-CSRF-Token", c.csrf)
			r.Header.Set("Idempotency-Key", key)
			r.AddCookie(c.cookie)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			return result{code: w.Code, body: w.Body.Bytes()}
		}
		base := request(handler, ca, "GET", pathA+"/eventos", nil, false)
		status(t, base, 200)
		var initial struct {
			Cursor   string `json:"cursor"`
			Recargar bool   `json:"recargar"`
		}
		if err := json.Unmarshal(base.body, &initial); err != nil || !initial.Recargar {
			t.Fatalf("bootstrap: %s", base.body)
		}
		p := pathA + "/categorias"
		replies := make(chan result, 2)
		for i := 0; i < 2; i++ {
			go func() { replies <- keyed(ca, "POST", p, "concurrent-key", `{"nombre":"Categoria concurrente"}`) }()
		}
		r1, r2 := <-replies, <-replies
		status(t, r1, 201)
		status(t, r2, 201)
		if !bytes.Equal(r1.body, r2.body) {
			t.Fatal("replay body mismatch")
		}
		if scalar(t, ap, "SELECT count(*) FROM categoria_producto WHERE comercio_id=$1 AND nombre='Categoria concurrente'", a.ComercioID) != 1 {
			t.Fatal("duplicate mutation")
		}
		if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1 AND entidad='categoria_producto'", a.ComercioID) != 1 {
			t.Fatal("duplicate audit")
		}
		upperPath := "/api/v1/comercios/" + strings.ToUpper(a.ComercioID) + "/categorias"
		upper := keyed(ca, "POST", upperPath, "concurrent-key", `{"nombre":"Categoria concurrente"}`)
		status(t, upper, 201)
		if !bytes.Equal(r1.body, upper.body) {
			t.Fatal("UUID path case changed idempotency scope")
		}
		status(t, keyed(ca, "POST", p, "concurrent-key", `{"nombre":"Otro"}`), 409)
		status(t, keyed(ca, "POST", p, "invalid key", `{"nombre":"Otro"}`), 400)
		if _, err = ap.Exec(ctx, `CREATE FUNCTION test_s01_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'failure'; END $$; CREATE TRIGGER test_s01_fail BEFORE INSERT ON evento_salida FOR EACH ROW EXECUTE FUNCTION test_s01_fail()`); err != nil {
			t.Fatal(err)
		}
		failed := keyed(ca, "POST", p, "rollback-key", `{"nombre":"Rollback"}`)
		status(t, failed, 500)
		if _, err = ap.Exec(ctx, `DROP TRIGGER test_s01_fail ON evento_salida; DROP FUNCTION test_s01_fail()`); err != nil {
			t.Fatal(err)
		}
		if scalar(t, ap, "SELECT count(*) FROM clave_idempotencia WHERE clave='rollback-key'") != 0 || scalar(t, ap, "SELECT count(*) FROM categoria_producto WHERE nombre='Rollback'") != 0 {
			t.Fatal("failed event did not roll back")
		}
		status(t, keyed(ca, "POST", p, "rollback-key", `{"nombre":"Rollback"}`), 201)

		if _, err = ap.Exec(ctx, `CREATE FUNCTION test_s01_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'failure'; END $$; CREATE TRIGGER test_s01_audit_fail BEFORE INSERT ON auditoria FOR EACH ROW EXECUTE FUNCTION test_s01_audit_fail()`); err != nil {
			t.Fatal(err)
		}
		status(t, keyed(ca, "POST", p, "audit-rollback", `{"nombre":"Audit rollback"}`), 500)
		if _, err = ap.Exec(ctx, `DROP TRIGGER test_s01_audit_fail ON auditoria; DROP FUNCTION test_s01_audit_fail()`); err != nil {
			t.Fatal(err)
		}
		if scalar(t, ap, "SELECT count(*) FROM clave_idempotencia WHERE clave='audit-rollback'") != 0 || scalar(t, ap, "SELECT count(*) FROM categoria_producto WHERE nombre='Audit rollback'") != 0 {
			t.Fatal("failed audit did not roll back")
		}

		runWorker := func() {
			workerCtx, cancel := context.WithCancel(ctx)
			done := make(chan struct{})
			go func() {
				defer close(done)
				outbox.Run(workerCtx, multi, slog.New(slog.NewTextHandler(io.Discard, nil)))
			}()
			deadline := time.Now().Add(5 * time.Second)
			for scalar(t, ap, "SELECT count(*) FROM evento_salida WHERE comercio_id=$1 AND cursor IS NULL", a.ComercioID) > 0 {
				if time.Now().After(deadline) {
					cancel()
					<-done
					t.Fatal("worker did not publish")
				}
				time.Sleep(50 * time.Millisecond)
			}
			cancel()
			select {
			case <-done:
			case <-time.After(time.Second):
				t.Fatal("worker did not stop")
			}
		}
		runWorker()

		resultEvents := request(handler, ca, "GET", pathA+"/eventos?cursor="+initial.Cursor, nil, false)
		status(t, resultEvents, 200)
		var page struct {
			Eventos []struct {
				Entidad string `json:"entidad"`
			} `json:"eventos"`
			Recargar bool `json:"recargar"`
		}
		if err = json.Unmarshal(resultEvents.body, &page); err != nil || page.Recargar || len(page.Eventos) < 2 {
			t.Fatalf("events: %s", resultEvents.body)
		}
		status(t, request(handler, ca, "GET", pathA+"/sucursales/"+b.SucursalID+"/eventos", nil, false), 404)
		status(t, request(handler, cb, "GET", pathA+"/eventos", nil, false), 403)

		branchCreated := request(handler, ca, "POST", pathA+"/sucursales", map[string]any{"nombre": "Temporal", "zona_horaria": "UTC", "corte_dia_operativo": "00:00"}, true)
		status(t, branchCreated, 201)
		branchPath := pathA + "/sucursales/" + objectID(t, branchCreated)
		status(t, request(handler, ca, "PATCH", branchPath, map[string]any{"activo": false}, true), 200)
		status(t, request(handler, ca, "GET", branchPath+"/eventos", nil, false), 404)

		org1 := keyed(ca, "PATCH", pathA, "organization-key", `{"nombre":"Nuevo nombre"}`)
		status(t, org1, 200)
		runWorker()
		org2 := keyed(ca, "PATCH", pathA, "organization-key", `{"nombre":"Nuevo nombre"}`)
		status(t, org2, 200)
		if !bytes.Equal(org1.body, org2.body) {
			t.Fatal("organization replay mismatch")
		}
		member := request(handler, ca, "POST", pathA+"/miembros", map[string]any{"email": "s01-member@example.com", "nombre": "S01", "password": password, "rol": "encargado"}, true)
		status(t, member, 201)
		employeeClient := login(t, handler, "s01-member@example.com")
		status(t, keyed(employeeClient, "POST", p, "permission-key", `{"nombre":"Permisos"}`), 201)
		if _, err = ap.Exec(ctx, `UPDATE miembro_comercio SET rol='mozo' WHERE comercio_id=$1 AND usuario_id=(SELECT id FROM usuario WHERE email='s01-member@example.com')`, a.ComercioID); err != nil {
			t.Fatal(err)
		}
		status(t, keyed(employeeClient, "POST", p, "permission-key", `{"nombre":"Permisos"}`), 403)
	})

	t.Run("atomic alta and existing identity", func(t *testing.T) {
		var beforeHash string
		if err := ap.QueryRow(ctx, "SELECT password_hash FROM usuario WHERE email='owner-a@example.com'").Scan(&beforeHash); err != nil {
			t.Fatal(err)
		}
		c, err := admin.Alta(ctx, ap, admin.Input{Comercio: "Extra", Slug: "comercio-extra", Sucursal: "Principal", Nombre: "Ignored", Email: "owner-a@example.com"}, func() (string, error) { return "", errors.New("must not read password") })
		if err != nil || c.UsuarioID != a.UsuarioID {
			t.Fatal("existing identity not reused")
		}
		var afterHash, name string
		if err := ap.QueryRow(ctx, "SELECT password_hash,nombre FROM usuario WHERE email='owner-a@example.com'").Scan(&afterHash, &name); err != nil {
			t.Fatal(err)
		}
		if beforeHash != afterHash || name != "Owner" {
			t.Fatal("credentials changed")
		}
		_, err = admin.Alta(ctx, ap, admin.Input{Comercio: "Duplicate", Slug: "comercio-a", Sucursal: "Principal", Nombre: "New", Email: "rollback@example.com"}, func() (string, error) { return password, nil })
		if err == nil || scalar(t, ap, "SELECT count(*) FROM usuario WHERE email='rollback@example.com'") != 0 {
			t.Fatal("failed alta was not atomic")
		}
	})
	t.Run("session and health", func(t *testing.T) {
		if !ca.cookie.HttpOnly || ca.cookie.Secure || ca.cookie.SameSite != http.SameSiteLaxMode || ca.cookie.MaxAge < 86000 {
			t.Fatal("incorrect development cookie")
		}
		status(t, request(h, ca, "GET", "/api/v1/auth/session", nil, false), 200)
		status(t, request(h, client{}, "GET", pathA, nil, false), 401)
		status(t, request(h, client{}, "GET", "/health/live", nil, false), 200)
		status(t, request(h, client{}, "GET", "/health/ready", nil, false), 200)
		r := request(h, ca, "GET", "/api/v1/auth/session", nil, false)
		if strings.Contains(string(r.body), "password_hash") || strings.Contains(string(r.body), ca.cookie.Value) {
			t.Fatal("secret exposed")
		}
	})
	t.Run("tenant isolation and pool context", func(t *testing.T) {
		for i := 0; i < 3; i++ {
			status(t, request(h, ca, "GET", pathB, nil, false), 403)
			status(t, request(h, cb, "GET", pathB, nil, false), 200)
			status(t, request(h, cb, "GET", pathA, nil, false), 403)
			status(t, request(h, ca, "GET", pathA, nil, false), 200)
		}
		listed := request(h, ca, "GET", "/api/v1/comercios", nil, false)
		status(t, listed, 200)
		var trades []organization.Comercio
		if err := json.Unmarshal(listed.body, &trades); err != nil {
			t.Fatal(err)
		}
		if len(trades) != 2 {
			t.Fatal("incorrect accessible commerce list")
		}
		for _, trade := range trades {
			if trade.ID == b.ComercioID {
				t.Fatal("other owner's commerce leaked in list")
			}
		}
		var count int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM sucursal").Scan(&count); err != nil || count != 0 {
			t.Fatal("transaction context leaked")
		}
		var global string
		if err := pool.QueryRow(ctx, "SELECT password_hash FROM usuario LIMIT 1").Scan(&global); err == nil {
			t.Fatal("direct credential read allowed")
		}
		if _, err := pool.Exec(ctx, "UPDATE auditoria SET accion='tampered'"); err == nil {
			t.Fatal("audit update allowed")
		}
		if _, err := pool.Exec(ctx, "DELETE FROM auditoria"); err == nil {
			t.Fatal("audit deletion allowed")
		}
		if _, err := pool.Exec(ctx, "SELECT token_hash FROM sesion_usuario"); err == nil {
			t.Fatal("direct session token read allowed")
		}
		uid, _ := security.ID(a.UsuarioID)
		cid, _ := security.ID(a.ComercioID)
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		q := db.New(tx)
		if err := q.SetContext(ctx, db.SetContextParams{UsuarioID: security.String(uid), ComercioID: security.String(cid)}); err != nil {
			t.Fatal(err)
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM sucursal WHERE comercio_id=$1", b.ComercioID).Scan(&count); err != nil || count != 0 {
			t.Fatal("RLS read crossed tenant")
		}
		_, err = tx.Exec(ctx, "INSERT INTO sucursal(id,comercio_id,nombre,zona_horaria) VALUES($1,$2,'Leak','UTC')", mustUUID(t), b.ComercioID)

		if err == nil {
			t.Fatal("RLS write crossed tenant")
		}
	})
	t.Run("global commerce roles expose only the current user's memberships", func(t *testing.T) {
		listed := request(h, ca, "GET", "/api/v1/comercios", nil, false)
		status(t, listed, 200)
		var trades []struct {
			ID   string `json:"id"`
			Role string `json:"rol"`
		}
		if err := json.Unmarshal(listed.body, &trades); err != nil {
			t.Fatal(err)
		}
		if len(trades) != 2 {
			t.Fatal("missing own commerce roles")
		}
		for _, trade := range trades {
			if trade.Role != "propietario" {
				t.Fatal("incorrect owner role")
			}
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if err := db.New(tx).SetContext(ctx, db.SetContextParams{UsuarioID: a.UsuarioID, ComercioID: ""}); err != nil {
			t.Fatal(err)
		}
		var own, others int
		if err := tx.QueryRow(ctx, "SELECT count(*) FILTER (WHERE usuario_id=$1::uuid),count(*) FILTER (WHERE usuario_id<>$1::uuid) FROM miembro_comercio", a.UsuarioID).Scan(&own, &others); err != nil {
			t.Fatal(err)
		}
		if own != 2 || others != 0 {
			t.Fatal("global membership scope leaks other users")
		}
	})
	t.Run("composite references", func(t *testing.T) {
		_, err := ap.Exec(ctx, "INSERT INTO auditoria(id,comercio_id,sucursal_id,actor_id,accion,entidad,entidad_id) VALUES($1,$2,$3,$4,'test','sucursal',$3)", mustUUID(t), a.ComercioID, b.SucursalID, a.MiembroID)
		if err == nil {
			t.Fatal("cross-tenant branch FK accepted")
		}
		_, err = ap.Exec(ctx, "INSERT INTO auditoria(id,comercio_id,actor_id,accion,entidad,entidad_id) VALUES($1,$2,$3,'test','miembro',$3)", mustUUID(t), a.ComercioID, b.MiembroID)
		if err == nil {
			t.Fatal("cross-tenant actor FK accepted")
		}
	})
	t.Run("organization validation and CSRF", func(t *testing.T) {
		status(t, request(h, ca, "PATCH", pathA, map[string]any{"nombre": "Changed"}, false), 403)
		status(t, request(h, ca, "PATCH", pathA, map[string]any{"nombre": "Changed", "estado": "inactivo"}, true), 400)
		status(t, request(h, ca, "PATCH", pathA, map[string]any{"cuit": "bad"}, true), 400)
		status(t, request(h, ca, "PATCH", pathA, map[string]any{"nombre": "Changed", "cuit": "20304050607"}, true), 200)
		status(t, request(h, ca, "POST", pathA+"/sucursales", map[string]any{"nombre": "Other", "zona_horaria": "bad/zone"}, true), 400)
		status(t, request(h, ca, "POST", pathA+"/sucursales", map[string]any{"nombre": "Other", "corte_dia_operativo": "24:00"}, true), 400)
		created := request(h, ca, "POST", pathA+"/sucursales", map[string]any{"nombre": "Other"}, true)
		status(t, created, 201)
		id := objectID(t, created)
		status(t, request(h, ca, "PATCH", pathA+"/sucursales/"+id, map[string]any{"activo": false, "direccion": nil}, true), 200)
		status(t, request(h, ca, "PATCH", pathA+"/sucursales/"+b.SucursalID, map[string]any{"activo": false}, true), 404)
		status(t, request(h, ca, "GET", "/api/v1/comercios/not-a-uuid", nil, false), 400)
		req := httptest.NewRequest("POST", "/api/v1/auth/login", strings.NewReader(`{"email":"owner-a@example.com","password":"test-password-12345"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://attacker.example")
		recorder := httptest.NewRecorder()
		h.ServeHTTP(recorder, req)
		if recorder.Code != 403 {
			t.Fatal("foreign origin accepted")
		}
		req = httptest.NewRequest("PATCH", pathA, strings.NewReader(`{"nombre":"No origin"}`))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(ca.cookie)
		req.Header.Set("X-CSRF-Token", ca.csrf)
		recorder = httptest.NewRecorder()
		h.ServeHTTP(recorder, req)
		if recorder.Code != 403 {
			t.Fatal("missing origin accepted")
		}
	})
	t.Run("employees and role permissions", func(t *testing.T) {
		for _, role := range []string{"encargado", "cajero", "mozo", "cocina"} {
			email := role + "@example.com"
			created := request(h, ca, "POST", pathA+"/miembros", map[string]any{"email": email, "nombre": role, "password": password, "rol": role}, true)
			status(t, created, 201)
			mid := objectID(t, created)
			emp := login(t, h, email)
			listed := request(h, emp, "GET", "/api/v1/comercios", nil, false)
			status(t, listed, 200)
			var trades []struct {
				ID   string `json:"id"`
				Role string `json:"rol"`
			}
			if err := json.Unmarshal(listed.body, &trades); err != nil {
				t.Fatal(err)
			}
			if len(trades) != 1 || trades[0].ID != a.ComercioID || trades[0].Role != role {
				t.Fatal("incorrect employee commerce role")
			}
			status(t, request(h, emp, "GET", pathA, nil, false), 200)
			status(t, request(h, emp, "GET", pathA+"/sucursales", nil, false), 200)
			status(t, request(h, emp, "GET", pathA+"/miembros", nil, false), 403)
			status(t, request(h, emp, "POST", pathA+"/sucursales", map[string]string{"nombre": "Denied"}, true), 403)
			status(t, request(h, emp, "PATCH", pathA, map[string]string{"nombre": "Denied"}, true), 403)
			body := &observedReader{reader: strings.NewReader(`{"invalid json`)}
			unauthorizedWrite := httptest.NewRequest("POST", pathA+"/sucursales", body)
			unauthorizedWrite.Header.Set("Content-Type", "application/json")
			unauthorizedWrite.Header.Set("Origin", origin)
			unauthorizedWrite.Header.Set("X-CSRF-Token", emp.csrf)
			unauthorizedWrite.AddCookie(emp.cookie)
			recorder := httptest.NewRecorder()
			h.ServeHTTP(recorder, unauthorizedWrite)
			if recorder.Code != 403 || body.reads != 0 {
				t.Fatal("request body read before authorization")
			}
			list := request(h, emp, "GET", pathA+"/sucursales", nil, false)
			var branches []organization.Sucursal
			if err := json.Unmarshal(list.body, &branches); err != nil {
				t.Fatal(err)
			}
			for _, branch := range branches {
				if !branch.Activo {
					t.Fatal("inactive branch visible")
				}
			}
			status(t, request(h, ca, "PATCH", pathA+"/miembros/"+mid, map[string]bool{"activo": false}, true), 200)
			status(t, request(h, emp, "GET", pathA, nil, false), 403)
			status(t, request(h, ca, "POST", pathA+"/miembros", map[string]string{"email": email, "rol": role}, true), 409)
			status(t, request(h, ca, "PATCH", pathA+"/miembros/"+mid, map[string]any{"activo": true, "rol": "mozo"}, true), 200)
			status(t, request(h, emp, "GET", pathA, nil, false), 200)
		}
		status(t, request(h, ca, "PATCH", pathA+"/miembros/"+a.MiembroID, map[string]bool{"activo": false}, true), 403)
		status(t, request(h, ca, "POST", pathA+"/miembros", map[string]string{"email": "owner-b@example.com", "rol": "propietario"}, true), 400)
		status(t, request(h, ca, "POST", pathA+"/miembros", map[string]string{"email": "owner-b@example.com", "nombre": "Intruder", "password": password, "rol": "mozo"}, true), 409)
		status(t, request(h, ca, "POST", pathA+"/miembros", map[string]string{"email": "owner-b@example.com", "rol": "mozo"}, true), 201)
		status(t, request(h, cb, "GET", pathA, nil, false), 200)
		status(t, request(h, cb, "GET", pathA+"/miembros", nil, false), 403)
		status(t, request(h, ca, "GET", pathA+"/miembros", nil, false), 200)
	})
	t.Run("password change and owner reset", func(t *testing.T) { testPasswords(t, h, ap, a, b) })
	t.Run("audit atomicity", func(t *testing.T) {
		initial := scalar(t, ap, "SELECT count(*) FROM sucursal WHERE comercio_id=$1", a.ComercioID)
		_, err := ap.Exec(ctx, "REVOKE INSERT ON auditoria FROM app_resto_app")
		if err != nil {
			t.Fatal(err)
		}
		res := request(h, ca, "POST", pathA+"/sucursales", map[string]string{"nombre": "Must rollback"}, true)
		_, restore := ap.Exec(ctx, "GRANT INSERT ON auditoria TO app_resto_app")
		if restore != nil {
			t.Fatal(restore)
		}
		if res.code == 201 || scalar(t, ap, "SELECT count(*) FROM sucursal WHERE comercio_id=$1", a.ComercioID) != initial {
			t.Fatal("write committed without audit")
		}
		if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1", a.ComercioID) < 10 {
			t.Fatal("missing audit events")
		}
		if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE coalesce(antes::text,'') LIKE '%password%' OR coalesce(despues::text,'') LIKE '%token%'") != 0 {
			t.Fatal("secrets in audit")
		}
	})
	t.Run("revocation expiration and status", func(t *testing.T) {
		status(t, request(h, cb, "POST", "/api/v1/auth/logout", nil, true), 204)
		status(t, request(h, cb, "GET", "/api/v1/auth/session", nil, false), 401)
		exp := login(t, h, "owner-b@example.com")
		hash, _ := security.TokenHash(exp.cookie.Value)
		_, err := ap.Exec(ctx, "UPDATE sesion_usuario SET creado_en=now()-interval '2 hours',vence_en=now()-interval '1 hour' WHERE token_hash=$1", hash)
		if err != nil {
			t.Fatal(err)
		}
		status(t, request(h, exp, "GET", "/api/v1/auth/session", nil, false), 401)
		_, err = ap.Exec(ctx, "UPDATE comercio SET estado='inactivo' WHERE id=$1", a.ComercioID)
		if err != nil {
			t.Fatal(err)
		}
		status(t, request(h, ca, "GET", pathA, nil, false), 403)
		_, err = ap.Exec(ctx, "UPDATE comercio SET estado='activo' WHERE id=$1", a.ComercioID)
		if err != nil {
			t.Fatal(err)
		}
		_, err = ap.Exec(ctx, "UPDATE usuario SET estado='inactivo' WHERE id=$1", a.UsuarioID)
		if err != nil {
			t.Fatal(err)
		}
		status(t, request(h, ca, "GET", "/api/v1/auth/session", nil, false), 401)
		status(t, request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": "owner-a@example.com", "password": password}, false), 401)
		_, err = ap.Exec(ctx, "UPDATE usuario SET estado='activo' WHERE id=$1", a.UsuarioID)
		if err != nil {
			t.Fatal(err)
		}
	})
	t.Run("generic login errors and throttling", func(t *testing.T) {
		bad := request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": "owner-a@example.com", "password": "wrong"}, false)
		status(t, bad, 401)
		for i := 0; i < 5; i++ {
			res := request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": "missing@example.com", "password": password}, false)
			status(t, res, 401)
			if !bytes.Equal(bad.body, res.body) {
				t.Fatal("account enumeration error")
			}
		}
		status(t, request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": "missing@example.com", "password": password}, false), 429)
	})
	t.Run("secure production cookie", func(t *testing.T) {
		production := cfg
		production.SecureCookies = true
		prod, err := bootstrap.Business(pool, production, slog.New(slog.NewTextHandler(io.Discard, nil)))
		if err != nil {
			t.Fatal(err)
		}
		pc := login(t, prod, "owner-a@example.com")
		if !pc.cookie.Secure {
			t.Fatal("production cookie not Secure")
		}
	})
	if strings.Contains(logs.String(), password) || strings.Contains(logs.String(), ca.cookie.Value) {
		t.Fatal("secrets in logs")
	}
	t.Run("platform", func(t *testing.T) { testPlatform(t, h, ap, pool) })
	t.Run("catalog", func(t *testing.T) { testCatalog(t, ap, pool) })
	t.Run("orders", func(t *testing.T) { testOrders(t, h, ap) })
	t.Run("inventory and parties", func(t *testing.T) { testInventoryParties(t, h, ap) })
	t.Run("expenses", func(t *testing.T) { testExpenses(t, h, ap) })
	// This is the explicitly disposable postgres-test database. Empty fixtures
	// before goose reset so history-preserving migration guards can stay strict.
	clearTestFixtures(t, ap)
	migrate(t, adminDSN, "reset")
	migrate(t, adminDSN, "up")
	if scalar(t, ap, "SELECT count(*) FROM comercio") != 0 {
		t.Fatal("test fixtures not cleared")
	}
}

func clearTestFixtures(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	ctx := context.Background()
	var tables string
	if err := pool.QueryRow(ctx, `SELECT coalesce(string_agg(format('%I.%I', schemaname, tablename), ', ' ORDER BY tablename), '')
		FROM pg_tables WHERE schemaname='public' AND tablename<>'goose_db_version'`).Scan(&tables); err != nil {
		t.Fatal(err)
	}
	if tables != "" {
		if _, err := pool.Exec(ctx, "TRUNCATE TABLE "+tables+" CASCADE"); err != nil {
			t.Fatal(err)
		}
	}
}
func mustUUID(t *testing.T) pgtype.UUID {
	t.Helper()
	id, err := security.UUID()
	if err != nil {
		t.Fatal(err)
	}
	return id
}
