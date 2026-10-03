package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDecode(t *testing.T) {
	for _, tt := range []struct {
		name, payload string
		valid         bool
	}{
		{"normal", `{"nombre":"Comercio"}`, true},
		{"clear optional", `{"cuit":null}`, true},
		{"null required", `{"nombre":null,"cuit":"20304050607"}`, false},
		{"wrong case", `{"Nombre":"Comercio"}`, false},
		{"unknown", `{"estado":"activo"}`, false},
		{"not object", `null`, false},
		{"array", `[]`, false},
		{"extra object", `{"nombre":"A"}{"nombre":"B"}`, false},
		{"too large", `{"nombre":"` + strings.Repeat("a", 33000) + `"}`, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest("PATCH", "/", strings.NewReader(tt.payload))
			r.Header.Set("Content-Type", "application/json")
			var req tradePatch
			err := decode(httptest.NewRecorder(), r, &req)
			if (err == nil) != tt.valid {
				t.Fatalf("valid=%v err=%v", tt.valid, err)
			}
		})
	}
}
