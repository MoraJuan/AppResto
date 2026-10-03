package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http/httptest"
	"testing"

	"app-resto/backend/internal/apperror"
)

func TestFailurePreservesPublicErrorMessages(t *testing.T) {
	s := &business{log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	for _, tc := range []struct {
		err     error
		status  int
		message string
	}{
		{apperror.Unauthenticated(), 401, "Sesión o credenciales inválidas"},
		{apperror.Forbidden(), 403, "Acceso no permitido"},
		{apperror.New(apperror.RateLimited, "Demasiados intentos; intentá más tarde"), 429, "Demasiados intentos; intentá más tarde"},
		{invalid("Datos inválidos"), 400, "Datos inválidos"},
		{errors.New("database connection contains secret"), 500, "Error interno"},
	} {
		w := httptest.NewRecorder()
		s.failure(w, tc.err)
		var body map[string]string
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if w.Code != tc.status || body["error"] != tc.message {
			t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
		}
		if tc.status == 429 && w.Header().Get("Retry-After") != "900" {
			t.Fatal("missing retry interval")
		}
	}
}
