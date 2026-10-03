package security

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/crypto/argon2"
)

func UUID() (pgtype.UUID, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return pgtype.UUID{}, err
	}
	ms := uint64(time.Now().UnixMilli())
	for i := 5; i >= 0; i-- {
		b[i] = byte(ms)
		ms >>= 8
	}
	b[6] = (b[6] & 15) | 0x70
	b[8] = (b[8] & 63) | 0x80
	return pgtype.UUID{Bytes: b, Valid: true}, nil
}
func ID(s string) (pgtype.UUID, error) {
	var id pgtype.UUID
	if !uuidPattern.MatchString(s) {
		return id, errors.New("UUID inválido")
	}
	err := id.Scan(s)
	return id, err
}

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func String(id pgtype.UUID) string {
	b := id.Bytes
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func Email(s string) (string, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || len(s) > 254 || !strings.Contains(s, "@") {
		return "", errors.New("email inválido")
	}
	return s, nil
}
func Name(s string) bool          { return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= 120 }
func PasswordValid(s string) bool { return utf8.RuneCountInString(s) >= 12 && len(s) <= 256 }
func HashPassword(password string) (string, error) {
	if !PasswordValid(password) {
		return "", errors.New("la contraseña debe tener al menos 12 caracteres y hasta 256 bytes")
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(password), salt, 2, 19*1024, 1, 32)
	return fmt.Sprintf("$argon2id$v=19$m=19456,t=2,p=1$%s$%s", base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(hash)), nil
}
func VerifyPassword(encoded, password string) bool {
	if len(password) > 256 {
		return false
	}
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != "v=19" || parts[3] != "m=19456,t=2,p=1" {
		return false
	}
	salt, e1 := base64.RawStdEncoding.DecodeString(parts[4])
	expected, e2 := base64.RawStdEncoding.DecodeString(parts[5])
	if e1 != nil || e2 != nil || len(salt) != 16 || len(expected) != 32 {
		return false
	}
	actual := argon2.IDKey([]byte(password), salt, 2, 19456, 1, 32)
	return subtle.ConstantTimeCompare(expected, actual) == 1
}
func Token() (string, []byte, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, err
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	hash, _ := TokenHash(token)
	return token, hash, nil
}
func TokenHash(token string) ([]byte, error) {
	b, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(b) != 32 {
		return nil, errors.New("invalid token")
	}
	hash := sha256.Sum256(b)
	return hash[:], nil
}
func CSRF(token string) string {
	h := hmac.New(sha256.New, []byte(token))
	h.Write([]byte("app-resto/csrf/v1"))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}
func CSRFValid(token, provided string) bool { return hmac.Equal([]byte(CSRF(token)), []byte(provided)) }
func Clock(s string) (pgtype.Time, error) {
	if !regexp.MustCompile(`^\d{2}:\d{2}(:\d{2})?$`).MatchString(s) {
		return pgtype.Time{}, errors.New("hora inválida")
	}
	parts := strings.Split(s, ":")
	h, _ := strconv.Atoi(parts[0])
	m, _ := strconv.Atoi(parts[1])
	sec := 0
	if len(parts) == 3 {
		sec, _ = strconv.Atoi(parts[2])
	}
	if h > 23 || m > 59 || sec > 59 {
		return pgtype.Time{}, errors.New("hora inválida")
	}
	return pgtype.Time{Microseconds: int64(h*3600+m*60+sec) * 1000000, Valid: true}, nil
}
func Zone(s string) bool {
	if s == "" || s == "Local" || strings.HasPrefix(s, "/") {
		return false
	}
	_, err := time.LoadLocation(s)
	return err == nil
}
func Text(s *string) pgtype.Text {
	if s == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *s, Valid: true}
}
