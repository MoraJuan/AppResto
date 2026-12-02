package httpapi_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/config"
)

import . "app-resto/backend/internal/httpapi"

type jsonTestRepository struct{}

func (jsonTestRepository) Credentials(context.Context, string) (auth.Credentials, error) {
	return auth.Credentials{}, nil
}
func (jsonTestRepository) Session(context.Context, []byte) (auth.Session, error) {
	return auth.Session{}, nil
}
func (jsonTestRepository) CreateSession(context.Context, auth.NewSession) (bool, error) {
	return false, nil
}
func (jsonTestRepository) RevokeSession(context.Context, []byte) error { return nil }

type jsonTestPasswords struct{}

func (jsonTestPasswords) Verify(context.Context, string, string) (bool, error) { return false, nil }
func (jsonTestPasswords) Hash(context.Context, string) (string, error) { return "", nil }

func TestLoginJSONValidationThroughHTTP(t *testing.T) {
	authentication, err := auth.New(jsonTestRepository{}, jsonTestPasswords{}, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	h := Business(authentication, nil, config.Config{AllowedOrigins: []string{"http://localhost"}}, nil)
	for _, tc := range []struct {
		name, payload string
		valid         bool
	}{
		{"normal", `{"email":"owner@example.com","password":"secret"}`, true},
		{"null required", `{"email":null,"password":"secret"}`, false},
		{"wrong case", `{"Email":"owner@example.com","password":"secret"}`, false},
		{"unknown", `{"email":"owner@example.com","password":"secret","estado":"activo"}`, false},
		{"not object", `null`, false},
		{"array", `[]`, false},
		{"extra object", `{"email":"owner@example.com","password":"secret"}{"email":"other@example.com"}`, false},
		{"too large", `{"email":"owner@example.com","password":"` + strings.Repeat("a", 33000) + `"}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(tc.payload))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("Origin", "http://localhost")
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if tc.valid && w.Code != http.StatusUnauthorized {
				t.Fatalf("valid JSON should reach authentication, status=%d body=%s", w.Code, w.Body.String())
			}
			if !tc.valid && w.Code != http.StatusBadRequest {
				t.Fatalf("invalid JSON should be rejected, status=%d body=%s", w.Code, w.Body.String())
			}
		})
	}
}
