// Registra y maneja las rutas HTTP para la API de negocio, incluyendo autenticación,
// gestión de comercios, sucursales y miembros.

package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/catalog"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/inventory"
	ordersmod "app-resto/backend/internal/orders"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/parties"
	"app-resto/backend/internal/security"
)

const cookieName = "resto_session"

type business struct {
	auth         *auth.Service
	organization *organization.Service
	orders       *ordersmod.Service
	catalog      *catalog.Service
	inventory    *inventory.Service
	parties      *parties.Service
	cfg          config.Config
	log          *slog.Logger
}
type scope struct {
	user  auth.Session
	token string
}
type operation func(context.Context, *organization.Operation, scope, http.ResponseWriter, *http.Request) (any, int, error)

func Business(authentication *auth.Service, org *organization.Service, cfg config.Config, logger *slog.Logger, services ...any) http.Handler {
	s := &business{auth: authentication, organization: org, cfg: cfg, log: logger}
	for _, service := range services {
		switch v := service.(type) {
		case *catalog.Service:
			s.catalog = v
		case *ordersmod.Service:
			s.orders = v
		case *inventory.Service:
			s.inventory = v
		case *parties.Service:
			s.parties = v
		}
	}
	mux := http.NewServeMux()
	if s.catalog != nil {
		s.catalogRoutes(mux)
	}
	if s.orders != nil {
		s.orderRoutes(mux)
	}
	if s.inventory != nil {
		s.inventoryRoutes(mux)
	}
	if s.parties != nil {
		s.partiesRoutes(mux)
	}
	mux.HandleFunc("POST /api/v1/auth/login", s.login)
	mux.HandleFunc("GET /api/v1/auth/session", s.protected(false, s.sessionInfo))
	mux.HandleFunc("POST /api/v1/auth/logout", s.logout)
	mux.HandleFunc("GET /api/v1/comercios", s.protected(false, s.comercios))
	mux.HandleFunc("GET /api/v1/comercios/{comercio_id}", s.protected(false, s.comercio))
	mux.HandleFunc("PATCH /api/v1/comercios/{comercio_id}", s.protected(true, s.patchComercio))
	mux.HandleFunc("GET /api/v1/comercios/{comercio_id}/medios-pago", s.protected(false, s.listPaymentMethods))
	mux.HandleFunc("POST /api/v1/comercios/{comercio_id}/medios-pago", s.protected(false, s.createPaymentMethod))
	mux.HandleFunc("PUT /api/v1/comercios/{comercio_id}/medios-pago/{medio_id}", s.protected(false, s.updatePaymentMethod))
	mux.HandleFunc("PATCH /api/v1/comercios/{comercio_id}/medios-pago/{medio_id}", s.protected(false, s.updatePaymentMethod))
	mux.HandleFunc("DELETE /api/v1/comercios/{comercio_id}/medios-pago/{medio_id}", s.protected(false, s.deactivatePaymentMethod))
	mux.HandleFunc("GET /api/v1/comercios/{comercio_id}/sucursales", s.protected(false, s.sucursales))
	mux.HandleFunc("POST /api/v1/comercios/{comercio_id}/sucursales", s.protected(true, s.createSucursal))
	mux.HandleFunc("PATCH /api/v1/comercios/{comercio_id}/sucursales/{sucursal_id}", s.protected(true, s.patchSucursal))
	mux.HandleFunc("GET /api/v1/comercios/{comercio_id}/miembros", s.protected(true, s.miembros))
	mux.HandleFunc("POST /api/v1/comercios/{comercio_id}/miembros", s.protected(true, s.createMiembro))
	mux.HandleFunc("PATCH /api/v1/comercios/{comercio_id}/miembros/{miembro_id}", s.protected(true, s.patchMiembro))
	return mux
}

func (s *business) failure(w http.ResponseWriter, err error) {
	code, message := 500, "Error interno"
	var ae *apperror.Error
	if errors.As(err, &ae) {
		codes := map[apperror.Kind]int{apperror.Invalid: 400, apperror.Denied: 403, apperror.Unauthorized: 401, apperror.NotFound: 404, apperror.Conflict: 409, apperror.RateLimited: 429}
		if status, ok := codes[ae.Kind]; ok {
			code, message = status, ae.Message
		}
	}
	if code == 429 {
		w.Header().Set("Retry-After", "900")
	}
	if code == 500 {
		s.log.Error("access operation failed", "cause", err)
	}
	write(w, code, map[string]string{"error": message})
}

func (s *business) origin(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return false
	}
	for _, allowed := range s.cfg.AllowedOrigins {
		if origin == allowed {
			return true
		}
	}
	return false
}
func (s *business) authenticated(ctx context.Context, r *http.Request) (scope, error) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return scope{}, unauthorized()
	}
	user, err := s.auth.Authenticate(ctx, cookie.Value)
	return scope{user: user, token: cookie.Value}, err
}
func (s *business) cookie(w http.ResponseWriter, token string, expires time.Time) {
	age := int(time.Until(expires).Seconds())
	if token == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", HttpOnly: true, Secure: s.cfg.SecureCookies, SameSite: http.SameSiteLaxMode, Expires: expires, MaxAge: age})
}
func (s *business) login(w http.ResponseWriter, r *http.Request) {
	if !s.origin(r) {
		s.failure(w, denied())
		return
	}
	var req loginRequest
	if err := decode(w, r, &req); err != nil {
		s.failure(w, err)
		return
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	result, err := s.auth.Login(ctx, req.Email, req.Password, ip)
	if err != nil {
		s.failure(w, err)
		return
	}
	s.cookie(w, result.Token, result.Expires)
	write(w, 200, map[string]any{"usuario": result.User, "csrf_token": security.CSRF(result.Token)})
}
func (s *business) logout(w http.ResponseWriter, r *http.Request) {
	if !s.origin(r) {
		s.failure(w, denied())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	sc, err := s.authenticated(ctx, r)
	if err != nil {
		s.failure(w, err)
		return
	}
	if !security.CSRFValid(sc.token, r.Header.Get("X-CSRF-Token")) {
		s.failure(w, denied())
		return
	}
	if err := s.auth.Logout(ctx, sc.token); err != nil {
		s.failure(w, err)
		return
	}
	s.cookie(w, "", time.Unix(1, 0))
	write(w, 204, nil)
}

func (s *business) protected(owner bool, op operation) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && !s.origin(r) {
			s.failure(w, denied())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		sc, err := s.authenticated(ctx, r)
		if err != nil {
			s.failure(w, err)
			return
		}
		if r.Method != "GET" && !security.CSRFValid(sc.token, r.Header.Get("X-CSRF-Token")) {
			s.failure(w, denied())
			return
		}
		var data any
		var status int
		err = s.organization.Within(ctx, sc.user.ID, r.PathValue("comercio_id"), owner, func(org *organization.Operation) error {
			var err error
			if r.Method != http.MethodGet {
				data, status, err = executeIdempotent(ctx, w, r, org, func() (any, int, error) { return op(ctx, org, sc, w, r) })
			} else {
				data, status, err = op(ctx, org, sc, w, r)
			}
			return err
		})
		if err != nil {
			s.failure(w, err)
			return
		}
		write(w, status, data)
	}
}

func textChange(raw json.RawMessage) (organization.TextChange, error) {
	if raw == nil {
		return organization.TextChange{}, nil
	}
	if strings.TrimSpace(string(raw)) == "null" {
		return organization.TextChange{Set: true}, nil
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return organization.TextChange{}, invalid("El campo debe ser texto o null")
	}
	return organization.TextChange{Set: true, Value: &value}, nil
}
