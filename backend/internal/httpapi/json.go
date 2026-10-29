package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"reflect"
	"strings"

	"app-resto/backend/internal/apperror"
)

func invalid(message string) error { return apperror.New(apperror.Invalid, message) }
func denied() error                { return apperror.Forbidden() }
func unauthorized() error          { return apperror.Unauthenticated() }
func decode(w http.ResponseWriter, r *http.Request, target any) error {
	payload, fields, err := readJSONObject(w, r)
	if err != nil {
		return err
	}
	r.Body = io.NopCloser(bytes.NewReader(payload))
	allowed := make(map[string]bool)
	nullableName := false
	typ := reflect.TypeOf(target).Elem()
	for i := 0; i < typ.NumField(); i++ {
		field := typ.Field(i)
		name := strings.Split(field.Tag.Get("json"), ",")[0]
		allowed[name] = true
		if name == "nombre" && field.Type.Kind() == reflect.Pointer {
			nullableName = true
		}
	}
	for name, value := range fields {
		if !allowed[name] {
			return invalid("Campos no permitidos")
		}
		if bytes.Equal(bytes.TrimSpace(value), []byte("null")) && !(name == "nombre" && nullableName) && name != "direccion" && name != "razon_social" && name != "cuit" && name != "mesa_id" && name != "camarero_id" && name != "nombre_contacto" && name != "telefono_contacto" && name != "observaciones" {
			return invalid("El campo no admite null")
		}
	}
	decoder := json.NewDecoder(bytes.NewReader(payload))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return invalid("JSON inválido o campos no permitidos")
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return invalid("Se requiere un único objeto JSON")
	}
	return nil
}
func write(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	if status != 204 {
		_ = json.NewEncoder(w).Encode(data)
	}
}

func readJSONObject(w http.ResponseWriter, r *http.Request) ([]byte, map[string]json.RawMessage, error) {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return nil, nil, invalid("Se requiere Content-Type application/json")
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32*1024)
	payload, err := io.ReadAll(r.Body)
	if err != nil {
		return nil, nil, invalid("JSON inválido o cuerpo demasiado grande")
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(payload, &fields); err != nil || fields == nil {
		return nil, nil, invalid("Se requiere un objeto JSON")
	}
	return payload, fields, nil
}
