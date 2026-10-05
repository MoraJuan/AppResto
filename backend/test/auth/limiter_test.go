package auth_test

import (
	"context"
	"fmt"
	"testing"

	"app-resto/backend/internal/apperror"
)

import . "app-resto/backend/internal/auth"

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
