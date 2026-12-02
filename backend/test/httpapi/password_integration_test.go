package httpapi_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"app-resto/backend/internal/admin"

	"github.com/jackc/pgx/v5/pgxpool"
)

func loginWith(t *testing.T, h http.Handler, email, secret string) client {
	t.Helper()
	r := request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": email, "password": secret}, false)
	status(t, r, 200)
	var body struct {
		CSRF string `json:"csrf_token"`
	}
	if err := json.Unmarshal(r.body, &body); err != nil || len(r.cookies) != 1 || body.CSRF == "" {
		t.Fatal("missing cookie/CSRF")
	}
	return client{r.cookies[0], body.CSRF}
}

func mustChangePassword(t *testing.T, h http.Handler, c client) bool {
	t.Helper()
	r := request(h, c, "GET", "/api/v1/auth/session", nil, false)
	status(t, r, 200)
	var body struct {
		Usuario struct {
			DebeCambiar *bool `json:"debe_cambiar_password"`
		} `json:"usuario"`
	}
	if err := json.Unmarshal(r.body, &body); err != nil || body.Usuario.DebeCambiar == nil {
		t.Fatalf("session without password flag: %s", r.body)
	}
	return *body.Usuario.DebeCambiar
}

// testPasswords covers issue #19: self-service change with the current
// password, revocation of the other sessions and the owner reset that forces a
// change on next login.
func testPasswords(t *testing.T, h http.Handler, ap *pgxpool.Pool, a, b admin.Result) {
	pathA := "/api/v1/comercios/" + a.ComercioID
	const email = "password-change@example.com"
	const changed = "changed-password-123"
	const temporary = "temporary-password-1"
	const final = "final-password-12345"

	created := request(h, ownerA(t, h), "POST", pathA+"/miembros", map[string]any{"email": email, "nombre": "Clave", "password": password, "rol": "mozo"}, true)
	status(t, created, 201)
	memberID := objectID(t, created)
	first := loginWith(t, h, email, password)
	second := loginWith(t, h, email, password)
	if mustChangePassword(t, h, first) {
		t.Fatal("new member must not be forced to change the password")
	}

	change := func(c client, current, next string, csrf bool) result {
		return request(h, c, "POST", "/api/v1/auth/password", map[string]string{"password_actual": current, "password_nueva": next}, csrf)
	}
	status(t, change(first, password, changed, false), 403)
	status(t, change(first, "not-the-password", changed, true), 400)
	status(t, change(first, password, "short", true), 400)
	status(t, change(first, password, password, true), 400)
	status(t, request(h, first, "POST", "/api/v1/auth/password", map[string]string{"password_nueva": changed, "extra": "x"}, true), 400)
	status(t, change(client{}, password, changed, false), 401)
	status(t, change(first, password, changed, true), 204)

	// The calling session survives with the same CSRF token; the other one closes.
	status(t, request(h, first, "GET", pathA, nil, false), 200)
	status(t, request(h, second, "GET", "/api/v1/auth/session", nil, false), 401)
	status(t, request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": email, "password": password}, false), 401)
	third := loginWith(t, h, email, changed)

	// Owner reset: temporary password, every session closed, change forced.
	status(t, request(h, first, "POST", pathA+"/miembros/"+memberID+"/password", map[string]string{"password": temporary}, true), 403)
	owner := ownerA(t, h)
	status(t, request(h, owner, "POST", pathA+"/miembros/"+memberID+"/password", map[string]string{"password": "short"}, true), 400)
	reset := request(h, owner, "POST", pathA+"/miembros/"+memberID+"/password", map[string]string{"password": temporary}, true)
	status(t, reset, 200)
	if objectID(t, reset) != memberID || strings.Contains(string(reset.body), temporary) || strings.Contains(string(reset.body), "argon2") {
		t.Fatalf("reset response: %s", reset.body)
	}
	if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE comercio_id=$1 AND accion='miembro.restablecer_password' AND entidad_id=$2", a.ComercioID, memberID) != 1 {
		t.Fatal("reset not audited")
	}
	if scalar(t, ap, "SELECT count(*) FROM auditoria WHERE coalesce(despues::text,'') LIKE '%argon2%' OR coalesce(despues::text,'') LIKE '%"+temporary+"%'") != 0 {
		t.Fatal("secret in audit")
	}
	status(t, request(h, first, "GET", "/api/v1/auth/session", nil, false), 401)
	status(t, request(h, third, "GET", "/api/v1/auth/session", nil, false), 401)
	status(t, request(h, client{}, "POST", "/api/v1/auth/login", map[string]string{"email": email, "password": changed}, false), 401)

	forced := loginWith(t, h, email, temporary)
	if !mustChangePassword(t, h, forced) {
		t.Fatal("reset must force a password change")
	}
	status(t, request(h, forced, "GET", pathA, nil, false), 403)
	status(t, request(h, forced, "GET", "/api/v1/comercios", nil, false), 403)
	status(t, request(h, forced, "GET", pathA+"/sucursales/"+a.SucursalID+"/mesas", nil, false), 403)
	status(t, change(forced, temporary, final, true), 204)
	if mustChangePassword(t, h, forced) {
		t.Fatal("password change must clear the forced flag")
	}
	status(t, request(h, forced, "GET", pathA, nil, false), 200)
	status(t, request(h, forced, "POST", "/api/v1/auth/logout", nil, true), 204)

	// Identities are global: the owner of A cannot take over an account that is
	// also used in another commerce (owner-b is mozo in A and owns B), nor the
	// owner membership, nor a member of another commerce.
	var shared string
	if err := ap.QueryRow(t.Context(), "SELECT m.id::text FROM miembro_comercio m JOIN usuario u ON u.id=m.usuario_id WHERE m.comercio_id=$1 AND u.email='owner-b@example.com'", a.ComercioID).Scan(&shared); err != nil {
		t.Fatal(err)
	}
	status(t, request(h, owner, "POST", pathA+"/miembros/"+shared+"/password", map[string]string{"password": temporary}, true), 403)
	status(t, request(h, owner, "POST", pathA+"/miembros/"+a.MiembroID+"/password", map[string]string{"password": temporary}, true), 403)
	status(t, request(h, owner, "POST", pathA+"/miembros/"+b.MiembroID+"/password", map[string]string{"password": temporary}, true), 404)
	loginWith(t, h, "owner-b@example.com", password)
}

func ownerA(t *testing.T, h http.Handler) client {
	t.Helper()
	return loginWith(t, h, "owner-a@example.com", password)
}
