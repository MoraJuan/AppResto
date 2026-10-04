package httpapi

import (
	"app-resto/backend/internal/auth"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/platform"
	"app-resto/backend/internal/security"
	"context"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"time"
)

const platformCookie = "resto_platform_session"

type platformHTTP struct {
	auth    *auth.Service
	service *platform.Service
	common  *business
}

func Platform(authentication *auth.Service, service *platform.Service, cfg config.Config, logger *slog.Logger) http.Handler {
	s := &platformHTTP{authentication, service, &business{cfg: cfg, log: logger}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/plataforma/auth/login", s.login)
	mux.HandleFunc("GET /api/v1/plataforma/auth/session", s.protected(s.session))
	mux.HandleFunc("POST /api/v1/plataforma/auth/logout", s.protected(s.logout))
	mux.HandleFunc("GET /api/v1/plataforma/comercios", s.protected(s.list))
	mux.HandleFunc("POST /api/v1/plataforma/comercios", s.protected(s.create))
	mux.HandleFunc("GET /api/v1/plataforma/comercios/{id}", s.protected(s.detail))
	mux.HandleFunc("PATCH /api/v1/plataforma/comercios/{id}/estado", s.protected(s.state))
	return mux
}
func (s *platformHTTP) cookie(w http.ResponseWriter, token string, expiry time.Time) {
	age := int(time.Until(expiry).Seconds())
	if token == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{Name: platformCookie, Value: token, Path: "/api/v1/plataforma", HttpOnly: true, Secure: s.common.cfg.SecureCookies, SameSite: http.SameSiteLaxMode, Expires: expiry, MaxAge: age})
}
func (s *platformHTTP) login(w http.ResponseWriter, r *http.Request) {
	if !s.common.origin(r) {
		s.common.failure(w, denied())
		return
	}
	var req loginRequest
	if err := decode(w, r, &req); err != nil {
		s.common.failure(w, err)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	result, err := s.auth.Login(ctx, req.Email, req.Password, ip)
	if err != nil {
		s.common.failure(w, err)
		return
	}
	s.cookie(w, result.Token, result.Expires)
	write(w, 200, map[string]any{"administrador": result.User, "csrf_token": security.CSRF(result.Token)})
}

type platformOperation func(context.Context, platform.Identity, auth.Session, string, http.ResponseWriter, *http.Request) (any, int, error)

func (s *platformHTTP) protected(op platformOperation) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && !s.common.origin(r) {
			s.common.failure(w, denied())
			return
		}
		cookie, err := r.Cookie(platformCookie)
		if err != nil {
			s.common.failure(w, unauthorized())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		user, err := s.auth.Authenticate(ctx, cookie.Value)
		if err != nil {
			s.common.failure(w, err)
			return
		}
		if r.Method != "GET" && !security.CSRFValid(cookie.Value, r.Header.Get("X-CSRF-Token")) {
			s.common.failure(w, denied())
			return
		}
		hash, err := security.TokenHash(cookie.Value)
		if err != nil {
			s.common.failure(w, unauthorized())
			return
		}
		result, status, err := op(ctx, platform.Identity{TokenHash: hash}, user, cookie.Value, w, r)
		if err != nil {
			s.common.failure(w, err)
			return
		}
		write(w, status, result)
	}
}
func (s *platformHTTP) session(ctx context.Context, id platform.Identity, user auth.Session, token string, w http.ResponseWriter, r *http.Request) (any, int, error) {
	return map[string]any{"administrador": user.User, "csrf_token": security.CSRF(token)}, 200, nil
}
func (s *platformHTTP) logout(ctx context.Context, id platform.Identity, user auth.Session, token string, w http.ResponseWriter, r *http.Request) (any, int, error) {
	err := s.auth.Logout(ctx, token)
	if err == nil {
		s.cookie(w, "", time.Unix(1, 0))
	}
	return nil, 204, err
}
func (s *platformHTTP) list(ctx context.Context, id platform.Identity, user auth.Session, token string, w http.ResponseWriter, r *http.Request) (any, int, error) {
	q := r.URL.Query()
	in := platform.ListInput{Q: q.Get("q"), Estado: q.Get("estado")}
	for key, target := range map[string]*int{"pagina": &in.Pagina, "limite": &in.Limite} {
		if q.Has(key) {
			v, err := strconv.Atoi(q.Get(key))
			if err != nil || v < 1 {
				return nil, 400, invalid("Paginacion invalida")
			}
			*target = v
		}
	}
	data, err := s.service.List(ctx, id, in)
	return data, 200, err
}
func (s *platformHTTP) detail(ctx context.Context, id platform.Identity, user auth.Session, token string, w http.ResponseWriter, r *http.Request) (any, int, error) {
	data, err := s.service.Detail(ctx, id, r.PathValue("id"))
	return data, 200, err
}
func (s *platformHTTP) create(ctx context.Context, id platform.Identity, user auth.Session, token string, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var in platform.CreateInput
	if err := decode(w, r, &in); err != nil {
		return nil, 400, err
	}
	data, err := s.service.Create(ctx, id, in)
	return data, 201, err
}
func (s *platformHTTP) state(ctx context.Context, id platform.Identity, user auth.Session, token string, w http.ResponseWriter, r *http.Request) (any, int, error) {
	var in platform.StateInput
	if err := decode(w, r, &in); err != nil {
		return nil, 400, err
	}
	data, err := s.service.ChangeState(ctx, id, r.PathValue("id"), in)
	return data, 200, err
}
