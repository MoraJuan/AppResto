package security_test

import . "app-resto/backend/internal/security"

import (
	"context"
	"testing"
)

func TestPasswordsRejectInvalidInputs(t *testing.T) {
	p := NewPasswords()
	if _, err := p.Hash(context.Background(), "short"); err == nil {
		t.Fatal("invalid password accepted")
	}
	if ok, err := p.Verify(context.Background(), "invalid-hash", "password"); err != nil || ok {
		t.Fatal("malformed hash accepted")
	}
	if _, err := p.Hash(context.Background(), "valid-password-123"); err != nil {
		t.Fatalf("password work remained unavailable after errors: %v", err)
	}
}
