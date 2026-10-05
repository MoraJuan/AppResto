package auth_test

import . "app-resto/backend/internal/auth"

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/security"
)

type authRepo struct {
	Repository
	credentials      Credentials
	session          Session
	err              error
	created          bool
	lookups, creates int
	email            string
	newSession       NewSession
	revoked          []byte
}

func (r *authRepo) Credentials(ctx context.Context, email string) (Credentials, error) {
	r.lookups++
	r.email = email
	return r.credentials, r.err
}
func (r *authRepo) Session(context.Context, []byte) (Session, error) { return r.session, r.err }
func (r *authRepo) CreateSession(ctx context.Context, in NewSession) (bool, error) {
	r.creates++
	r.newSession = in
	return r.created, r.err
}
func (r *authRepo) RevokeSession(ctx context.Context, hash []byte) error {
	r.revoked = hash
	return r.err
}

type verifier struct {
	ok    bool
	hash  string
	calls int
	err   error
}

func (v *verifier) Verify(ctx context.Context, hash, password string) (bool, error) {
	v.calls++
	v.hash = hash
	return v.ok, v.err
}
func kind(t *testing.T, err error, want apperror.Kind) {
	t.Helper()
	var ae *apperror.Error
	if !errors.As(err, &ae) || ae.Kind != want {
		t.Fatalf("error=%v want=%s", err, want)
	}
}
func newService(t *testing.T, r *authRepo, v *verifier) *Service {
	t.Helper()
	s, err := New(r, v, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestLoginCreatesHashedSessionAndNormalizesEmail(t *testing.T) {
	r := &authRepo{credentials: Credentials{User: User{ID: "01900000-0000-7000-8000-000000000001", Estado: "activo"}, PasswordHash: "stored"}, created: true}
	v := &verifier{ok: true}
	s := newService(t, r, v)
	result, err := s.Login(context.Background(), " Owner@Example.com ", "password", "127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	hash, err := security.TokenHash(result.Token)
	if err != nil || string(hash) != string(r.newSession.TokenHash) || string(hash) == result.Token {
		t.Fatal("session must store token hash")
	}
	if r.email != "owner@example.com" || v.hash != "stored" || r.creates != 1 || r.newSession.UserID != result.User.ID {
		t.Fatal("incorrect login flow")
	}
	if time.Until(result.Expires) < 59*time.Minute {
		t.Fatal("incorrect TTL")
	}
}
func TestLoginRejectsMissingInactiveAndWrongPassword(t *testing.T) {
	for _, tc := range []struct {
		name        string
		credentials Credentials
		ok          bool
	}{
		{"missing", Credentials{}, true},
		{"inactive", Credentials{User: User{ID: "01900000-0000-7000-8000-000000000001", Estado: "inactivo"}, PasswordHash: "stored"}, true},
		{"wrong password", Credentials{User: User{ID: "01900000-0000-7000-8000-000000000001", Estado: "activo"}, PasswordHash: "stored"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := &authRepo{credentials: tc.credentials}
			v := &verifier{ok: tc.ok}
			s := newService(t, r, v)
			_, err := s.Login(context.Background(), "owner@example.com", "password", "ip")
			kind(t, err, apperror.Unauthorized)
			if r.creates != 0 || v.calls != 1 {
				t.Fatal("invalid credential handling")
			}
			if tc.name == "missing" && v.hash == "" {
				t.Fatal("missing user must still run password verification")
			}
		})
	}
}
func TestLoginRateLimitAndOversizePassword(t *testing.T) {
	r := &authRepo{}
	v := &verifier{}
	s := newService(t, r, v)
	for i := 0; i < 5; i++ {
		_, err := s.Login(context.Background(), "owner@example.com", strings.Repeat("x", 257), "ip")
		kind(t, err, apperror.Unauthorized)
	}
	_, err := s.Login(context.Background(), "OWNER@example.com", "password", "ip")
	kind(t, err, apperror.RateLimited)
	if r.lookups != 0 || v.calls != 0 {
		t.Fatal("rejected requests must not perform database/hash work")
	}
}
func TestAuthenticationRevocationAndRepositoryFailures(t *testing.T) {
	token, hash, err := security.Token()
	if err != nil {
		t.Fatal(err)
	}
	r := &authRepo{}
	s := newService(t, r, &verifier{})
	_, err = s.Authenticate(context.Background(), token)
	kind(t, err, apperror.Unauthorized)
	_, err = s.Authenticate(context.Background(), "invalid")
	kind(t, err, apperror.Unauthorized)
	r.session = Session{User: User{ID: "user"}}
	if _, err = s.Authenticate(context.Background(), token); err != nil {
		t.Fatal(err)
	}
	if err = s.Logout(context.Background(), token); err != nil || string(r.revoked) != string(hash) {
		t.Fatal("logout must revoke hashed token")
	}
	sentinel := errors.New("database unavailable")
	r.err = sentinel
	if _, err = s.Authenticate(context.Background(), token); !errors.Is(err, sentinel) {
		t.Fatal(err)
	}
	if _, err = s.Login(context.Background(), "owner@example.com", "password", "ip"); !errors.Is(err, sentinel) {
		t.Fatal(err)
	}
}

func TestLoginRejectsConcurrentUserDeactivation(t *testing.T) {
	r := &authRepo{credentials: Credentials{User: User{ID: "01900000-0000-7000-8000-000000000001", Estado: "activo"}, PasswordHash: "stored"}, created: false}
	s := newService(t, r, &verifier{ok: true})
	_, err := s.Login(context.Background(), "owner@example.com", "password", "ip")
	kind(t, err, apperror.Unauthorized)
}
