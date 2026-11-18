package auth_test

import . "app-resto/backend/internal/auth"

import (
	"context"
	"fmt"
	"testing"

	"app-resto/backend/internal/apperror"
)

func TestLoginRateLimitIsAppliedThroughService(t *testing.T) {
	t.Run("per email across IP addresses", func(t *testing.T) {
		r := &authRepo{}
		s := newService(t, r, &verifier{})
		for i := 0; i < 5; i++ {
			_, err := s.Login(context.Background(), "owner@example.com", "password", string(rune('a'+i)))
			kind(t, err, apperror.Unauthorized)
		}
		_, err := s.Login(context.Background(), "owner@example.com", "password", "another-ip")
		kind(t, err, apperror.RateLimited)
		if r.lookups != 5 {
			t.Fatalf("credentials lookups=%d want=5", r.lookups)
		}
	})
	t.Run("per IP across email addresses", func(t *testing.T) {
		r := &authRepo{}
		s := newService(t, r, &verifier{})
		for i := 0; i < 20; i++ {
			email := fmt.Sprintf("user-%d@example.com", i)
			_, err := s.Login(context.Background(), email, "password", "shared-ip")
			kind(t, err, apperror.Unauthorized)
		}
		_, err := s.Login(context.Background(), "another@example.com", "password", "shared-ip")
		kind(t, err, apperror.RateLimited)
		if r.lookups != 20 {
			t.Fatalf("credentials lookups=%d want=20", r.lookups)
		}
	})
}

func TestSuccessfulLoginsDoNotCountTowardsTheLimit(t *testing.T) {
	r := &authRepo{credentials: Credentials{User: User{ID: "01900000-0000-7000-8000-000000000001", Estado: "activo"}, PasswordHash: "stored"}, created: true}
	v := &verifier{ok: true}
	s := newService(t, r, v)
	// A waiter signing in from many tablets behind the same IP.
	for i := 0; i < 30; i++ {
		if _, err := s.Login(context.Background(), "mozo@example.com", "password", "shared-ip"); err != nil {
			t.Fatalf("login %d: %v", i, err)
		}
	}
	// Failures are still limited per email after the successful logins.
	v.ok = false
	for i := 0; i < 5; i++ {
		_, err := s.Login(context.Background(), "mozo@example.com", "password", "shared-ip")
		kind(t, err, apperror.Unauthorized)
	}
	_, err := s.Login(context.Background(), "mozo@example.com", "password", "shared-ip")
	kind(t, err, apperror.RateLimited)
}

func TestSuccessfulLoginClearsEmailFailures(t *testing.T) {
	r := &authRepo{credentials: Credentials{User: User{ID: "01900000-0000-7000-8000-000000000001", Estado: "activo"}, PasswordHash: "stored"}, created: true}
	v := &verifier{}
	s := newService(t, r, v)
	for i := 0; i < 4; i++ {
		_, err := s.Login(context.Background(), "owner@example.com", "wrong", "ip")
		kind(t, err, apperror.Unauthorized)
	}
	v.ok = true
	if _, err := s.Login(context.Background(), "owner@example.com", "password", "ip"); err != nil {
		t.Fatal(err)
	}
	v.ok = false
	for i := 0; i < 5; i++ {
		_, err := s.Login(context.Background(), "owner@example.com", "wrong", "ip")
		kind(t, err, apperror.Unauthorized)
	}
	_, err := s.Login(context.Background(), "owner@example.com", "wrong", "ip")
	kind(t, err, apperror.RateLimited)
}

func TestFullLimiterStillAcceptsNewLogins(t *testing.T) {
	r := &authRepo{}
	s := newService(t, r, &verifier{})
	// Each attempt adds one IP key and one email key: 5000 fill the 10000 slots.
	for i := 0; i < 5000; i++ {
		_, err := s.Login(context.Background(), fmt.Sprintf("probe-%d@example.com", i), "password", fmt.Sprintf("ip-%d", i))
		kind(t, err, apperror.Unauthorized)
	}
	_, err := s.Login(context.Background(), "new@example.com", "password", "new-ip")
	kind(t, err, apperror.Unauthorized)
	if r.lookups != 5001 {
		t.Fatalf("credentials lookups=%d want=5001", r.lookups)
	}
}
