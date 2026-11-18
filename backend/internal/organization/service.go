// Package organization owns commerce, branch and membership use cases.
package organization

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/security"
)

type Passwords interface {
	Hash(context.Context, string) (string, error)
}
type Service struct {
	transactions Transactions
	passwords    Passwords
}

func New(transactions Transactions, passwords Passwords) *Service {
	return &Service{transactions: transactions, passwords: passwords}
}

// Operation is a request-scoped service bound to one authorized transaction.
// Do not retain it or call it after Within returns.
type Operation struct {
	repo      Repository
	scope     Scope
	passwords Passwords
}

// Within authorizes before invoking fn so HTTP can decode bodies only after access
// checks. The callback executes use cases inside the same RLS transaction.
func (s *Service) Within(ctx context.Context, userID, commerceID string, owner bool, fn func(*Operation) error) error {
	if !security.ValidID(userID) {
		return invalid("UUID inválido")
	}
	if commerceID != "" && !security.ValidID(commerceID) {
		return invalid("comercio_id inválido")
	}
	return s.transactions.Within(ctx, strings.ToLower(userID), commerceID, func(repo Repository) error {
		sc := Scope{UserID: userID, CommerceID: commerceID}
		if commerceID != "" {
			actor, err := repo.Actor(ctx, ActorParams{ComercioID: commerceID, UsuarioID: userID})
			var ae *apperror.Error
			if errors.As(err, &ae) && ae.Kind == apperror.NotFound {
				return denied()
			}
			if err != nil {
				return err
			}
			if owner && actor.Rol != "propietario" {
				return denied()
			}
			sc.Actor = actor
		}
		return fn(&Operation{repo: repo, scope: sc, passwords: s.passwords})
	})
}

func invalid(message string) error { return apperror.New(apperror.Invalid, message) }
func denied() error                { return apperror.Forbidden() }
func optional(change TextChange, current *string) *string {
	if !change.Set {
		return current
	}
	return trimOptional(change.Value)
}
func trimOptional(p *string) *string {
	if p == nil {
		return nil
	}
	v := strings.TrimSpace(*p)
	return &v
}
func raw(data []byte) json.RawMessage { return json.RawMessage(data) }

func audit(ctx context.Context, q Repository, sc Scope, action, entity, id, branch string, before, after []byte) error {
	aid, err := security.NewID()
	if err != nil {
		return err
	}
	return q.Audit(ctx, AuditParams{ID: aid, ComercioID: sc.CommerceID, SucursalID: branch, ActorID: sc.Actor.ID, Accion: action, Entidad: entity, EntidadID: id, Antes: before, Despues: after})
}

func (o *Operation) ListComercios(ctx context.Context) (json.RawMessage, error) {
	data, err := o.repo.ListComercios(ctx)
	return raw(data), err
}
func (o *Operation) Comercio(ctx context.Context) (json.RawMessage, error) {
	data, err := o.repo.GetComercio(ctx, o.scope.CommerceID)
	return raw(data), err
}
func (o *Operation) Sucursales(ctx context.Context) (json.RawMessage, error) {
	data, err := o.repo.ListSucursales(ctx, o.scope.CommerceID)
	return raw(data), err
}
func (o *Operation) Miembros(ctx context.Context) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	data, err := o.repo.ListMiembros(ctx, o.scope.CommerceID)
	return raw(data), err
}

func (o *Operation) PaymentMethods(ctx context.Context) (json.RawMessage, error) {
	if o.scope.CommerceID == "" {
		return nil, denied()
	}
	data, err := o.repo.PaymentMethods(ctx, o.scope.CommerceID)
	return raw(data), err
}

func (o *Operation) CreatePaymentMethod(ctx context.Context, id, name, class string) (json.RawMessage, error) {
	if err := o.requireFinancialManager(); err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	if !security.ValidID(id) || len(name) < 1 || len(name) > 80 || class != "efectivo" && class != "otro" {
		return nil, invalid("Medio de pago inválido")
	}
	data, err := o.repo.CreatePaymentMethod(ctx, o.scope.CommerceID, id, name, class)
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, o.repo, o.scope, "medio_pago.crear", "medio_pago", id, "", nil, data); err != nil {
		return nil, err
	}
	return raw(data), nil
}

func (o *Operation) UpdatePaymentMethod(ctx context.Context, id string, name *string, active *bool, version int64) (json.RawMessage, error) {
	if err := o.requireFinancialManager(); err != nil {
		return nil, err
	}
	if !security.ValidID(id) || version < 1 || name == nil && active == nil {
		return nil, invalid("Medio de pago o versión inválidos")
	}
	if name != nil {
		v := strings.TrimSpace(*name)
		if len(v) < 1 || len(v) > 80 {
			return nil, invalid("Nombre de medio inválido")
		}
		name = &v
	}
	before, err := o.repo.GetPaymentMethod(ctx, o.scope.CommerceID, id)
	if err != nil {
		return nil, err
	}
	data, err := o.repo.UpdatePaymentMethod(ctx, o.scope.CommerceID, id, name, active, version)
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, o.repo, o.scope, "medio_pago.actualizar", "medio_pago", id, "", before, data); err != nil {
		return nil, err
	}
	return raw(data), nil
}

func (o *Operation) requireFinancialManager() error {
	if o.scope.CommerceID == "" || o.scope.Actor.Rol != "propietario" && o.scope.Actor.Rol != "encargado" {
		return denied()
	}
	return nil
}

func (o *Operation) requireOwner() error {
	if o.scope.CommerceID == "" || o.scope.Actor.Rol != "propietario" {
		return denied()
	}
	return nil
}
