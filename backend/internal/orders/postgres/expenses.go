package postgres

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"app-resto/backend/internal/apperror"
	"app-resto/backend/internal/database"
	db "app-resto/backend/internal/database/generated"
	"app-resto/backend/internal/orders"
	"app-resto/backend/internal/security"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func (r *Repository) RegisterExpense(ctx context.Context, c, b string, in orders.ExpenseRecord) (json.RawMessage, error) {
	v, e := r.q.RegistrarGasto(ctx, db.RegistrarGastoParams{ComercioID: id(c), SucursalID: id(b), SesionID: id(in.SessionID), VersionEsperada: in.Version, MedioID: id(in.MediumID), ID: id(in.ID), Concepto: in.Concept, Categoria: in.Category, Importe: in.Amount, ActorID: id(in.Actor), MovimientoID: id(in.MovementID)})
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, apperror.New(apperror.Conflict, "La sesión, versión o medio de pago cambió")
	}
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}

func (r *Repository) RevertExpense(ctx context.Context, c, b, expense, movement, actor, reason string) (json.RawMessage, error) {
	v, e := r.q.RevertirGasto(ctx, db.RevertirGastoParams{ComercioID: id(c), SucursalID: id(b), GastoID: id(expense), ID: id(movement), Motivo: reason, ActorID: id(actor)})
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, nil
	}
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}

func (r *Repository) Expense(ctx context.Context, c, b, expense string) (json.RawMessage, error) {
	v, e := r.q.GastoDetalle(ctx, db.GastoDetalleParams{ComercioID: id(c), SucursalID: id(b), GastoID: id(expense)})
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, apperror.New(apperror.NotFound, "Gasto no encontrado")
	}
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	return v, nil
}

// Expenses pages by (fecha, id) descending. The cursor is the last row's
// UTC microsecond timestamp and id, base64url-encoded.
func (r *Repository) Expenses(ctx context.Context, c, b string, f orders.ExpenseFilter) (json.RawMessage, error) {
	p := db.GastosPaginadosParams{ComercioID: id(c), SucursalID: id(b), Categoria: optText(f.Category), Desde: optText(f.From), Hasta: optText(f.Until), Estado: optText(f.State), Limite: int32(f.Limit + 1)}
	if f.SessionID != "" {
		p.SesionID = id(f.SessionID)
	}
	if f.Cursor != "" {
		at, key, ok := decodeExpenseCursor(f.Cursor)
		if !ok {
			return nil, apperror.New(apperror.Invalid, "cursor inválido")
		}
		p.CursorFecha = pgtype.Text{String: at, Valid: true}
		p.CursorID = id(key)
	}
	v, e := r.q.GastosPaginados(ctx, p)
	if e != nil {
		return nil, database.ApplicationError(e)
	}
	var page struct {
		Items  []json.RawMessage `json:"items"`
		Totals json.RawMessage   `json:"totales"`
	}
	if e = json.Unmarshal(v, &page); e != nil {
		return nil, e
	}
	var next any
	if len(page.Items) > f.Limit {
		page.Items = page.Items[:f.Limit]
		var last struct {
			ID    string `json:"id"`
			Fecha string `json:"fecha"`
		}
		if e = json.Unmarshal(page.Items[len(page.Items)-1], &last); e != nil || last.ID == "" || last.Fecha == "" {
			return nil, errors.New("expense page unreadable")
		}
		next = encodeExpenseCursor(last.Fecha, last.ID)
	}
	return json.Marshal(map[string]any{"items": page.Items, "siguiente_cursor": next, "totales": page.Totals})
}

func optText(v string) pgtype.Text { return pgtype.Text{String: v, Valid: v != ""} }

func encodeExpenseCursor(at, key string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(at + "|" + key))
}

func decodeExpenseCursor(cursor string) (string, string, bool) {
	raw, e := base64.RawURLEncoding.DecodeString(cursor)
	if e != nil {
		return "", "", false
	}
	parts := strings.SplitN(string(raw), "|", 2)
	if len(parts) != 2 || !security.ValidID(parts[1]) {
		return "", "", false
	}
	if _, e = time.Parse(time.RFC3339Nano, parts[0]); e != nil {
		return "", "", false
	}
	return parts[0], parts[1], true
}
