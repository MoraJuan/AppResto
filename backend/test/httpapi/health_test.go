package httpapi_test

import . "app-resto/backend/internal/httpapi"

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type pingFunc func(context.Context) error

func (p pingFunc) Ping(ctx context.Context) error { return p(ctx) }

func TestHealth(t *testing.T) {
	for _, failing := range []bool{false, true} {
		calls := 0
		h := Handler(pingFunc(func(ctx context.Context) error {
			calls++
			deadline, ok := ctx.Deadline()
			if !ok || time.Until(deadline) > 2*time.Second {
				t.Fatal("missing bounded database check")
			}
			if failing {
				return errors.New("postgres://secret@internal/database")
			}
			return nil
		}))
		for _, path := range []string{"/health/live", "/health/ready"} {
			r := httptest.NewRecorder()
			h.ServeHTTP(r, httptest.NewRequest(http.MethodGet, path, nil))
			wantCode, wantBody := 200, "{\"status\":\"ok\"}\n"
			if failing && path == "/health/ready" {
				wantCode, wantBody = 503, "{\"status\":\"unavailable\"}\n"
			}
			if r.Code != wantCode || r.Body.String() != wantBody {
				t.Fatalf("%s: code=%d body=%s", path, r.Code, r.Body.String())
			}
			if r.Header().Get("Content-Type") != "application/json" {
				t.Fatal("missing JSON content type")
			}
		}
		if calls != 1 {
			t.Fatalf("liveness contacted database: calls=%d", calls)
		}
		r := httptest.NewRecorder()
		h.ServeHTTP(r, httptest.NewRequest(http.MethodPost, "/health/live", nil))
		if r.Code != http.StatusMethodNotAllowed {
			t.Fatal("POST should be rejected")
		}
	}
}

func TestReadyPropagatesCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	h := Handler(pingFunc(func(ctx context.Context) error { return ctx.Err() }))
	r := httptest.NewRecorder()
	h.ServeHTTP(r, httptest.NewRequest(http.MethodGet, "/health/ready", nil).WithContext(ctx))
	if r.Code != http.StatusServiceUnavailable {
		t.Fatal("canceled check should fail")
	}
}

func TestReadyTimesOut(t *testing.T) {
	h := Handler(pingFunc(func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }))
	r := httptest.NewRecorder()
	started := time.Now()
	h.ServeHTTP(r, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if r.Code != http.StatusServiceUnavailable {
		t.Fatal("timed-out check should fail")
	}
	if time.Since(started) > 4*time.Second {
		t.Fatal("readiness exceeded its time budget")
	}
}
