package config_test

import . "app-resto/backend/internal/config"

import (
	"strings"
	"testing"
)

func TestLoad(t *testing.T) {
	tests := []struct {
		name, port, dsn string
		valid           bool
	}{
		{"defaults", "", "postgres://user:secret@postgres:5432/resto?sslmode=disable", true},
		{"custom port", "9090", "postgresql://postgres/resto", true},
		{"zero port", "0", "postgres://postgres/resto", false},
		{"high port", "65536", "postgres://postgres/resto", false},
		{"text port", "abc", "postgres://postgres/resto", false},
		{"missing database", "8080", "postgres://postgres", false},
		{"missing host", "8080", "postgres:///resto", false},
		{"missing URL", "8080", "", false},
		{"invalid scheme", "8080", "https://user:secret@postgres/resto", false},
		{"malformed URL", "8080", "postgres://user:secret@%zz/resto", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg, err := Load(func(key string) string {
				if key == "HTTP_PORT" {
					return tt.port
				}
				if key == "DATABASE_URL" {
					return tt.dsn
				}
				return ""
			})
			if (err == nil) != tt.valid {
				t.Fatalf("valid=%v, err=%v", tt.valid, err)
			}
			if err != nil && strings.Contains(err.Error(), "secret") {
				t.Fatal("credential leaked")
			}
			if tt.valid && (cfg.Port == "" || cfg.DatabaseURL != tt.dsn) {
				t.Fatal("configuration lost")
			}
		})
	}
}

func TestAuthSettings(t *testing.T) {
	for _, tt := range []struct {
		name, env, origins, ttl string
		valid, secure           bool
	}{
		{"development defaults", "", "", "", true, false},
		{"production HTTPS", "production", "https://resto.example", "12h", true, true},
		{"production no origin", "production", "", "", false, false},
		{"production HTTP", "production", "http://resto.example", "", false, false},
		{"origin path", "development", "http://localhost:8080/path", "", false, false},
		{"origin userinfo", "development", "http://user:secret@localhost:8080", "", false, false},
		{"bad TTL", "development", "", "nonsense", false, false},
		{"short TTL", "development", "", "1m", false, false},
		{"long TTL", "development", "", "200h", false, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			values := map[string]string{"DATABASE_URL": "postgres://postgres/resto", "APP_ENV": tt.env, "ALLOWED_ORIGINS": tt.origins, "SESSION_TTL": tt.ttl}
			cfg, err := Load(func(key string) string { return values[key] })
			if (err == nil) != tt.valid {
				t.Fatalf("valid=%v err=%v", tt.valid, err)
			}
			if err == nil && cfg.SecureCookies != tt.secure {
				t.Fatal("wrong cookie security")
			}
		})
	}
}

func TestTrustedProxies(t *testing.T) {
	for _, tt := range []struct {
		name, raw string
		valid     bool
		want      []string
	}{
		{"empty by default", "", true, nil},
		{"address and prefix", " 172.30.240.10 , 10.0.0.0/8", true, []string{"172.30.240.10/32", "10.0.0.0/8"}},
		{"prefix is masked", "10.1.2.3/8", true, []string{"10.0.0.0/8"}},
		{"IPv6", "::1", true, []string{"::1/128"}},
		{"hostname", "web", false, nil},
		{"bad prefix", "10.0.0.0/33", false, nil},
	} {
		t.Run(tt.name, func(t *testing.T) {
			values := map[string]string{"DATABASE_URL": "postgres://postgres/resto", "TRUSTED_PROXIES": tt.raw}
			cfg, err := Load(func(key string) string { return values[key] })
			if (err == nil) != tt.valid {
				t.Fatalf("valid=%v err=%v", tt.valid, err)
			}
			if err != nil {
				return
			}
			var got []string
			for _, p := range cfg.TrustedProxies {
				got = append(got, p.String())
			}
			if strings.Join(got, ",") != strings.Join(tt.want, ",") {
				t.Fatalf("got=%v want=%v", got, tt.want)
			}
		})
	}
}
