package postgres

import (
	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/catalog"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type Transactions struct{ db *database.Transactions }

func NewTransactions(tx *database.Transactions) *Transactions { return &Transactions{tx} }

type Repository struct {
	*orgpg.Repository
	q *db.Queries
}

func (t *Transactions) Within(ctx context.Context, user, commerce string, fn func(catalog.Repository) error) error {
	return t.db.Within(ctx, user, commerce, func(q *db.Queries) error { return fn(&Repository{Repository: orgpg.NewRepository(q), q: q}) })
}
func id(s string) pgtype.UUID { v, _ := security.ID(s); return v }
func nullableID(value *string) pgtype.UUID { if value == nil { return pgtype.UUID{} }; return id(*value) }
func (r *Repository) Serialize(ctx context.Context, commerce string) error {
	return database.ApplicationError(r.q.CatalogSerialize(ctx, commerce))
}
func (r *Repository) Categories(ctx context.Context, commerce string) (json.RawMessage, error) {
	out, err := r.q.CatalogCategories(ctx, id(commerce))
	return out, database.ApplicationError(err)
}
func (r *Repository) Products(ctx context.Context, commerce string) (json.RawMessage, error) {
	out, err := r.q.CatalogProducts(ctx, id(commerce))
	return out, database.ApplicationError(err)
}
func (r *Repository) ProductsForBranch(ctx context.Context, commerce, branch, member string) (json.RawMessage, error) {
	out, err := r.q.CatalogProductsForBranch(ctx, db.CatalogProductsForBranchParams{SucursalID:id(branch), MiembroID:id(member), ComercioID:id(commerce)})
	return out, database.ApplicationError(err)
}
func (r *Repository) ModifierGroups(ctx context.Context, commerce, branch string) (json.RawMessage, error) {
	out, err := r.q.CatalogModifierGroupsForBranch(ctx, db.CatalogModifierGroupsForBranchParams{SucursalID:id(branch), ComercioID:id(commerce)})
	return out, database.ApplicationError(err)
}
func (r *Repository) KitchenSectors(ctx context.Context, commerce, branch string) (json.RawMessage, error) {
	out, err := r.q.CatalogKitchenSectors(ctx, db.CatalogKitchenSectorsParams{ComercioID:id(commerce),SucursalID:id(branch)})
	return out, database.ApplicationError(err)
}
func (r *Repository) CreateKitchenSector(ctx context.Context, commerce, branch, key, name string, active bool) (json.RawMessage,error) {
	out,err:=r.q.CatalogCreateKitchenSector(ctx,db.CatalogCreateKitchenSectorParams{ID:id(key),ComercioID:id(commerce),SucursalID:id(branch),Nombre:name,Activo:active})
	return out,database.ApplicationError(err)
}
func (r *Repository) UpdateKitchenSector(ctx context.Context, commerce, branch, key string, name *string, active *bool, version int64) (json.RawMessage,error) {
	n:=security.Text(name); a:=pgtype.Bool{}
	if active!=nil { a=pgtype.Bool{Bool:*active,Valid:true} }
	out,err:=r.q.CatalogUpdateKitchenSector(ctx,db.CatalogUpdateKitchenSectorParams{Nombre:n,Activo:a,ComercioID:id(commerce),SucursalID:id(branch),ID:id(key),VersionEsperada:version})
	if errors.Is(err,pgx.ErrNoRows) { return nil,apperror.New(apperror.Conflict,"El sector cambió o no existe") }
	return out,database.ApplicationError(err)
}
func (r *Repository) Branch(ctx context.Context, commerce, branch string) (json.RawMessage, error) {
	out, err := r.q.CatalogBranch(ctx, db.CatalogBranchParams{ComercioID: id(commerce), ID: id(branch)})
	return out, database.ApplicationError(err)
}
func (r *Repository) Offers(ctx context.Context, commerce, branch string) (json.RawMessage, error) {
	out, err := r.q.CatalogOffers(ctx, db.CatalogOffersParams{ComercioID: id(commerce), SucursalID: id(branch)})
	return out, database.ApplicationError(err)
}
func (r *Repository) GetOffer(ctx context.Context, commerce, branch, variant string) (json.RawMessage, error) {
	out, err := r.q.CatalogGetOffer(ctx, db.CatalogGetOfferParams{ComercioID: id(commerce), SucursalID: id(branch), VarianteID: id(variant)})
	return out, database.ApplicationError(err)
}
func (r *Repository) SaveOffer(ctx context.Context, offer, commerce, branch, variant string, in catalog.Offer) (json.RawMessage, error) {
	out, err := r.q.CatalogSaveOffer(ctx, db.CatalogSaveOfferParams{ID: id(offer), ComercioID: id(commerce), SucursalID: id(branch), VarianteID: id(variant), Precio: in.Precio, Disponible: in.Disponible})
	return out, database.ApplicationError(err)
}
func (r *Repository) SetFavorite(ctx context.Context, commerce, branch, member, product string, favorite bool) (json.RawMessage, error) {
	out, err := r.q.CatalogSetFavorite(ctx, db.CatalogSetFavoriteParams{Favorito:favorite, ComercioID:id(commerce), ProductoID:id(product), SucursalID:id(branch), MiembroID:id(member)})
	if err != nil { return nil, database.ApplicationError(err) }
	return out, nil
}
func (r *Repository) SaveComboComponents(ctx context.Context, commerce, _ string, product string, version int64, components []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogSaveComboComponents(ctx, db.CatalogSaveComboComponentsParams{Componentes:components, ComercioID:id(commerce), ProductoID:id(product), VersionEsperada:version})
	if errors.Is(err, pgx.ErrNoRows) { return nil, apperror.New(apperror.Conflict, "El producto no es un combo o su configuración cambió") }
	return out, database.ApplicationError(err)
}
func (r *Repository) SetProductSector(ctx context.Context, commerce, branch, product string, sector *string, version int64) (json.RawMessage, error) {
	out, err := r.q.CatalogSetProductSector(ctx, db.CatalogSetProductSectorParams{ComercioID:id(commerce), SucursalID:id(branch), ProductoID:id(product), SectorID:nullableID(sector), VersionEsperada:version})
	if errors.Is(err, pgx.ErrNoRows) { return nil, apperror.New(apperror.Conflict, "El producto, sector o versión cambió") }
	return out, database.ApplicationError(err)
}
func (r *Repository) Category(ctx context.Context, commerce, key string) (json.RawMessage, error) {
	out, err := r.q.CatalogGetCategory(ctx, db.CatalogGetCategoryParams{ComercioID: id(commerce), ID: id(key)})
	return out, database.ApplicationError(err)
}
func (r *Repository) CreateCategory(ctx context.Context, commerce, key string, data []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogCreateCategory(ctx, db.CatalogCreateCategoryParams{ComercioID: id(commerce), ID: id(key), Data: data})
	return out, database.ApplicationError(err)
}
func (r *Repository) UpdateCategory(ctx context.Context, commerce, key string, data []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogUpdateCategory(ctx, db.CatalogUpdateCategoryParams{ComercioID: id(commerce), ID: id(key), Data: data})
	return out, database.ApplicationError(err)
}
func (r *Repository) Product(ctx context.Context, commerce, key string) (json.RawMessage, error) {
	out, err := r.q.CatalogGetProduct(ctx, db.CatalogGetProductParams{ComercioID: id(commerce), ID: id(key)})
	return out, database.ApplicationError(err)
}
func (r *Repository) CreateProduct(ctx context.Context, commerce, key string, data []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogCreateProduct(ctx, db.CatalogCreateProductParams{ComercioID: id(commerce), ID: id(key), Data: data})
	return out, database.ApplicationError(err)
}
func (r *Repository) UpdateProduct(ctx context.Context, commerce, key string, data []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogUpdateProduct(ctx, db.CatalogUpdateProductParams{ComercioID: id(commerce), ID: id(key), Data: data})
	return out, database.ApplicationError(err)
}
func (r *Repository) Variant(ctx context.Context, commerce, key string) (json.RawMessage, error) {
	out, err := r.q.CatalogGetVariant(ctx, db.CatalogGetVariantParams{ComercioID: id(commerce), ID: id(key)})
	return out, database.ApplicationError(err)
}
func (r *Repository) CreateVariant(ctx context.Context, commerce, key string, data []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogCreateVariant(ctx, db.CatalogCreateVariantParams{ComercioID: id(commerce), ID: id(key), Data: data})
	return out, database.ApplicationError(err)
}
func (r *Repository) UpdateVariant(ctx context.Context, commerce, key string, data []byte) (json.RawMessage, error) {
	out, err := r.q.CatalogUpdateVariant(ctx, db.CatalogUpdateVariantParams{ComercioID: id(commerce), ID: id(key), Data: data})
	return out, database.ApplicationError(err)
}
