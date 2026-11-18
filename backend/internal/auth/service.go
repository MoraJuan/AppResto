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
type Passwords interface {
	Verify(context.Context, string, string) (bool, error)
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
