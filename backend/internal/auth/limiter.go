package auth

import (
	"sync"
	"time"
)

type bucket struct {
	count   int
	expires time.Time
}
type limiter struct {
	mu    sync.Mutex
	items map[string]bucket
}

func (l *limiter) allow(ip, email string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.items == nil {
		l.items = make(map[string]bucket)
	}
	// Bounded state. Failed requests do not allocate unbounded email/IP keys.
	for k, b := range l.items {
		if !now.Before(b.expires) {
			delete(l.items, k)
		}
	}
	keys := []string{"ip:" + ip, "email:" + email}
	limits := []int{20, 5}
	for i, k := range keys {
		if l.items[k].count >= limits[i] || (l.items[k].count == 0 && len(l.items) >= 10000) {
			return false
		}
	}
	for _, k := range keys {
		b := l.items[k]
		if b.count == 0 {
			b.expires = now.Add(15 * time.Minute)
		}
		b.count++
		l.items[k] = b
	}
	return true
}
