package auth

import (
	"sync"
	"time"
)

const (
	limitWindow   = 15 * time.Minute
	limitPerIP    = 20
	limitPerEmail = 5
	limitMaxKeys  = 10000
)

type bucket struct {
	count   int
	expires time.Time
}

// limiter counts failed login attempts per client IP and per email.
//
// An attempt is reserved before the credentials are checked, so concurrent
// requests cannot slip past the limit, and is released by succeeded when the
// login works: only failed attempts stay counted.
type limiter struct {
	mu    sync.Mutex
	items map[string]bucket
}

func limiterKeys(ip, email string) [2]string {
	return [2]string{"ip:" + ip, "email:" + email}
}

// allow reserves one attempt for ip and email, or reports false when either
// one already reached its limit.
func (l *limiter) allow(ip, email string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.items == nil {
		l.items = make(map[string]bucket)
	}
	for k, b := range l.items {
		if !now.Before(b.expires) {
			delete(l.items, k)
		}
	}
	keys := limiterKeys(ip, email)
	limits := [2]int{limitPerIP, limitPerEmail}
	missing := 0
	for i, k := range keys {
		b, ok := l.items[k]
		if !ok {
			missing++
		}
		if b.count >= limits[i] {
			return false
		}
	}
	// Bounded state: make room by dropping the keys closest to expiring
	// instead of rejecting every new client.
	l.evict(len(l.items) + missing - limitMaxKeys)
	for _, k := range keys {
		b := l.items[k]
		if b.count == 0 {
			b.expires = now.Add(limitWindow)
		}
		b.count++
		l.items[k] = b
	}
	return true
}

// succeeded releases the attempt reserved by allow: the email counter is
// cleared and the IP gets its attempt back.
func (l *limiter) succeeded(ip, email string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	keys := limiterKeys(ip, email)
	delete(l.items, keys[1])
	if b, ok := l.items[keys[0]]; ok {
		if b.count <= 1 {
			delete(l.items, keys[0])
		} else {
			b.count--
			l.items[keys[0]] = b
		}
	}
}

func (l *limiter) evict(n int) {
	for ; n > 0 && len(l.items) > 0; n-- {
		var oldest string
		var at time.Time
		for k, b := range l.items {
			if oldest == "" || b.expires.Before(at) {
				oldest, at = k, b.expires
			}
		}
		delete(l.items, oldest)
	}
}
