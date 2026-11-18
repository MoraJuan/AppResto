package main

import (
	"app-resto/backend/internal/bootstrap"
	"app-resto/backend/internal/config"
	"app-resto/backend/internal/database"
	"app-resto/backend/internal/httpapi"
	"app-resto/backend/internal/outbox"
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata"
)

func main() { os.Exit(run()) }

func run() int {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		logger.Error("configuration rejected", "reason", err.Error())
		return 1
	}
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		client := &http.Client{Timeout: 2500 * time.Millisecond}
		resp, err := client.Get("http://127.0.0.1:" + cfg.Port + "/health/ready")
		if err != nil {
			return 1
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return 1
		}
		return 0
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := database.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		logger.Error("database initialization failed", "reason", err.Error())
		return 1
	}
	defer pool.Close()
	roleErr := database.CheckApplicationRole(ctx, pool)
	if roleErr != nil {
		logger.Error("unsafe database role rejected")
		return 1
	}
	business, err := bootstrap.Business(pool, cfg, logger)
	if err != nil {
		logger.Error("access initialization failed")
		return 1
	}
	workerCtx, cancelWorker := context.WithCancel(ctx)
	workerDone := make(chan struct{})
	go func() { defer close(workerDone); outbox.Run(workerCtx, pool, logger) }()
	defer func() { cancelWorker(); <-workerDone }()
	if err := httpapi.Run(ctx, httpapi.Server(":"+cfg.Port, httpapi.Handler(pool, business)), logger); err != nil {
		logger.Error("server failed", "reason", err.Error())
		return 1
	}
	return 0
}
