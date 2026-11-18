package outbox

import (
	db "app-resto/backend/internal/database/generated"
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"time"
)

// batchSize is the most events one publication call handles.
const batchSize = 100

// Run publishes pending outbox events once per second until ctx ends. A
// failing event is logged by PostgreSQL with its id and type and retried with
// backoff; an error here means the whole call failed (connection, timeout).
func Run(ctx context.Context, pool *pgxpool.Pool, logger *slog.Logger) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			call, cancel := context.WithTimeout(ctx, 5*time.Second)
			_, err := db.New(pool).PublishEvents(call, batchSize)
			cancel()
			if err != nil && ctx.Err() == nil {
				logger.Error("event publication failed", "err", err, "batch_size", batchSize)
			}
		}
	}
}
