package idempotency

import (
	"app-resto/backend/internal/apperror"
	"bytes"
	"context"
	"encoding/json"
	"errors"
)

type Key struct {
	Commerce, Actor, Method, Path, Value string
	Hash                                 [32]byte
}
type Record struct {
	Hash   []byte
	Status int
	Body   []byte
}
type Store interface {
	Reserve(context.Context, Key) (bool, error)
	Get(context.Context, Key) (Record, error)
	Complete(context.Context, Key, int, []byte) error
}

func Execute(ctx context.Context, store Store, key Key, action func() (any, int, error)) (any, int, error) {
	inserted, err := store.Reserve(ctx, key)
	if err != nil {
		return nil, 0, err
	}
	if !inserted {
		record, err := store.Get(ctx, key)
		if err != nil {
			return nil, 0, err
		}
		if !bytes.Equal(record.Hash, key.Hash[:]) {
			return nil, 0, apperror.New(apperror.Conflict, "La clave de idempotencia ya fue usada con otro contenido")
		}
		if record.Status < 200 || record.Status > 299 || len(record.Body) == 0 {
			return nil, 0, errors.New("incomplete idempotency record")
		}
		return json.RawMessage(record.Body), record.Status, nil
	}
	data, status, err := action()
	if err != nil {
		return nil, 0, err
	}
	if status < 200 || status > 299 {
		return nil, 0, errors.New("idempotent operation did not succeed")
	}
	body, err := json.Marshal(data)
	if err != nil {
		return nil, 0, err
	}
	if err = store.Complete(ctx, key, status, body); err != nil {
		return nil, 0, err
	}
	return json.RawMessage(body), status, nil
}
