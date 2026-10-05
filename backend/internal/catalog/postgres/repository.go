package postgres

import (
	"app-resto/backend/internal/catalog"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	orgpg "app-resto/backend/internal/organization/postgres"
	"app-resto/backend/internal/security"
	"context"
	"encoding/json"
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
