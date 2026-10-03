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

func (o *Operation) requireOwner() error {
	if o.scope.CommerceID == "" || o.scope.Actor.Rol != "propietario" {
		return denied()
	}
	return nil
}
