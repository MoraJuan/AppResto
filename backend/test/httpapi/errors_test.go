package httpapi_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/config"
)

import . "app-resto/backend/internal/httpapi"

type loginRepository struct{ err error }

func (r loginRepository) Credentials(context.Context, string) (auth.Credentials, error) {
	return auth.Credentials{}, r.err
}
func (loginRepository) Session(context.Context, []byte) (auth.Session, error) {
	return auth.Session{}, nil
}
func (loginRepository) CreateSession(context.Context, auth.NewSession) (bool, error) {
	return false, nil
}
func (loginRepository) RevokeSession(context.Context, []byte) error { return nil }

type rejectingPasswords struct{}

func (rejectingPasswords) Verify(context.Context, string, string) (bool, error) { return false, nil }
func (rejectingPasswords) Hash(context.Context, string) (string, error) { return "", nil }

func loginHandler(t *testing.T, repo auth.Repository) http.Handler {
	t.Helper()
	authentication, err := auth.New(repo, rejectingPasswords{}, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return Business(authentication, nil, config.Config{AllowedOrigins: []string{"http://localhost"}}, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

func TestPublicLoginErrorsAreSanitized(t *testing.T) {
	for _, tc := range []struct {
		name, origin, payload string
		repoErr               error
		status                int
	}{
		{"origin rejected", "", `{"email":"owner@example.com","password":"password"}`, nil, 403},
		{"invalid JSON", "http://localhost", `{`, nil, 400},
		{"credentials rejected", "http://localhost", `{"email":"owner@example.com","password":"password"}`, nil, 401},
		{"internal failure hidden", "http://localhost", `{"email":"owner@example.com","password":"password"}`, errors.New("database connection contains secret"), 500},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := loginHandler(t, loginRepository{err: tc.repoErr})
			r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(tc.payload))
			r.Header.Set("Content-Type", "application/json")
			if tc.origin != "" {
				r.Header.Set("Origin", tc.origin)
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			var body map[string]string
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if w.Code != tc.status || body["error"] == "" {
				t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
			}
			if strings.Contains(w.Body.String(), "secret") {
				t.Fatal("internal detail leaked")
			}
		})
	}
}
