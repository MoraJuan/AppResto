package organization_test

import . "app-resto/backend/internal/organization"

import (
	"context"
	"errors"
	"testing"

	"app-resto/backend/internal/apperror"
)

const testID = "01900000-0000-7000-8000-000000000001"
const commerceID = "01900000-0000-7000-8000-000000000002"

type repoStub struct {
	Repository
	actor                          Actor
	actorErr, resolveErr, auditErr error
	resolved, branch, member       []byte
	resolveInput                   ResolveUsuarioParams
	branchInput                    CreateSucursalParams
	updateInput                    UpdateSucursalParams
	audits                         []AuditParams
	writes                         int
	reset                          []byte
	resetErr                       error
	resetInput                     [2]string
}

func (r *repoStub) Actor(context.Context, ActorParams) (Actor, error) { return r.actor, r.actorErr }
func (r *repoStub) ResolveUsuario(ctx context.Context, in ResolveUsuarioParams) ([]byte, error) {
	r.resolveInput = in
	return r.resolved, r.resolveErr
}
func (r *repoStub) CreateMiembro(context.Context, CreateMiembroParams) ([]byte, error) {
	r.writes++
	return []byte(`{"id":"member"}`), nil
}
func (r *repoStub) GetMiembro(context.Context, GetMiembroParams) ([]byte, error) {
	return r.member, nil
}
func (r *repoStub) CreateSucursal(ctx context.Context, in CreateSucursalParams) ([]byte, error) {
	r.writes++
	r.branchInput = in
	return []byte(`{"id":"branch"}`), nil
}
func (r *repoStub) GetSucursal(context.Context, GetSucursalParams) ([]byte, error) {
	return r.branch, nil
}
func (r *repoStub) UpdateSucursal(ctx context.Context, in UpdateSucursalParams) ([]byte, error) {
	r.writes++
	r.updateInput = in
	return []byte(`{"id":"branch"}`), nil
}
func (r *repoStub) ResetMiembroPassword(ctx context.Context, id, hash string) ([]byte, error) {
	r.writes++
	r.resetInput = [2]string{id, hash}
	return r.reset, r.resetErr
}
func (r *repoStub) Audit(ctx context.Context, in AuditParams) error {
	r.audits = append(r.audits, in)
	return r.auditErr
}

type transactionStub struct {
	repo           *repoStub
	user, commerce string
	committed      bool
}

func (tx *transactionStub) Within(ctx context.Context, user, commerce string, fn func(Repository) error) error {
	tx.user, tx.commerce = user, commerce
	err := fn(tx.repo)
	tx.committed = err == nil
	return err
}

type hasherStub struct{ calls int }

func (h *hasherStub) Hash(context.Context, string) (string, error) { h.calls++; return "hashed", nil }
func expectKind(t *testing.T, err error, want apperror.Kind) {
	t.Helper()
	var ae *apperror.Error
	if !errors.As(err, &ae) || ae.Kind != want {
		t.Fatalf("error=%v want=%s", err, want)
	}
}
func ownerService(repo *repoStub) (*Service, *transactionStub, *hasherStub) {
	repo.actor = Actor{ID: testID, Rol: "propietario"}
	tx := &transactionStub{repo: repo}
	h := &hasherStub{}
	return New(tx, h), tx, h
}

func TestAuthorizationRunsBeforeCallback(t *testing.T) {
	for _, tc := range []struct {
		name, role string
		err        error
	}{
		{"employee", "mozo", nil},
		{"missing membership", "", apperror.New(apperror.NotFound, "missing")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := &repoStub{actor: Actor{Rol: tc.role}, actorErr: tc.err}
			tx := &transactionStub{repo: r}
			s := New(tx, &hasherStub{})
			called := false
			err := s.Within(context.Background(), testID, commerceID, true, func(*Operation) error { called = true; return nil })
			expectKind(t, err, apperror.Denied)
			if called || tx.committed {
				t.Fatal("unauthorized callback/commit")
			}
		})
	}
}
func TestWritesEnforceOwnerEvenWithoutTransportGuard(t *testing.T) {
	r := &repoStub{actor: Actor{ID: testID, Rol: "mozo"}}
	s := New(&transactionStub{repo: r}, &hasherStub{})
	err := s.Within(context.Background(), testID, commerceID, false, func(o *Operation) error {
		_, err := o.CreateSucursal(context.Background(), CreateBranch{Nombre: "Principal"})
		return err
	})
	expectKind(t, err, apperror.Denied)
	if r.writes != 0 {
		t.Fatal("employee wrote organization data")
	}
}
func TestBranchDefaultsAndAuditFailure(t *testing.T) {
	r := &repoStub{}
	s, tx, _ := ownerService(r)
	err := s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
		_, err := o.CreateSucursal(context.Background(), CreateBranch{Nombre: " Principal "})
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if !tx.committed || tx.user != testID || tx.commerce != commerceID || r.branchInput.Nombre != "Principal" || r.branchInput.ZonaHoraria != "America/Argentina/Buenos_Aires" || r.branchInput.CorteDiaOperativo != "00:00" {
		t.Fatal("incorrect transaction/defaults")
	}
	if len(r.audits) != 1 || r.audits[0].ActorID != testID || r.audits[0].SucursalID != r.branchInput.ID {
		t.Fatal("incorrect audit scope")
	}
	sentinel := errors.New("audit failed")
	r.auditErr = sentinel
	err = s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
		_, err := o.CreateSucursal(context.Background(), CreateBranch{Nombre: "Other"})
		return err
	})
	if !errors.Is(err, sentinel) || tx.committed {
		t.Fatal("audit failure must abort transaction")
	}
}
func TestBranchPatchPreservesOmittedAndClearsExplicitNull(t *testing.T) {
	for _, clear := range []bool{false, true} {
		t.Run(map[bool]string{false: "omitted", true: "null"}[clear], func(t *testing.T) {
			r := &repoStub{branch: []byte(`{"nombre":"Principal","direccion":"Calle","zona_horaria":"UTC","corte_dia_operativo":"00:00","activo":true}`)}
			s, _, _ := ownerService(r)
			name := "New"
			err := s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
				_, err := o.PatchSucursal(context.Background(), testID, PatchBranch{Nombre: &name, Direccion: TextChange{Set: clear}})
				return err
			})
			if err != nil {
				t.Fatal(err)
			}
			if (r.updateInput.Direccion == nil) != clear {
				t.Fatal("incorrect optional field semantics")
			}
		})
	}
}
func TestExistingUserDoesNotHashAndConflictPropagates(t *testing.T) {
	r := &repoStub{resolved: []byte(`{"id":"` + testID + `","estado":"activo"}`)}
	s, tx, h := ownerService(r)
	err := s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
		_, err := o.CreateMiembro(context.Background(), CreateMember{Email: " USER@Example.com ", Rol: "mozo"})
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if h.calls != 0 || r.resolveInput.Email != "user@example.com" || r.resolveInput.PasswordHash != nil || !tx.committed {
		t.Fatal("existing user identity changed")
	}
	r.resolveErr = apperror.New(apperror.Conflict, "existing identity")
	name, password := "Name", "test-password-12345"
	err = s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
		_, err := o.CreateMiembro(context.Background(), CreateMember{Email: "user@example.com", Rol: "mozo", Nombre: &name, Password: &password})
		return err
	})
	expectKind(t, err, apperror.Conflict)
	if tx.committed || r.writes != 1 || h.calls != 1 {
		t.Fatal("conflicting identity must not create membership")
	}
}
func TestOwnerAndInvalidMemberInputsAreProtected(t *testing.T) {
	r := &repoStub{member: []byte(`{"rol":"propietario"}`)}
	s, _, _ := ownerService(r)
	active := false
	err := s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
		_, err := o.PatchMiembro(context.Background(), testID, PatchMember{Activo: &active})
		return err
	})
	expectKind(t, err, apperror.Denied)
	for _, in := range []CreateMember{{Email: "bad", Rol: "mozo"}, {Email: "user@example.com", Rol: "propietario"}, {Email: "user@example.com", Rol: "mozo", Nombre: func() *string { v := "Name"; return &v }()}} {
		err = s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error { _, err := o.CreateMiembro(context.Background(), in); return err })
		expectKind(t, err, apperror.Invalid)
	}
	if r.writes != 0 {
		t.Fatal("invalid request wrote data")
	}
}
func TestOwnerResetsEmployeePasswordWithAudit(t *testing.T) {
	r := &repoStub{reset: []byte(`{"id":"` + testID + `","rol":"mozo"}`)}
	s, tx, h := ownerService(r)
	err := s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
		_, err := o.ResetMiembroPassword(context.Background(), testID, "temporary-password-1")
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if !tx.committed || h.calls != 1 || r.resetInput != [2]string{testID, "hashed"} {
		t.Fatal("reset must store only the hash")
	}
	if len(r.audits) != 1 || r.audits[0].Accion != "miembro.restablecer_password" || r.audits[0].EntidadID != testID || r.audits[0].Antes != nil {
		t.Fatalf("incorrect audit: %+v", r.audits)
	}
}
func TestPasswordResetRejectsEmployeesWeakPasswordsAndSharedIdentities(t *testing.T) {
	employee := &repoStub{actor: Actor{ID: testID, Rol: "encargado"}}
	h := &hasherStub{}
	err := New(&transactionStub{repo: employee}, h).Within(context.Background(), testID, commerceID, false, func(o *Operation) error {
		_, err := o.ResetMiembroPassword(context.Background(), testID, "temporary-password-1")
		return err
	})
	expectKind(t, err, apperror.Denied)
	if employee.writes != 0 || h.calls != 0 {
		t.Fatal("employee reset a password")
	}
	for _, tc := range []struct {
		name, id, password string
		data               []byte
		err                error
		want               apperror.Kind
	}{
		{"weak password", testID, "short", nil, nil, apperror.Invalid},
		{"invalid member", "member", "temporary-password-1", nil, nil, apperror.Invalid},
		{"other commerce", testID, "temporary-password-1", nil, nil, apperror.NotFound},
		{"shared identity", testID, "temporary-password-1", nil, apperror.Forbidden(), apperror.Denied},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := &repoStub{reset: tc.data, resetErr: tc.err}
			s, tx, _ := ownerService(r)
			err := s.Within(context.Background(), testID, commerceID, true, func(o *Operation) error {
				_, err := o.ResetMiembroPassword(context.Background(), tc.id, tc.password)
				return err
			})
			expectKind(t, err, tc.want)
			if tx.committed || len(r.audits) != 0 {
				t.Fatal("failed reset must not commit or audit")
			}
		})
	}
}
