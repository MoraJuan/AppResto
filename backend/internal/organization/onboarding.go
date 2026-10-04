package organization

import (
	"app-resto/backend/internal/security"
	"errors"
	"regexp"
	"strings"
)

type OnboardingInput struct {
	Comercio    string `json:"comercio"`
	Slug        string `json:"slug"`
	Sucursal    string `json:"sucursal"`
	Nombre      string `json:"nombre"`
	Email       string `json:"email"`
	Moneda      string `json:"moneda"`
	ZonaHoraria string `json:"zona_horaria"`
	Corte       string `json:"corte"`
}

func NormalizeOnboarding(in OnboardingInput) (OnboardingInput, error) {
	in.Comercio = strings.TrimSpace(in.Comercio)
	in.Sucursal = strings.TrimSpace(in.Sucursal)
	in.Nombre = strings.TrimSpace(in.Nombre)
	email, err := security.Email(in.Email)
	if err != nil {
		return in, errors.New("email inválido")
	}
	if in.Moneda == "" {
		in.Moneda = "ARS"
	}
	if in.ZonaHoraria == "" {
		in.ZonaHoraria = "America/Argentina/Buenos_Aires"
	}
	if in.Corte == "" {
		in.Corte = "00:00"
	}
	_, err = security.Clock(in.Corte)
	if err != nil || !security.Name(in.Comercio) || !security.Name(in.Sucursal) || !security.Zone(in.ZonaHoraria) || len(in.Slug) > 80 || !regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`).MatchString(in.Slug) || !regexp.MustCompile(`^[A-Z]{3}$`).MatchString(in.Moneda) {
		return in, errors.New("datos de alta inválidos")
	}
	in.Email = email
	return in, nil
}
