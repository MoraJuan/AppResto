package httpapi_test

import (
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/config"
)

import . "app-resto/backend/internal/httpapi"

// proxyAddr is the RemoteAddr httptest gives every request.
const proxyAddr = "192.0.2.1"

func proxiedLoginHandler(t *testing.T, trusted ...string) http.Handler {
	t.Helper()
	authentication, err := auth.New(loginRepository{}, rejectingPasswords{}, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{AllowedOrigins: []string{"http://localhost"}}
	for _, p := range trusted {
		cfg.TrustedProxies = append(cfg.TrustedProxies, netip.MustParsePrefix(p))
	}
	return Business(authentication, nil, cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

// attempt logs in with a fresh email so only the per-IP limit (20) applies.
func attempt(h http.Handler, n int, forwardedFor string) int {
	payload := fmt.Sprintf(`{"email":"user-%d@example.com","password":"password"}`, n)
	r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(payload))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "http://localhost")
	if forwardedFor != "" {
		r.Header.Set("X-Forwarded-For", forwardedFor)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w.Code
}

func TestClientsBehindTrustedProxyAreLimitedSeparately(t *testing.T) {
	h := proxiedLoginHandler(t, proxyAddr+"/32")
	for i := 0; i < 20; i++ {
		if code := attempt(h, i, "203.0.113.10"); code != 401 {
			t.Fatalf("attempt %d status=%d want=401", i, code)
		}
	}
	if code := attempt(h, 100, "203.0.113.10"); code != 429 {
		t.Fatalf("first client status=%d want=429", code)
	}
	// Another client behind the same proxy is not affected.
	if code := attempt(h, 101, "203.0.113.20"); code != 401 {
		t.Fatalf("second client status=%d want=401", code)
	}
	// A value the first client prepends cannot move it to another bucket:
	// the hop the proxy appended is the one used.
	if code := attempt(h, 102, "198.51.100.7, 203.0.113.10"); code != 429 {
		t.Fatalf("prepended hop status=%d want=429", code)
	}
}

func TestForwardedForFromUntrustedPeerIsIgnored(t *testing.T) {
	for name, trusted := range map[string][]string{
		"no trusted proxies":  nil,
		"peer not in the list": {"10.0.0.0/8"},
	} {
		t.Run(name, func(t *testing.T) {
			h := proxiedLoginHandler(t, trusted...)
			for i := 0; i < 20; i++ {
				if code := attempt(h, i, fmt.Sprintf("203.0.113.%d", i)); code != 401 {
					t.Fatalf("attempt %d status=%d want=401", i, code)
				}
			}
			// Rotating forged addresses does not escape the peer's limit.
			if code := attempt(h, 100, "203.0.113.200"); code != 429 {
				t.Fatalf("status=%d want=429", code)
			}
		})
	}
}
