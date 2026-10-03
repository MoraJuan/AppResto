package security

import (
	"context"
	"errors"
	"testing"
)

func TestPasswordsCanceledWhileCapacityExhausted(t *testing.T) {
	p := NewPasswords()
	for i := 0; i < cap(p.slots); i++ {
		p.slots <- struct{}{}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := p.Hash(ctx, "test-password-12345"); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if _, err := p.Verify(ctx, "hash", "password"); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if len(p.slots) != cap(p.slots) {
		t.Fatal("canceled work changed occupied slots")
	}
}

func TestPasswordsReleaseCapacityAfterError(t *testing.T) {
	p := NewPasswords()
	if _, err := p.Hash(context.Background(), "short"); err == nil {
		t.Fatal("invalid password accepted")
	}
	if len(p.slots) != 0 {
		t.Fatal("hash error leaked a slot")
	}
	if ok, err := p.Verify(context.Background(), "invalid-hash", "password"); err != nil || ok {
		t.Fatal("malformed hash accepted")
	}
	if len(p.slots) != 0 {
		t.Fatal("verification leaked a slot")
	}
}
