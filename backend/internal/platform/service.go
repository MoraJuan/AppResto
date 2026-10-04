// Package platform owns SaaS administration, independently of commerce membership.
package platform

import (
	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
	"strings"
)

type Identity struct{ TokenHash []byte }
type Repository interface {
	List(context.Context, Identity, ListInput) (json.RawMessage, error)
	Detail(context.Context, Identity, string) (json.RawMessage, error)
	Create(context.Context, Identity, NewCommerce) (json.RawMessage, error)
	ChangeState(context.Context, Identity, StateChange) (json.RawMessage, error)
}
type Passwords interface {
	Hash(context.Context, string) (string, error)
}
type Service struct {
	repo      Repository
	passwords Passwords
}

func New(repo Repository, passwords Passwords) *Service {
	return &Service{repo: repo, passwords: passwords}
}

type ListInput struct {
	Q      string `json:"q"`
	Estado string `json:"estado"`
	Pagina int    `json:"pagina"`
	Limite int    `json:"limite"`
}
type CreateInput struct {
	Comercio    string `json:"comercio"`
	Slug        string `json:"slug"`
	Sucursal    string `json:"sucursal"`
	Nombre      string `json:"nombre,omitempty"`
	Email       string `json:"email"`
	Moneda      string `json:"moneda"`
	ZonaHoraria string `json:"zona_horaria"`
	Corte       string `json:"corte"`
	Modo        string `json:"modo"`
	Password    string `json:"password,omitempty"`
}
type StateInput struct {
	Estado         string `json:"estado"`
	EstadoEsperado string `json:"estado_esperado"`
	Motivo         string `json:"motivo"`
}

// NewCommerce is the persistence input. It never contains a plaintext password.
type NewCommerce struct {
	organization.OnboardingInput
	Modo         string `json:"modo"`
	PasswordHash string `json:"password_hash"`
	ComercioID   string `json:"comercio_id"`
	UsuarioID    string `json:"usuario_id"`
	SucursalID   string `json:"sucursal_id"`
	MiembroID    string `json:"miembro_id"`
	AuditoriaID  string `json:"auditoria_id"`
}
type StateChange struct {
	StateInput
	ID          string `json:"id"`
	AuditoriaID string `json:"auditoria_id"`
}

func invalid() error           { return apperror.New(apperror.Invalid, "Datos invalidos") }
func validState(s string) bool { return s == "activo" || s == "inactivo" }
func (s *Service) List(ctx context.Context, id Identity, in ListInput) (json.RawMessage, error) {
	if in.Pagina == 0 {
		in.Pagina = 1
	}
	if in.Limite == 0 {
		in.Limite = 25
	}
	in.Q = strings.TrimSpace(in.Q)
	if in.Pagina < 1 || in.Pagina > 1000000 || in.Limite < 1 || in.Limite > 100 || len(in.Q) > 120 || (in.Estado != "" && !validState(in.Estado)) {
		return nil, invalid()
	}
	return s.repo.List(ctx, id, in)
}
func (s *Service) Detail(ctx context.Context, id Identity, cid string) (json.RawMessage, error) {
	if !security.ValidID(cid) {
		return nil, invalid()
	}
	return s.repo.Detail(ctx, id, cid)
}
func (s *Service) Create(ctx context.Context, id Identity, in CreateInput) (json.RawMessage, error) {
	normalized, err := organization.NormalizeOnboarding(organization.OnboardingInput{Comercio: in.Comercio, Slug: in.Slug, Sucursal: in.Sucursal, Nombre: in.Nombre, Email: in.Email, Moneda: in.Moneda, ZonaHoraria: in.ZonaHoraria, Corte: in.Corte})
	if err != nil {
		return nil, invalid()
	}
	if in.Modo != "nuevo" && in.Modo != "existente" {
		return nil, invalid()
	}
	hash := ""
	if in.Modo == "nuevo" {
		if !security.Name(normalized.Nombre) || !security.PasswordValid(in.Password) {
			return nil, invalid()
		}
		hash, err = s.passwords.Hash(ctx, in.Password)
		if err != nil {
			return nil, err
		}
	} else if in.Password != "" || in.Nombre != "" {
		return nil, invalid()
	}
	payload := NewCommerce{OnboardingInput: normalized, Modo: in.Modo, PasswordHash: hash}
	for _, target := range []*string{&payload.ComercioID, &payload.UsuarioID, &payload.SucursalID, &payload.MiembroID, &payload.AuditoriaID} {
		value, e := security.NewID()
		if e != nil {
			return nil, e
		}
		*target = value
	}
	return s.repo.Create(ctx, id, payload)
}
func (s *Service) ChangeState(ctx context.Context, id Identity, cid string, in StateInput) (json.RawMessage, error) {
	in.Motivo = strings.TrimSpace(in.Motivo)
	if !security.ValidID(cid) || !validState(in.Estado) || !validState(in.EstadoEsperado) || in.Motivo == "" || len(in.Motivo) > 500 {
		return nil, invalid()
	}
	aid, err := security.NewID()
	if err != nil {
		return nil, err
	}
	return s.repo.ChangeState(ctx, id, StateChange{StateInput: in, ID: cid, AuditoriaID: aid})
}
