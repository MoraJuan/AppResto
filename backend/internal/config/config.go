package config

import (
	"errors"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port           string
	DatabaseURL    string
	AllowedOrigins []string
	SecureCookies  bool
	SessionTTL     time.Duration
}

func Load(getenv func(string) string) (Config, error) {
	port := getenv("HTTP_PORT")
	if port == "" {
		port = "8080"
	}
	n, err := strconv.Atoi(port)
	if err != nil || n < 1 || n > 65535 {
		return Config{}, errors.New("HTTP_PORT must be an integer between 1 and 65535")
	}
	dsn := getenv("DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || u == nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" || strings.Trim(u.Path, "/") == "" {
		return Config{}, errors.New("DATABASE_URL must be a PostgreSQL URL with host and database")
	}
	appEnv := getenv("APP_ENV")
	if appEnv == "" {
		appEnv = "development"
	}
	if appEnv != "development" && appEnv != "production" {
		return Config{}, errors.New("APP_ENV must be development or production")
	}
	ttl := 24 * time.Hour
	if raw := getenv("SESSION_TTL"); raw != "" {
		ttl, err = time.ParseDuration(raw)
		if err != nil || ttl < 5*time.Minute || ttl > 7*24*time.Hour {
			return Config{}, errors.New("SESSION_TTL must be between 5m and 168h")
		}
	}
	origins := getenv("ALLOWED_ORIGINS")
	if origins == "" {
		if appEnv == "production" {
			return Config{}, errors.New("ALLOWED_ORIGINS required in production")
		}
		origins = "http://localhost:" + strconv.Itoa(n)
	}
	allowed := strings.Split(origins, ",")
	for i, origin := range allowed {
		origin = strings.TrimSpace(origin)
		u, err := url.Parse(origin)
		if err != nil || u == nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") || (appEnv == "production" && u.Scheme != "https") {
			return Config{}, errors.New("ALLOWED_ORIGINS must contain exact HTTP origins; HTTPS required in production")
		}
		allowed[i] = origin
	}
	return Config{Port: strconv.Itoa(n), DatabaseURL: dsn, AllowedOrigins: allowed, SecureCookies: appEnv == "production", SessionTTL: ttl}, nil
}
