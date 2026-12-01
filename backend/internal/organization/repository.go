package organization

import "context"

type ActorParams struct {
	ComercioID string
	UsuarioID  string
}
type AuditParams struct {
	ID         string
	ComercioID string
	SucursalID string
	ActorID    string
	Accion     string
	Entidad    string
	EntidadID  string
	Antes      []byte
	Despues    []byte
}
type CreateMiembroParams struct {
	ID         string
	ComercioID string
	UsuarioID  string
	Rol        string
}
type CreateSucursalParams struct {
	ID                string
	ComercioID        string
	Nombre            string
	Direccion         *string
	ZonaHoraria       string
	CorteDiaOperativo string
}
type GetMiembroParams struct {
	ComercioID string
	ID         string
}
type GetSucursalParams struct {
	ComercioID string
	ID         string
}
type ResolveUsuarioParams struct {
	ID           string
	Nombre       *string
	Email        string
	PasswordHash *string
}
type UpdateComercioParams struct {
	Nombre      string
	RazonSocial *string
	Cuit        *string
	ID          string
}
type UpdateMiembroParams struct {
	Rol        string
	Activo     bool
	ComercioID string
	ID         string
}
type UpdateSucursalParams struct {
	Nombre            string
	Direccion         *string
	ZonaHoraria       string
	CorteDiaOperativo string
	Activo            bool
	ComercioID        string
	ID                string
}
type AuthorizationRepository interface {
	Actor(context.Context, ActorParams) (Actor, error)
}
type AuditRepository interface {
	Audit(context.Context, AuditParams) error
}
type CommerceRepository interface {
	UpdateComercio(context.Context, UpdateComercioParams) ([]byte, error)
	GetComercio(context.Context, string) ([]byte, error)
	LockComercio(context.Context, string) ([]byte, error)
	ListComercios(context.Context) ([]byte, error)
}
type BranchRepository interface {
	CreateSucursal(context.Context, CreateSucursalParams) ([]byte, error)
	GetSucursal(context.Context, GetSucursalParams) ([]byte, error)
	UpdateSucursal(context.Context, UpdateSucursalParams) ([]byte, error)
	ListSucursales(context.Context, string) ([]byte, error)
}
type MemberRepository interface {
	CreateMiembro(context.Context, CreateMiembroParams) ([]byte, error)
	GetMiembro(context.Context, GetMiembroParams) ([]byte, error)
	ResolveUsuario(context.Context, ResolveUsuarioParams) ([]byte, error)
	UpdateMiembro(context.Context, UpdateMiembroParams) ([]byte, error)
	ListMiembros(context.Context, string) ([]byte, error)
	// ResetMiembroPassword sets a temporary password for the member's user,
	// forces a change on next login and revokes all of that user's sessions.
	// It returns nil data when the member does not belong to the commerce.
	ResetMiembroPassword(ctx context.Context, memberID, passwordHash string) ([]byte, error)
}

// Repository composes capabilities sharing one transaction. Mutation results
// carry the complete JSON record for exact HTTP compatibility and audit snapshots.
type Repository interface {
	AuthorizationRepository
	AuditRepository
	CommerceRepository
	BranchRepository
	MemberRepository
	PaymentMethodRepository
}

type PaymentMethodRepository interface {
	PaymentMethods(context.Context, string) ([]byte, error)
	GetPaymentMethod(context.Context, string, string) ([]byte, error)
	CreatePaymentMethod(context.Context, string, string, string, string) ([]byte, error)
	UpdatePaymentMethod(context.Context, string, string, *string, *bool, int64) ([]byte, error)
}
type Transactions interface {
	Within(context.Context, string, string, func(Repository) error) error
}
