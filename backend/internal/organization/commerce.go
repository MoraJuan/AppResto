package organization

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"unicode/utf8"

	"app-resto/backend/internal/security"
)

func (o *Operation) PatchComercio(ctx context.Context, req PatchCommerce) (json.RawMessage, error) {
	if err := o.requireOwner(); err != nil {
		return nil, err
	}
	q, sc := o.repo, o.scope
	if req.Nombre == nil && !req.RazonSocial.Set && !req.CUIT.Set {
		return nil, invalid("No hay cambios")
	}
	before, err := q.LockComercio(ctx, sc.CommerceID)
	if err != nil {
		return nil, err
	}
	var c Comercio
	if err := json.Unmarshal(before, &c); err != nil {
		return nil, err
	}
	if req.Nombre != nil {
		c.Nombre = strings.TrimSpace(*req.Nombre)
	}
	c.RazonSocial = optional(req.RazonSocial, c.RazonSocial)
	c.CUIT = optional(req.CUIT, c.CUIT)
	if !security.Name(c.Nombre) || (c.RazonSocial != nil && utf8.RuneCountInString(*c.RazonSocial) > 200) || (c.CUIT != nil && !regexp.MustCompile(`^\d{11}$`).MatchString(*c.CUIT)) {
		return nil, invalid("Datos de comercio inválidos")
	}
	after, err := q.UpdateComercio(ctx, UpdateComercioParams{ID: sc.CommerceID, Nombre: c.Nombre, RazonSocial: c.RazonSocial, Cuit: c.CUIT})
	if err != nil {
		return nil, err
	}
	if err := audit(ctx, q, sc, "comercio.actualizar", "comercio", sc.CommerceID, "", before, after); err != nil {
		return nil, err
	}
	return raw(after), nil
}
