// Package auth owns global identities and revocable sessions.
package auth

import (
	"context"
	"time"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/security"
)

type User struct {
	ID     string `json:"id"`
	Nombre string `json:"nombre"`
	Email  string `json:"email"`
	Estado string `json:"estado"`

	// DebeCambiarPassword is set after an owner reset: the user keeps a session
	// but can only change the password until it is cleared.
	DebeCambiarPassword bool `json:"debe_cambiar_password"`
}
type Credentials struct {
	User
	PasswordHash string `json:"password_hash"`
}
type Session struct {
	User
	SessionID string `json:"sesion_id"`
}
type NewSession struct {
	ID, UserID string
	TokenHash  []byte
	Expires    time.Time
}
type LoginResult struct {
	User    User
	Token   string
	Expires time.Time
}

type Repository interface {
	Credentials(context.Context, string) (Credentials, error)
	Session(context.Context, []byte) (Session, error)
	CreateSession(context.Context, NewSession) (bool, error)
	RevokeSession(context.Context, []byte) error
}
// PasswordRepository is the optional capability to replace the password of the
// identity behind a session and revoke its other sessions. Business identities
// support it; platform administrators do not.
type PasswordRepository interface {
	ChangePassword(ctx context.Context, sessionHash []byte, currentHash, newHash string) (bool, error)
}
type Passwords interface {
	Verify(context.Context, string, string) (bool, error)
	Hash(context.Context, string) (string, error)
}
type Service struct {
	repo      Repository
	passwords Passwords
	ttl       time.Duration
	dummyHash string
	limits    limiter
}

func New(repo Repository, passwords Passwords, ttl time.Duration) (*Service, error) {
	dummy, err := security.HashPassword("dummy-login-password-never-used")
	if err != nil {
		return nil, err
	}
	return &Service{repo: repo, passwords: passwords, ttl: ttl, dummyHash: dummy}, nil
}

func (s *Service) Login(ctx context.Context, email, password, ip string) (LoginResult, error) {
	var result LoginResult
	email, err := security.Email(email)
	if err != nil {
		return result, apperror.Unauthenticated()
	}
	if !s.limits.allow(ip, email) {
		return result, apperror.New(apperror.RateLimited, "Demasiados intentos; intentá más tarde")
	}
	if len(password) > 256 {
		return result, apperror.Unauthenticated()
	}
	cred, err := s.repo.Credentials(ctx, email)
	if err != nil {
		return result, err
	}
	hash := cred.PasswordHash
	if hash == "" {
		hash = s.dummyHash
	}
	ok, err := s.passwords.Verify(ctx, hash, password)
	if err != nil {
		return result, err
	}
	if !ok || cred.ID == "" || cred.Estado != "activo" {
		return result, apperror.Unauthenticated()
	}
	token, tokenHash, err := security.Token()
	if err != nil {
		return result, err
	}
	id, err := security.NewID()
	if err != nil {
		return result, err
	}
	if !security.ValidID(cred.ID) {
		return result, apperror.New(apperror.Invalid, "UUID inválido")
	}
	expires := time.Now().Add(s.ttl)
	created, err := s.repo.CreateSession(ctx, NewSession{ID: id, UserID: cred.ID, TokenHash: tokenHash, Expires: expires})
	if err != nil {
		return result, err
	}
	if !created {
		return result, apperror.Unauthenticated()
	}
	s.limits.succeeded(ip, email)
	return LoginResult{User: cred.User, Token: token, Expires: expires}, nil
}

func (s *Service) Authenticate(ctx context.Context, token string) (Session, error) {
	hash, err := security.TokenHash(token)
	if err != nil {
		return Session{}, apperror.Unauthenticated()
	}
	session, err := s.repo.Session(ctx, hash)
	if err != nil {
		return Session{}, err
	}
	if session.ID == "" {
		return Session{}, apperror.Unauthenticated()
	}
	return session, nil
}

// Logout is called after authenticating and validating CSRF at the HTTP boundary.
func (s *Service) Logout(ctx context.Context, token string) error {
	hash, err := security.TokenHash(token)
	if err != nil {
		return apperror.Unauthenticated()
	}
	return s.repo.RevokeSession(ctx, hash)
}

// ChangePassword replaces the password of the session's user after proving the
// current one. The calling session stays open and every other one is revoked.
// It is called after authenticating and validating CSRF at the HTTP boundary.
func (s *Service) ChangePassword(ctx context.Context, token, current, next, ip string) error {
	hash, err := security.TokenHash(token)
	if err != nil {
		return apperror.Unauthenticated()
	}
	repo, ok := s.repo.(PasswordRepository)
	if !ok {
		return apperror.Forbidden()
	}
	if !security.PasswordValid(next) {
		return apperror.New(apperror.Invalid, "La contraseña nueva requiere al menos 12 caracteres y hasta 256 bytes")
	}
	if next == current {
		return apperror.New(apperror.Invalid, "La contraseña nueva debe ser distinta de la actual")
	}
	session, err := s.repo.Session(ctx, hash)
	if err != nil {
		return err
	}
	if session.ID == "" {
		return apperror.Unauthenticated()
	}
	// Failed attempts share the login budget, so a stolen session cannot guess
	// the current password faster than the login form allows.
	if !s.limits.allow(ip, session.Email) {
		return apperror.New(apperror.RateLimited, "Demasiados intentos; intentá más tarde")
	}
	wrong := apperror.New(apperror.Invalid, "La contraseña actual no es correcta")
	if len(current) > 256 {
		return wrong
	}
	cred, err := s.repo.Credentials(ctx, session.Email)
	if err != nil {
		return err
	}
	if cred.ID != session.ID || cred.PasswordHash == "" {
		return apperror.Unauthenticated()
	}
	valid, err := s.passwords.Verify(ctx, cred.PasswordHash, current)
	if err != nil {
		return err
	}
	if !valid {
		return wrong
	}
	newHash, err := s.passwords.Hash(ctx, next)
	if err != nil {
		return err
	}
	changed, err := repo.ChangePassword(ctx, hash, cred.PasswordHash, newHash)
	if err != nil {
		return err
	}
	if !changed {
		return apperror.New(apperror.Conflict, "La contraseña cambió mientras tanto; volvé a intentar")
	}
	s.limits.succeeded(ip, session.Email)
	return nil
}
