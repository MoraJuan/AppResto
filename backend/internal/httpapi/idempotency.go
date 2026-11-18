package httpapi

import (
	"app-resto/backend/internal/idempotency"
	"app-resto/backend/internal/security"
	"bytes"
	"context"
	"io"
	"net/http"
	"strings"
)

type idempotentOperation interface {
	Idempotent(context.Context, idempotency.Key, func() (any, int, error)) (any, int, error)
}

func executeIdempotent(ctx context.Context, w http.ResponseWriter, r *http.Request, o idempotentOperation, action func() (any, int, error)) (any, int, error) {
	values := r.Header.Values("Idempotency-Key")
	if len(values) == 0 {
		return action()
	}
	if len(values) != 1 || !idempotency.ValidKey(values[0]) {
		return nil, 0, invalid("Idempotency-Key inválida")
	}
	body, _, err := readJSONObject(w, r)
	if err != nil {
		return nil, 0, err
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	hash, err := idempotency.Fingerprint(body)
	if err != nil {
		return nil, 0, invalid("JSON inválido")
	}
	return o.Idempotent(ctx, idempotency.Key{Method: r.Method, Path: canonicalPath(r.URL.Path), Value: values[0], Hash: hash}, action)
}

func canonicalPath(path string) string {
	parts := strings.Split(path, "/")
	for i, part := range parts {
		if security.ValidID(part) {
			parts[i] = strings.ToLower(part)
		}
	}
	return strings.Join(parts, "/")
}
