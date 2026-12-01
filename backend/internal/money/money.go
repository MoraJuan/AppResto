// Package money implements fixed-scale decimal monetary values without floats.
//
// Amounts are stored at a fixed scale of 4 decimal places (ten-thousandths),
// matching PostgreSQL numeric(19,4). Rounding to a currency's minor units
// (e.g. 2 decimals for ARS) happens explicitly with a single half-away-from-zero
// rule, matching PostgreSQL round(numeric, int).
package money

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
)

const (
	Scale               = 4
	maxIntDigits        = 15
	maxFactorIntDigits  = 20
	maxFactorFracDigits = 6
)

var (
	// ErrInvalid indicates a malformed or out-of-range decimal string.
	ErrInvalid = errors.New("invalid money value")

	bigZero = big.NewInt(0)
	bigOne  = big.NewInt(1)
	bigTen  = big.NewInt(10)
)

// Money is an immutable fixed-scale (4 decimal places) monetary value.
// The zero value represents 0.0000.
type Money struct {
	units *big.Int
}

// Zero returns 0.0000.
func Zero() Money { return Money{} }

// MinorUnits returns the number of minor-unit decimal places for an ISO 4217
// currency code (2 for ARS and most currencies, 0 for zero-decimal currencies,
// 3 for three-decimal currencies).
func MinorUnits(currency string) int {
	switch strings.ToUpper(strings.TrimSpace(currency)) {
	case "CLP", "ISK", "JPY", "KRW", "PYG", "UGX", "VND":
		return 0
	case "BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND":
		return 3
	default:
		return 2
	}
}

// Parse parses a strict decimal string with optional leading '-' and up to 4
// fractional digits into a fixed-scale Money value.
func Parse(s string) (Money, error) {
	u, fracLen, err := parseScaledInt(s, maxIntDigits, Scale)
	if err != nil {
		return Money{}, err
	}
	if fracLen < Scale {
		u.Mul(u, pow10(Scale-fracLen))
	}
	return fromUnits(u), nil
}

// ParseNonNegative parses a non-negative decimal string (rejects '-' signs).
func ParseNonNegative(s string) (Money, error) {
	if strings.HasPrefix(s, "-") {
		return Money{}, ErrInvalid
	}
	return Parse(s)
}

// ParsePositive parses a strictly positive (> 0) decimal string.
func ParsePositive(s string) (Money, error) {
	m, err := ParseNonNegative(s)
	if err != nil || m.Sign() <= 0 {
		return Money{}, ErrInvalid
	}
	return m, nil
}

// Add returns m + other at fixed scale 4 without rounding.
func (m Money) Add(other Money) Money {
	return fromUnits(new(big.Int).Add(m.raw(), other.raw()))
}

// Sub returns m - other at fixed scale 4 without rounding.
func (m Money) Sub(other Money) Money {
	return fromUnits(new(big.Int).Sub(m.raw(), other.raw()))
}

// Neg returns -m.
func (m Money) Neg() Money {
	return fromUnits(new(big.Int).Neg(m.raw()))
}

// Abs returns |m|.
func (m Money) Abs() Money {
	return fromUnits(new(big.Int).Abs(m.raw()))
}

// Cmp compares m and other, returning -1, 0, or +1.
func (m Money) Cmp(other Money) int {
	return m.raw().Cmp(other.raw())
}

// Equal reports whether m and other represent the same value.
func (m Money) Equal(other Money) bool {
	return m.Cmp(other) == 0
}

// Sign returns -1 if m < 0, 0 if m == 0, and +1 if m > 0.
func (m Money) Sign() int {
	return m.raw().Sign()
}

// IsZero reports whether m == 0.
func (m Money) IsZero() bool { return m.Sign() == 0 }

// IsPositive reports whether m > 0.
func (m Money) IsPositive() bool { return m.Sign() > 0 }

// IsNegative reports whether m < 0.
func (m Money) IsNegative() bool { return m.Sign() < 0 }

// MulDecimal multiplies m by a decimal factor (such as a quantity with up to 6
// fractional digits) and rounds half-away-from-zero to fixed scale 4.
func (m Money) MulDecimal(factor string) (Money, error) {
	fUnits, fScale, err := parseScaledInt(factor, maxFactorIntDigits, maxFactorFracDigits)
	if err != nil {
		return Money{}, err
	}
	product := new(big.Int).Mul(m.raw(), fUnits)
	if fScale == 0 {
		return fromUnits(product), nil
	}
	return fromUnits(divRoundHalfUp(product, pow10(fScale))), nil
}

// Round rounds m to the given number of decimal places (0..4) using
// half-away-from-zero rounding, preserving fixed scale 4.
func (m Money) Round(decimals int) Money {
	if decimals >= Scale {
		return m
	}
	if decimals < 0 {
		decimals = 0
	}
	factor := pow10(Scale - decimals)
	q := divRoundHalfUp(m.raw(), factor)
	q.Mul(q, factor)
	return fromUnits(q)
}

// RoundCurrency rounds m to the currency's minor units using half-away-from-zero.
func (m Money) RoundCurrency(currency string) Money {
	return m.Round(MinorUnits(currency))
}

// String formats m with all 4 fixed decimal places.
func (m Money) String() string {
	return m.Format(Scale)
}

// Format formats m rounded half-away-from-zero to the requested decimal places.
func (m Money) Format(decimals int) string {
	if decimals < 0 {
		decimals = 0
	}
	var scaled *big.Int
	switch {
	case decimals < Scale:
		scaled = divRoundHalfUp(m.raw(), pow10(Scale-decimals))
	case decimals > Scale:
		scaled = new(big.Int).Mul(m.raw(), pow10(decimals-Scale))
	default:
		scaled = new(big.Int).Set(m.raw())
	}
	neg := scaled.Sign() < 0
	if neg {
		scaled.Neg(scaled)
	}
	digits := scaled.String()
	if decimals == 0 {
		if neg {
			return "-" + digits
		}
		return digits
	}
	if len(digits) <= decimals {
		digits = strings.Repeat("0", decimals-len(digits)+1) + digits
	}
	split := len(digits) - decimals
	out := digits[:split] + "." + digits[split:]
	if neg {
		return "-" + out
	}
	return out
}

// FormatCurrency formats m rounded to the currency's minor units.
func (m Money) FormatCurrency(currency string) string {
	return m.Format(MinorUnits(currency))
}

// MarshalText encodes m as a 4-decimal string.
func (m Money) MarshalText() ([]byte, error) {
	return []byte(m.String()), nil
}

// UnmarshalText decodes m from a decimal string.
func (m *Money) UnmarshalText(text []byte) error {
	v, err := Parse(string(text))
	if err != nil {
		return err
	}
	*m = v
	return nil
}

// MarshalJSON encodes m as a JSON decimal string so amounts never lose
// precision through JSON numbers.
func (m Money) MarshalJSON() ([]byte, error) {
	return json.Marshal(m.String())
}

// UnmarshalJSON decodes m from a JSON decimal string (rejects JSON numbers).
func (m *Money) UnmarshalJSON(data []byte) error {
	var s string
	if err := json.Unmarshal(data, &s); err != nil {
		return fmt.Errorf("%w: must be a decimal string", ErrInvalid)
	}
	v, err := Parse(s)
	if err != nil {
		return err
	}
	*m = v
	return nil
}

func (m Money) raw() *big.Int {
	if m.units == nil {
		return bigZero
	}
	return m.units
}

func fromUnits(u *big.Int) Money {
	if u == nil || u.Sign() == 0 {
		return Money{}
	}
	return Money{units: new(big.Int).Set(u)}
}

func pow10(n int) *big.Int {
	return new(big.Int).Exp(bigTen, big.NewInt(int64(n)), nil)
}

// divRoundHalfUp computes num / denom rounded half-away-from-zero.
// denom must be strictly positive.
func divRoundHalfUp(num, denom *big.Int) *big.Int {
	q, rem := new(big.Int).QuoRem(num, denom, new(big.Int))
	if rem.Sign() == 0 {
		return q
	}
	twiceRem := new(big.Int).Abs(rem)
	twiceRem.Lsh(twiceRem, 1)
	if twiceRem.Cmp(denom) >= 0 {
		if num.Sign() >= 0 {
			q.Add(q, bigOne)
		} else {
			q.Sub(q, bigOne)
		}
	}
	return q
}

func parseScaledInt(s string, maxInt, maxFrac int) (*big.Int, int, error) {
	if s == "" {
		return nil, 0, ErrInvalid
	}
	neg := false
	body := s
	if body[0] == '-' {
		neg = true
		body = body[1:]
		if body == "" {
			return nil, 0, ErrInvalid
		}
	}
	intPart := body
	fracPart := ""
	if dot := strings.IndexByte(body, '.'); dot >= 0 {
		intPart = body[:dot]
		fracPart = body[dot+1:]
		if len(fracPart) == 0 || len(fracPart) > maxFrac {
			return nil, 0, ErrInvalid
		}
	}
	if len(intPart) == 0 || len(intPart) > maxInt {
		return nil, 0, ErrInvalid
	}
	if len(intPart) > 1 && intPart[0] == '0' {
		return nil, 0, ErrInvalid
	}
	if !allDigits(intPart) || !allDigits(fracPart) {
		return nil, 0, ErrInvalid
	}
	u, ok := new(big.Int).SetString(intPart+fracPart, 10)
	if !ok {
		return nil, 0, ErrInvalid
	}
	if neg && u.Sign() != 0 {
		u.Neg(u)
	}
	return u, len(fracPart), nil
}

func allDigits(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}
