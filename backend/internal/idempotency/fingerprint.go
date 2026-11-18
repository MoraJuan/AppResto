// Package idempotency contains request fingerprinting primitives.
package idempotency

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
)

// ValidKey accepts only 1 to 128 visible ASCII bytes.
func ValidKey(key string) bool {
	if len(key) < 1 || len(key) > 128 {
		return false
	}
	for i := 0; i < len(key); i++ {
		if key[i] < 0x21 || key[i] > 0x7e {
			return false
		}
	}
	return true
}

// Fingerprint hashes an object after normalizing JSON whitespace and object key order.
// json.Number avoids loss of precision when decoding client-supplied numbers.
func Fingerprint(body []byte) ([32]byte, error) {
	var zero [32]byte
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	var value map[string]any
	if err := dec.Decode(&value); err != nil || value == nil {
		return zero, errors.New("expected JSON object")
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return zero, errors.New("expected a single JSON object")
	}
	normalized, err := json.Marshal(value)
	if err != nil {
		return zero, err
	}
	return sha256.Sum256(normalized), nil
}
