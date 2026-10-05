package httpapi_test

import . "app-resto/backend/internal/httpapi"

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestRunShutdown(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	started := make(chan struct{})
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	server := Server("127.0.0.1:0", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	server.BaseContext = func(net.Listener) context.Context { close(started); return context.Background() }
	done := make(chan error, 1)
	go func() { done <- Run(ctx, server, logger) }()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("server did not start")
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("shutdown did not finish")
	}
}
