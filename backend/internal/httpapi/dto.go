package httpapi

import "encoding/json"

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}
type passwordChangeRequest struct {
	Actual string `json:"password_actual"`
	Nueva  string `json:"password_nueva"`
}
type passwordResetRequest struct {
	Password string `json:"password"`
}
type memberRequest struct {
	Email    string  `json:"email"`
	Nombre   *string `json:"nombre,omitempty"`
	Password *string `json:"password,omitempty"`
	Rol      string  `json:"rol"`
}
type memberPatch struct {
	Rol    *string `json:"rol"`
	Activo *bool   `json:"activo"`
}
type branchRequest struct {
	Nombre      string  `json:"nombre"`
	Direccion   *string `json:"direccion"`
	ZonaHoraria string  `json:"zona_horaria"`
	Corte       string  `json:"corte_dia_operativo"`
}
type branchPatch struct {
	Nombre      *string         `json:"nombre"`
	Direccion   json.RawMessage `json:"direccion"`
	ZonaHoraria *string         `json:"zona_horaria"`
	Corte       *string         `json:"corte_dia_operativo"`
	Activo      *bool           `json:"activo"`
}
type tradePatch struct {
	Nombre      *string         `json:"nombre"`
	RazonSocial json.RawMessage `json:"razon_social"`
	CUIT        json.RawMessage `json:"cuit"`
}
