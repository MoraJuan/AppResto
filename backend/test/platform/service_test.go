package platform_test

import . "app-resto/backend/internal/platform"

import (
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
	"errors"
	"testing"
)

type fakeRepo struct {
	calls   int
	action  string
	payload any
	err     error
}

func (r *fakeRepo) Execute(_ context.Context, _ Identity, action string, payload any) (json.RawMessage, error) {
	r.calls++
	r.action = action
	r.payload = payload
	return json.RawMessage(`{}`), r.err
}

type fakePasswords struct {
	calls int
	err   error
}

func (p *fakePasswords) Hash(context.Context, string) (string, error) {
	p.calls++
	return "hashed", p.err
}
func TestValidationsDoNotReachPersistence(t *testing.T) {
	r := &fakeRepo{}
	s := New(r, &fakePasswords{})
	ctx := context.Background()
	id := Identity{}
	cases := []func() error{func() error { _, e := s.List(ctx, id, ListInput{Limite: 101}); return e }, func() error { _, e := s.Detail(ctx, id, "bad"); return e }, func() error { _, e := s.ChangeState(ctx, id, "bad", StateInput{}); return e }, func() error { _, e := s.Create(ctx, id, CreateInput{Modo: "nuevo"}); return e }}
	for _, run := range cases {
		if run() == nil {
			t.Fatal("accepted invalid input")
		}
	}
	if r.calls != 0 {
		t.Fatal("persistence reached")
	}
}
func TestExistingIdentityDoesNotHashOrChangeCredentials(t *testing.T) {
	r := &fakeRepo{}
	p := &fakePasswords{}
	s := New(r, p)
	in := CreateInput{Comercio: "Trade", Slug: "trade", Sucursal: "Main", Email: " EXISTING@EXAMPLE.COM ", Modo: "existente"}
	if _, err := s.Create(context.Background(), Identity{}, in); err != nil {
		t.Fatal(err)
	}
	if p.calls != 0 {
		t.Fatal("hashed existing user")
	}
	payload := r.payload.(NewCommerce)
	if payload.Email != "existing@example.com" || payload.Moneda != "ARS" {
		t.Fatal("defaults missing")
	}
	in.Password = "test-password-12345"
	if _, err := s.Create(context.Background(), Identity{}, in); err == nil {
		t.Fatal("allowed credentials for existing user")
	}
}
func TestCreateAndPersistenceFailures(t *testing.T) {
	failure := errors.New("database unavailable")
	r := &fakeRepo{err: failure}
	p := &fakePasswords{}
	s := New(r, p)
	in := CreateInput{Comercio: "Trade", Slug: "trade", Sucursal: "Main", Email: "owner@example.com", Nombre: "Owner", Modo: "nuevo", Password: "test-password-12345"}
	_, err := s.Create(context.Background(), Identity{}, in)
	if !errors.Is(err, failure) {
		t.Fatal("lost persistence failure")
	}
	data, _ := json.Marshal(r.payload)
	var payload map[string]any
	_ = json.Unmarshal(data, &payload)
	if payload["password"] != nil || payload["password_hash"] != "hashed" {
		t.Fatal("plaintext passed to persistence")
	}
	p.err = failure
	r.calls = 0
	_, err = s.Create(context.Background(), Identity{}, in)
	if !errors.Is(err, failure) || r.calls != 0 {
		t.Fatal("hash failure ignored")
	}
}
func TestStateReasonAndExpectedState(t *testing.T) {
	r := &fakeRepo{}
	s := New(r, &fakePasswords{})
	cid, _ := security.NewID()
	in := StateInput{Estado: "inactivo", EstadoEsperado: "activo", Motivo: "   "}
	if _, err := s.ChangeState(context.Background(), Identity{}, cid, in); err == nil {
		t.Fatal("empty reason accepted")
	}
	in.Motivo = " manual suspension "
	if _, err := s.ChangeState(context.Background(), Identity{}, cid, in); err != nil {
		t.Fatal(err)
	}
	if r.payload.(StateChange).EstadoEsperado != "activo" {
		t.Fatal("expected state lost")
	}
}

func (r *fakeRepo) List(ctx context.Context, id Identity, in ListInput) (json.RawMessage, error) {
	return r.Execute(ctx, id, "listar", in)
}
func (r *fakeRepo) Detail(ctx context.Context, id Identity, cid string) (json.RawMessage, error) {
	return r.Execute(ctx, id, "detalle", cid)
}
func (r *fakeRepo) Create(ctx context.Context, id Identity, in NewCommerce) (json.RawMessage, error) {
	return r.Execute(ctx, id, "crear", in)
}
func (r *fakeRepo) ChangeState(ctx context.Context, id Identity, in StateChange) (json.RawMessage, error) {
	return r.Execute(ctx, id, "estado", in)
}
