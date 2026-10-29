package outbox

import (
	db "app-resto/backend/internal/database/generated"
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"time"
)

func Run(ctx context.Context, pool *pgxpool.Pool, logger *slog.Logger) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			call, cancel := context.WithTimeout(ctx, 5*time.Second)
			_, err := db.New(pool).PublishEvents(call, 100)
			cancel()
			if err != nil && ctx.Err() == nil {
				logger.Error("event publication failed")
			}
		}
	}
}
