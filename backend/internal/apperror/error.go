// Package apperror defines transport-independent application failures.
package apperror

type Kind string

const (
	Invalid      Kind = "invalid"
	Denied       Kind = "denied"
	Unauthorized Kind = "unauthorized"
	NotFound     Kind = "not_found"
	Conflict     Kind = "conflict"
	RateLimited  Kind = "rate_limited"
)

type Error struct {
	Kind    Kind
	Message string
}

func (e *Error) Error() string            { return e.Message }
func New(kind Kind, message string) error { return &Error{Kind: kind, Message: message} }
func Forbidden() error                    { return New(Denied, "Acceso no permitido") }
func Unauthenticated() error              { return New(Unauthorized, "Sesión o credenciales inválidas") }
