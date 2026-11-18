// Package catalog owns the shared commerce catalog and branch offers.
package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"regexp"
	"strings"
	"unicode/utf8"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/organization"
	"app-resto/backend/internal/security"
)

type Category struct {
	ID     string `json:"id"`
	ParentID *string `json:"categoria_padre_id"`
	Nombre string `json:"nombre"`
	Orden  int    `json:"orden"`
	Activo bool   `json:"activo"`
}
type Product struct {
	ID          string    `json:"id"`
	CategoriaID string    `json:"categoria_id"`
	Nombre      string    `json:"nombre"`
	Descripcion *string   `json:"descripcion"`
	Tipo        string    `json:"tipo"`
	Activo      bool      `json:"activo"`
	Variantes   []Variant `json:"variantes,omitempty"`
}
type Variant struct {
	ID         string  `json:"id"`
	ProductoID string  `json:"producto_id"`
	Nombre     string  `json:"nombre"`
	SKU        *string `json:"sku"`
	Unidad     string  `json:"unidad"`
	Activo     bool    `json:"activo"`
}
type Offer struct {
	Precio     string `json:"precio"`
	Disponible bool   `json:"disponible"`
}
type ComboComponent struct {
	VariantID string `json:"variante_id"`
	Quantity string `json:"cantidad"`
}
type KitchenSector struct { ID string `json:"id"`; Nombre string `json:"nombre"`; Activo bool `json:"activo"`; Version int64 `json:"version"` }
type Repository interface {
	Actor(context.Context, organization.ActorParams) (organization.Actor, error)
	Audit(context.Context, organization.AuditParams) error
	Serialize(context.Context, string) error
	Branch(context.Context, string, string) (json.RawMessage, error)
	Categories(context.Context, string) (json.RawMessage, error)
	Products(context.Context, string) (json.RawMessage, error)
	ProductsForBranch(context.Context, string, string, string) (json.RawMessage, error)
	ModifierGroups(context.Context, string, string) (json.RawMessage, error)
	KitchenSectors(context.Context, string, string) (json.RawMessage, error)
	CreateKitchenSector(context.Context, string, string, string, string, bool) (json.RawMessage, error)
	UpdateKitchenSector(context.Context, string, string, string, *string, *bool, int64) (json.RawMessage, error)
	Offers(context.Context, string, string) (json.RawMessage, error)
	Category(context.Context, string, string) (json.RawMessage, error)
	Product(context.Context, string, string) (json.RawMessage, error)
	Variant(context.Context, string, string) (json.RawMessage, error)
	CreateCategory(context.Context, string, string, []byte) (json.RawMessage, error)
	UpdateCategory(context.Context, string, string, []byte) (json.RawMessage, error)
	CreateProduct(context.Context, string, string, []byte) (json.RawMessage, error)
	UpdateProduct(context.Context, string, string, []byte) (json.RawMessage, error)
	CreateVariant(context.Context, string, string, []byte) (json.RawMessage, error)
	UpdateVariant(context.Context, string, string, []byte) (json.RawMessage, error)
	GetOffer(context.Context, string, string, string) (json.RawMessage, error)
	SaveOffer(context.Context, string, string, string, string, Offer) (json.RawMessage, error)
	SetFavorite(context.Context, string, string, string, string, bool) (json.RawMessage, error)
	SaveComboComponents(context.Context, string, string, string, int64, []byte) (json.RawMessage, error)
	SetProductSector(context.Context, string, string, string, *string, int64) (json.RawMessage, error)
}
type Transactions interface {
	Within(context.Context, string, string, func(Repository) error) error
}
type Service struct{ tx Transactions }

func New(tx Transactions) *Service { return &Service{tx: tx} }

type Operation struct {
	repo     Repository
	comercio string
	branch   string
	actor    organization.Actor
}

func (s *Service) Within(ctx context.Context, user, commerce, branch string, write bool, fn func(*Operation) error) error {
	for _, id := range []string{user, commerce} {
		if !security.ValidID(id) {
			return invalid("Identificador inválido")
		}
	}
	if branch != "" && !security.ValidID(branch) {
		return invalid("Sucursal inválida")
	}
	user, commerce, branch = strings.ToLower(user), strings.ToLower(commerce), strings.ToLower(branch)
	return s.tx.Within(ctx, user, commerce, func(repo Repository) error {
		actor, err := repo.Actor(ctx, organization.ActorParams{ComercioID: commerce, UsuarioID: user})
		if err != nil {
			var ae *apperror.Error
			if errors.As(err, &ae) && ae.Kind == apperror.NotFound {
				return apperror.Forbidden()
			}
			return err
		}
		if write && actor.Rol != "propietario" && actor.Rol != "encargado" {
			return apperror.Forbidden()
		}
		if write {
			if err := repo.Serialize(ctx, commerce); err != nil {
				return err
			}
		}
		if branch != "" {
			if _, err := repo.Branch(ctx, commerce, branch); err != nil {
				return err
			}
		}
		return fn(&Operation{repo: repo, comercio: commerce, branch: branch, actor: actor})
	})
}
func invalid(s string) error { return apperror.New(apperror.Invalid, s) }
func text(s string, max int) bool {
	return utf8.RuneCountInString(s) > 0 && utf8.RuneCountInString(s) <= max
}
func optional(p *string, max int) bool {
	if p == nil {
		return true
	}
	*p = strings.TrimSpace(*p)
	return utf8.RuneCountInString(*p) <= max
}
func (o *Operation) Categories(ctx context.Context) (json.RawMessage, error) {
	return o.repo.Categories(ctx, o.comercio)
}
func (o *Operation) Products(ctx context.Context) (json.RawMessage, error) {
	return o.repo.Products(ctx, o.comercio)
}
func (o *Operation) ProductsForBranch(ctx context.Context) (json.RawMessage, error) {
	return o.repo.ProductsForBranch(ctx, o.comercio, o.branch, o.actor.ID)
}
func (o *Operation) ModifierGroups(ctx context.Context) (json.RawMessage, error) {
	return o.repo.ModifierGroups(ctx, o.comercio, o.branch)
}
func (o *Operation) KitchenSectors(ctx context.Context) (json.RawMessage, error) {
	return o.repo.KitchenSectors(ctx,o.comercio,o.branch)
}
func (o *Operation) CreateKitchenSector(ctx context.Context, name string, active bool) (json.RawMessage,error) {
	name=strings.TrimSpace(name); if !text(name,80) || o.branch=="" { return nil,invalid("Nombre o sucursal de sector invÃ¡lidos") }
	id,err:=security.NewID(); if err!=nil{return nil,err}
	after,err:=o.repo.CreateKitchenSector(ctx,o.comercio,o.branch,id,name,active); if err!=nil{return nil,err}
	return after,o.audit(ctx,"sector_cocina",id,o.branch,nil,after)
}
func (o *Operation) UpdateKitchenSector(ctx context.Context, id string, name *string, active *bool, version int64) (json.RawMessage,error) {
	if !security.ValidID(id)||version<1||name==nil&&active==nil{return nil,invalid("Sector o versiÃ³n invÃ¡lidos")}
	if name!=nil{*name=strings.TrimSpace(*name);if !text(*name,80){return nil,invalid("Nombre de sector invÃ¡lido")}}
	after,err:=o.repo.UpdateKitchenSector(ctx,o.comercio,o.branch,id,name,active,version);if err!=nil{return nil,err}
	return after,o.audit(ctx,"sector_cocina",id,o.branch,nil,after)
}
func (o *Operation) SetFavorite(ctx context.Context, product string, favorite bool) (json.RawMessage, error) {
	if !security.ValidID(product) || o.branch == "" {
		return nil, invalid("Producto o sucursal inválidos")
	}
	result, err := o.repo.SetFavorite(ctx, o.comercio, o.branch, o.actor.ID, product, favorite)
	if err != nil { return nil, err }
	return result, o.audit(ctx, "favorito_producto", product, o.branch, nil, result)
}
func (o *Operation) SaveComboComponents(ctx context.Context, product string, version int64, components []ComboComponent) (json.RawMessage, error) {
	if !security.ValidID(product) || version < 0 || len(components) == 0 || len(components) > 100 {
		return nil, invalid("Componentes de combo o versión inválidos")
	}
	seen := map[string]bool{}
	for _, component := range components {
		quantity, ok := new(big.Rat).SetString(component.Quantity)
		if !security.ValidID(component.VariantID) || seen[component.VariantID] || !regexp.MustCompile(`^[0-9]+(?:\.[0-9]{1,6})?$`).MatchString(component.Quantity) || !ok || quantity.Sign() <= 0 {
			return nil, invalid("Variante, repetición o cantidad de componente inválida")
		}
		seen[component.VariantID] = true
	}
	data, err := json.Marshal(components)
	if err != nil { return nil, err }
	result, err := o.repo.SaveComboComponents(ctx, o.comercio, o.branch, product, version, data)
	if err != nil { return nil, err }
	return result, o.audit(ctx, "producto_combo", product, o.branch, nil, result)
}
func (o *Operation) SetProductSector(ctx context.Context, product string, sector *string, version int64) (json.RawMessage, error) {
	if !security.ValidID(product) || version < 0 || sector != nil && !security.ValidID(*sector) {
		return nil, invalid("Producto, sector o versión inválidos")
	}
	result, err := o.repo.SetProductSector(ctx, o.comercio, o.branch, product, sector, version)
	if err != nil { return nil, err }
	return result, o.audit(ctx, "producto_sector_cocina", product, o.branch, nil, result)
}
func (o *Operation) Branch(ctx context.Context, id string) (json.RawMessage, error) {
	return o.repo.Branch(ctx, o.comercio, id)
}
func (o *Operation) Offers(ctx context.Context, id string) (json.RawMessage, error) {
	return o.repo.Offers(ctx, o.comercio, id)
}
func (o *Operation) audit(ctx context.Context, entity, id, branch string, before, after []byte) error {
	aid, err := security.NewID()
	if err != nil {
		return err
	}
	action := "actualizar"
	if before == nil || string(before) == "null" {
		action = "crear"
	}
	return o.repo.Audit(ctx, organization.AuditParams{ID: aid, ComercioID: o.comercio, SucursalID: branch, ActorID: o.actor.ID, Accion: action, Entidad: entity, EntidadID: id, Antes: before, Despues: after})
}
func (o *Operation) SaveCategory(ctx context.Context, id string, patch map[string]json.RawMessage) (json.RawMessage, error) {
	var c Category
	c.Activo = true
	var before json.RawMessage
	var err error
	if id != "" {
		before, err = o.repo.Category(ctx, o.comercio, id)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(before, &c); err != nil {
			return nil, err
		}
	}
	if err = merge(patch, &c, []string{"nombre", "orden", "activo", "categoria_padre_id"}, []string{"categoria_padre_id"}); err != nil {
		return nil, err
	}
	c.Nombre = strings.TrimSpace(c.Nombre)
	if !text(c.Nombre, 120) || c.Orden < 0 || c.Orden > 2147483647 {
		return nil, invalid("Nombre u orden de categoría inválido")
	}
	create := id == ""
	if create {
		id, err = security.NewID()
		if err != nil {
			return nil, err
		}
	}
	c.ID = id
	data, _ := json.Marshal(c)
	var after json.RawMessage
	if create {
		after, err = o.repo.CreateCategory(ctx, o.comercio, id, data)
	} else {
		after, err = o.repo.UpdateCategory(ctx, o.comercio, id, data)
	}
	if err != nil {
		return nil, err
	}
	return after, o.audit(ctx, "categoria_producto", id, "", before, after)
}
func (o *Operation) SaveProduct(ctx context.Context, id string, patch map[string]json.RawMessage) (json.RawMessage, error) {
	p := Product{Activo: true}
	var before json.RawMessage
	var err error
	if id != "" {
		before, err = o.repo.Product(ctx, o.comercio, id)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(before, &p); err != nil {
			return nil, err
		}
	}
	if err = merge(patch, &p, []string{"categoria_id", "nombre", "descripcion", "tipo", "activo"}, []string{"descripcion"}); err != nil {
		return nil, err
	}
	p.Nombre = strings.TrimSpace(p.Nombre)
	if !text(p.Nombre, 120) || !optional(p.Descripcion, 1000) || !security.ValidID(p.CategoriaID) || (p.Tipo != "elaborado" && p.Tipo != "reventa" && p.Tipo != "combo") {
		return nil, invalid("Datos de producto inválidos")
	}
	if _, err = o.repo.Category(ctx, o.comercio, p.CategoriaID); err != nil {
		return nil, err
	}
	create := id == ""
	if !create && p.Activo {
		if err = o.checkActiveVariant(ctx, id, ""); err != nil {
			return nil, err
		}
	}
	if create {
		id, err = security.NewID()
		if err != nil {
			return nil, err
		}
	}
	p.ID = id
	data, _ := json.Marshal(p)
	var after json.RawMessage
	if create {
		after, err = o.repo.CreateProduct(ctx, o.comercio, id, data)
	} else {
		after, err = o.repo.UpdateProduct(ctx, o.comercio, id, data)
	}
	if err != nil {
		return nil, err
	}
	if err = o.audit(ctx, "producto", id, "", before, after); err != nil {
		return nil, err
	}
	if create {
		vID, e := security.NewID()
		if e != nil {
			return nil, e
		}
		v := Variant{ID: vID, ProductoID: id, Nombre: "Estándar", Unidad: "unidad", Activo: true}
		b, _ := json.Marshal(v)
		vAfter, e := o.repo.CreateVariant(ctx, o.comercio, vID, b)
		if e != nil {
			return nil, e
		}
		if e = o.audit(ctx, "variante_producto", vID, "", nil, vAfter); e != nil {
			return nil, e
		}
	}
	return after, nil
}
func (o *Operation) checkActiveVariant(ctx context.Context, product, exclude string) error {
	data, err := o.repo.Products(ctx, o.comercio)
	if err != nil {
		return err
	}
	var products []Product
	if err = json.Unmarshal(data, &products); err != nil {
		return err
	}
	for _, p := range products {
		if p.ID == product {
			for _, v := range p.Variantes {
				if v.Activo && v.ID != exclude {
					return nil
				}
			}
		}
	}
	return apperror.New(apperror.Conflict, "Un producto activo necesita al menos una variante activa")
}
func (o *Operation) SaveVariant(ctx context.Context, id, product string, patch map[string]json.RawMessage) (json.RawMessage, error) {
	v := Variant{ProductoID: product, Activo: true}
	var before json.RawMessage
	var err error
	if id != "" {
		before, err = o.repo.Variant(ctx, o.comercio, id)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(before, &v); err != nil {
			return nil, err
		}
	}
	if err = merge(patch, &v, []string{"nombre", "sku", "unidad", "activo"}, []string{"sku"}); err != nil {
		return nil, err
	}
	v.Nombre = strings.TrimSpace(v.Nombre)
	v.Unidad = strings.TrimSpace(v.Unidad)
	if !text(v.Nombre, 120) || !text(v.Unidad, 30) || !optional(v.SKU, 80) || !security.ValidID(v.ProductoID) {
		return nil, invalid("Datos de variante inválidos")
	}
	pData, err := o.repo.Product(ctx, o.comercio, v.ProductoID)
	if err != nil {
		return nil, err
	}
	var p Product
	if err = json.Unmarshal(pData, &p); err != nil {
		return nil, err
	}
	if !v.Activo && p.Activo {
		if err = o.checkActiveVariant(ctx, v.ProductoID, id); err != nil {
			return nil, err
		}
	}
	create := id == ""
	if create {
		id, err = security.NewID()
		if err != nil {
			return nil, err
		}
	}
	v.ID = id
	data, _ := json.Marshal(v)
	var after json.RawMessage
	if create {
		after, err = o.repo.CreateVariant(ctx, o.comercio, id, data)
	} else {
		after, err = o.repo.UpdateVariant(ctx, o.comercio, id, data)
	}
	if err != nil {
		return nil, err
	}
	return after, o.audit(ctx, "variante_producto", id, "", before, after)
}

var pricePattern = regexp.MustCompile(`^(0|[1-9][0-9]{0,14})(\.[0-9]{1,4})?$`)

func ValidPrice(s string) bool {
	return pricePattern.MatchString(s) && strings.Trim(strings.ReplaceAll(s, ".", ""), "0") != ""
}
func (o *Operation) SaveOffer(ctx context.Context, branch, variant string, in Offer) (json.RawMessage, error) {
	if !security.ValidID(variant) || !ValidPrice(in.Precio) {
		return nil, invalid("Precio inválido: debe ser positivo y tener hasta cuatro decimales")
	}
	if _, err := o.repo.Variant(ctx, o.comercio, variant); err != nil {
		return nil, err
	}
	before, err := o.repo.GetOffer(ctx, o.comercio, branch, variant)
	if err != nil {
		return nil, err
	}
	id, err := security.NewID()
	if err != nil {
		return nil, err
	}
	after, err := o.repo.SaveOffer(ctx, id, o.comercio, branch, variant, in)
	if err != nil {
		return nil, err
	}
	var saved struct {
		ID string `json:"id"`
	}
	if err = json.Unmarshal(after, &saved); err != nil {
		return nil, err
	}
	return after, o.audit(ctx, "oferta_sucursal", saved.ID, branch, before, after)
}

// PATCH distinguishes missing fields from explicit null and rejects unknown fields.
func merge(fields map[string]json.RawMessage, target any, allowed, nullable []string) error {
	data, _ := json.Marshal(target)
	var merged map[string]json.RawMessage
	if err := json.Unmarshal(data, &merged); err != nil {
		return err
	}
	for key, value := range fields {
		if !contains(allowed, key) {
			return invalid("Campo desconocido: " + key)
		}
		if string(value) == "null" && !contains(nullable, key) {
			return invalid("El campo " + key + " no admite null")
		}
		merged[key] = value
	}
	data, _ = json.Marshal(merged)
	if err := json.Unmarshal(data, target); err != nil {
		return invalid("Tipo de dato inválido")
	}
	return nil
}
func contains(ss []string, s string) bool {
	for _, v := range ss {
		if v == s {
			return true
		}
	}
	return false
}
