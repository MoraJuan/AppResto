package auth

import (
	"fmt"
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	var l limiter
	for i := 0; i < 5; i++ {
		if !l.allow("ip-a", "same@example.com") {
			t.Fatal("too early")
		}
	}
	if l.allow("ip-b", "same@example.com") {
		t.Fatal("email limit bypassed with other IP")
	}
	for i := 0; i < 20; i++ {
		if !l.allow("ip-c", fmt.Sprintf("%d@example.com", i)) {
			t.Fatal("too early IP limit")
		}
	}
	if l.allow("ip-c", "other@example.com") {
		t.Fatal("IP limit bypassed with other email")
	}
	l.items["email:same@example.com"] = bucket{count: 5, expires: time.Now().Add(-time.Second)}
	if !l.allow("ip-d", "same@example.com") {
		t.Fatal("expired window did not reset")
	}
}
