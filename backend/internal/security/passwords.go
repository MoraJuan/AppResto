package security

import "context"

// Passwords bounds expensive password work across all application modules.
// Create one instance in the composition root and share it with both services.
type Passwords struct{ slots chan struct{} }

func NewPasswords() *Passwords { return &Passwords{slots: make(chan struct{}, 4)} }

func (p *Passwords) acquire(ctx context.Context) error {
	select {
	case p.slots <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (p *Passwords) Hash(ctx context.Context, plaintext string) (string, error) {
	if err := p.acquire(ctx); err != nil {
		return "", err
	}
	defer func() { <-p.slots }()
	return HashPassword(plaintext)
}

func (p *Passwords) Verify(ctx context.Context, hash, plaintext string) (bool, error) {
	if err := p.acquire(ctx); err != nil {
		return false, err
	}
	defer func() { <-p.slots }()
	return VerifyPassword(hash, plaintext), nil
}

// NewID keeps database representations out of application services.
func NewID() (string, error) {
	id, err := UUID()
	if err != nil {
		return "", err
	}
	return String(id), nil
}

func ValidID(value string) bool { return uuidPattern.MatchString(value) }
