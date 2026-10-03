package organization

// TextChange distinguishes an omitted field from explicitly clearing it.
type TextChange struct {
	Set   bool
	Value *string
}
type Scope struct {
	UserID, CommerceID string
	Actor              Actor
}
type Actor struct{ ID, Rol string }
type ResolvedUser struct {
	ID     string `json:"id"`
	Estado string `json:"estado"`
}
type Comercio struct {
	ID          string  `json:"id"`
	Nombre      string  `json:"nombre"`
	Slug        string  `json:"slug"`
	RazonSocial *string `json:"razon_social"`
	CUIT        *string `json:"cuit"`
	Moneda      string  `json:"moneda"`
	Estado      string  `json:"estado"`
}
type Sucursal struct {
	ID          string  `json:"id"`
	ComercioID  string  `json:"comercio_id"`
	Nombre      string  `json:"nombre"`
	Direccion   *string `json:"direccion"`
	ZonaHoraria string  `json:"zona_horaria"`
	Corte       string  `json:"corte_dia_operativo"`
	Activo      bool    `json:"activo"`
}
type Miembro struct {
	ID         string `json:"id"`
	ComercioID string `json:"comercio_id"`
	UsuarioID  string `json:"usuario_id"`
	Rol        string `json:"rol"`
	Activo     bool   `json:"activo"`
}
type CreateMember struct {
	Email    string
	Nombre   *string
	Password *string
	Rol      string
}
type PatchMember struct {
	Rol    *string
	Activo *bool
}
type CreateBranch struct {
	Nombre      string
	Direccion   *string
	ZonaHoraria string
	Corte       string
}
type PatchBranch struct {
	Nombre      *string
	Direccion   TextChange
	ZonaHoraria *string
	Corte       *string
	Activo      *bool
}
type PatchCommerce struct {
	Nombre      *string
	RazonSocial TextChange
	CUIT        TextChange
}

func employeeRole(s string) bool {
	return s == "encargado" || s == "cajero" || s == "mozo" || s == "cocina"
}
