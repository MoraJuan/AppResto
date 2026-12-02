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
	changed          bool
	changes          int
	change           [3]string
}

func (r *authRepo) ChangePassword(ctx context.Context, sessionHash []byte, currentHash, newHash string) (bool, error) {
	r.changes++
	r.change = [3]string{string(sessionHash), currentHash, newHash}
	return r.changed, r.err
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
func (v *verifier) Hash(ctx context.Context, password string) (string, error) {
	return "hashed:" + password, v.err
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

const userID = "01900000-0000-7000-8000-000000000001"

func passwordRepo() *authRepo {
	user := User{ID: userID, Email: "owner@example.com", Estado: "activo"}
	return &authRepo{session: Session{User: user, SessionID: "session"}, credentials: Credentials{User: user, PasswordHash: "stored"}, changed: true}
}

func TestChangePasswordReplacesVerifiedHashForSession(t *testing.T) {
	token, hash, err := security.Token()
	if err != nil {
		t.Fatal(err)
	}
	r := passwordRepo()
	v := &verifier{ok: true}
	s := newService(t, r, v)
	if err := s.ChangePassword(context.Background(), token, "current-password", "a-brand-new-password", "ip"); err != nil {
		t.Fatal(err)
	}
	if v.hash != "stored" || r.email != "owner@example.com" {
		t.Fatal("current password must be verified against the stored hash")
	}
	if r.changes != 1 || r.change != [3]string{string(hash), "stored", "hashed:a-brand-new-password"} {
		t.Fatalf("incorrect change request: %+v", r.change)
	}
}

func TestChangePasswordRejectsWrongCurrentAndWeakOrRepeatedPasswords(t *testing.T) {
	token, _, err := security.Token()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, current, next string
		ok                  bool
		want                apperror.Kind
		verified            bool
	}{
		{"wrong current", "wrong-password", "a-brand-new-password", false, apperror.Invalid, true},
		{"too short", "current-password", "short", true, apperror.Invalid, false},
		{"too long", "current-password", strings.Repeat("x", 257), true, apperror.Invalid, false},
		{"same as current", "same-password-123", "same-password-123", true, apperror.Invalid, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := passwordRepo()
			v := &verifier{ok: tc.ok}
			s := newService(t, r, v)
			err := s.ChangePassword(context.Background(), token, tc.current, tc.next, "ip")
			kind(t, err, tc.want)
			if r.changes != 0 || (v.calls == 1) != tc.verified {
				t.Fatalf("changes=%d verifications=%d", r.changes, v.calls)
			}
		})
	}
}

func TestChangePasswordSessionAndConcurrencyFailures(t *testing.T) {
	token, _, err := security.Token()
	if err != nil {
		t.Fatal(err)
	}
	s := newService(t, passwordRepo(), &verifier{ok: true})
	kind(t, s.ChangePassword(context.Background(), "invalid", "current-password", "a-brand-new-password", "ip"), apperror.Unauthorized)

	missing := passwordRepo()
	missing.session = Session{}
	s = newService(t, missing, &verifier{ok: true})
	kind(t, s.ChangePassword(context.Background(), token, "current-password", "a-brand-new-password", "ip"), apperror.Unauthorized)

	raced := passwordRepo()
	raced.changed = false
	s = newService(t, raced, &verifier{ok: true})
	kind(t, s.ChangePassword(context.Background(), token, "current-password", "a-brand-new-password", "ip"), apperror.Conflict)

	// Platform administrators use the same service without this capability.
	unsupported := struct{ Repository }{passwordRepo()}
	platform, err := New(unsupported, &verifier{ok: true}, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	kind(t, platform.ChangePassword(context.Background(), token, "current-password", "a-brand-new-password", "ip"), apperror.Denied)
}

func TestChangePasswordSharesLoginAttemptLimit(t *testing.T) {
	token, _, err := security.Token()
	if err != nil {
		t.Fatal(err)
	}
	r := passwordRepo()
	v := &verifier{ok: false}
	s := newService(t, r, v)
	for i := 0; i < 5; i++ {
		kind(t, s.ChangePassword(context.Background(), token, "guess-password", "a-brand-new-password", "ip"), apperror.Invalid)
	}
	kind(t, s.ChangePassword(context.Background(), token, "guess-password", "a-brand-new-password", "ip"), apperror.RateLimited)
	if v.calls != 5 {
		t.Fatal("rate-limited attempt must not verify the password")
	}
}
