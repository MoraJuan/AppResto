package httpapi_test

import (
	"app-resto/backend/internal/admin"
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// This test uses only the explicitly named disposable PostgreSQL service and
// rolls its fixtures back. The existing integration harness exercises goose down/up.
func TestIntegridadMigration(t *testing.T) {
	if os.Getenv("RUN_INTEGRATION") != "1" {
		t.Skip("requires postgres-test")
	}
	ctx := context.Background()
	dsn := os.Getenv("TEST_ADMIN_DATABASE_URL")
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "postgres-test" || cfg.ConnConfig.Database != "app_resto_test" {
		t.Fatal("refusing non-test database")
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	migrate(t, dsn, "up")
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := tx.Exec(ctx, q, args...); e != nil {
			t.Fatalf("SQL failed: %v", e)
		}
	}
	const commerce = "10000000-0000-4000-8000-000000000001"
	const other = "10000000-0000-4000-8000-000000000002"
	const owner = "20000000-0000-4000-8000-000000000001"
	const user = "20000000-0000-4000-8000-000000000002"
	const actor = "30000000-0000-4000-8000-000000000001"
	const employee = "30000000-0000-4000-8000-000000000002"
	const branch = "40000000-0000-4000-8000-000000000001"
	exec(`INSERT INTO comercio(id,nombre,slug) VALUES($1,'A','integridad-a'),($2,'B','integridad-b')`, commerce, other)
	exec(`INSERT INTO usuario(id,nombre,email,password_hash) VALUES($1,'A','integridad-a@example.test','hash'),($2,'B','integridad-b@example.test','hash')`, owner, user)
	exec(`INSERT INTO miembro_comercio(id,comercio_id,usuario_id,rol) VALUES($1,$2,$3,'propietario'),($4,$2,$5,'mozo')`, actor, commerce, owner, employee, user)
	exec(`INSERT INTO sucursal(id,comercio_id,nombre,zona_horaria) VALUES($1,$2,'Principal','UTC')`, branch, commerce)
	exec(`SET LOCAL ROLE app_resto_app`)
	exec(`SELECT set_config('app.usuario_id',$1,true),set_config('app.comercio_id',$2,true)`, owner, commerce)
	exec(`INSERT INTO clave_idempotencia(comercio_id,actor_id,metodo,ruta,clave,huella) VALUES($1,$2,'PATCH','/ruta','key',decode(repeat('01',32),'hex'))`, commerce, actor)
	exec(`UPDATE clave_idempotencia SET estado_http=200,respuesta='{"ok":true}' WHERE clave='key'`)
	exec(`INSERT INTO auditoria(id,comercio_id,sucursal_id,actor_id,accion,entidad,entidad_id,despues)
          VALUES('50000000-0000-4000-8000-000000000001',$1,$2,$3,'sucursal.actualizar','sucursal',$2,'{"secret":"never copied"}')`, commerce, branch, actor)
	exec(`INSERT INTO auditoria(id,comercio_id,actor_id,accion,entidad,entidad_id)
          VALUES('50000000-0000-4000-8000-000000000002',$1,$2,'miembro.actualizar','miembro_comercio',$3)`, commerce, actor, employee)
	var n int
	if err := tx.QueryRow(ctx, `SELECT publicar_eventos(100)`).Scan(&n); err != nil || n != 2 {
		t.Fatalf("publication=%d err=%v", n, err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM evento_salida WHERE cursor IS NOT NULL`).Scan(&n); err != nil || n != 2 {
		t.Fatalf("owner events=%d err=%v", n, err)
	}
	exec(`SELECT set_config('app.usuario_id',$1,true)`, user)
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM evento_salida WHERE cursor IS NOT NULL`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("employee events=%d err=%v", n, err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM clave_idempotencia`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("employee keys=%d err=%v", n, err)
	}
	exec(`SELECT set_config('app.comercio_id',$1,true)`, other)
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM evento_salida`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("cross-tenant events=%d err=%v", n, err)
	}
	var can bool
	if err := tx.QueryRow(ctx, `SELECT has_table_privilege('app_resto_app','evento_salida','UPDATE') OR has_table_privilege('app_resto_app','cursor_comercio','SELECT')`).Scan(&can); err != nil || can {
		t.Fatalf("excess worker privileges=%v err=%v", can, err)
	}
}

func TestPublicationWaitsForEarlierCommit(t *testing.T) {
	if os.Getenv("RUN_INTEGRATION") != "1" {
		t.Skip("requires postgres-test")
	}
	ctx := context.Background()
	dsn := os.Getenv("TEST_ADMIN_DATABASE_URL")
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "postgres-test" || cfg.ConnConfig.Database != "app_resto_test" {
		t.Fatal("refusing non-test database")
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	migrate(t, dsn, "up")
	const c = "61000000-0000-4000-8000-000000000001"
	const u = "62000000-0000-4000-8000-000000000001"
	const a = "63000000-0000-4000-8000-000000000001"
	seed, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer seed.Rollback(ctx)
	for _, q := range []string{
		`INSERT INTO comercio(id,nombre,slug) VALUES('` + c + `','Late','s01-late-commit')`,
		`INSERT INTO usuario(id,nombre,email,password_hash) VALUES('` + u + `','Late','s01-late@example.test','hash')`,
		`INSERT INTO miembro_comercio(id,comercio_id,usuario_id,rol) VALUES('` + a + `','` + c + `','` + u + `','propietario')`,
		`INSERT INTO auditoria(id,comercio_id,actor_id,accion,entidad,entidad_id) VALUES('64000000-0000-4000-8000-000000000001','` + c + `','` + a + `','comercio.actualizar','comercio','` + c + `'),('64000000-0000-4000-8000-000000000002','` + c + `','` + a + `','comercio.actualizar','comercio','` + c + `')`,
	} {
		if _, err := seed.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	if err := seed.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	defer func() {
		for _, q := range []string{`DELETE FROM evento_salida WHERE comercio_id=$1`, `DELETE FROM cursor_comercio WHERE comercio_id=$1`, `DELETE FROM auditoria WHERE comercio_id=$1`, `DELETE FROM miembro_comercio WHERE comercio_id=$1`, `DELETE FROM comercio WHERE id=$1`} {
			if _, err := pool.Exec(ctx, q, c); err != nil {
				t.Error(err)
			}
		}
		if _, err := pool.Exec(ctx, `DELETE FROM usuario WHERE id=$1`, u); err != nil {
			t.Error(err)
		}
	}()
	first, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Rollback(ctx)
	if _, err = first.Exec(ctx, `SET LOCAL ROLE app_resto_app`); err != nil {
		t.Fatal(err)
	}
	var published int
	if err = first.QueryRow(ctx, `SELECT publicar_eventos(1)`).Scan(&published); err != nil || published != 1 {
		t.Fatalf("first=%d: %v", published, err)
	}
	second, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer second.Rollback(ctx)
	if _, err = second.Exec(ctx, `SET LOCAL ROLE app_resto_app`); err != nil {
		t.Fatal(err)
	}
	result := make(chan error, 1)
	go func() {
		var n int
		e := second.QueryRow(ctx, `SELECT publicar_eventos(1)`).Scan(&n)
		if e == nil && n != 1 {
			e = fmt.Errorf("published %d", n)
		}
		result <- e
	}()
	select {
	case err := <-result:
		t.Fatalf("second publisher completed before first commit: %v", err)
	case <-time.After(200 * time.Millisecond):
	}
	var visible int
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM evento_salida WHERE comercio_id=$1 AND cursor IS NOT NULL`, c).Scan(&visible); err != nil || visible != 0 {
		t.Fatalf("early visibility=%d: %v", visible, err)
	}
	if err = first.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case err = <-result:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("second publisher did not unblock")
	}
	if err = second.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var min, max int
	if err = pool.QueryRow(ctx, `SELECT min(cursor),max(cursor),count(*) FROM evento_salida WHERE comercio_id=$1`, c).Scan(&min, &max, &visible); err != nil || min != 1 || max != 2 || visible != 2 {
		t.Fatalf("cursors=%d,%d count=%d err=%v", min, max, visible, err)
	}
}

// A failed publication retains the exact event and schedules a retry; no
// administrative credentials are used by the publishing call itself.
func TestPublicationRetriesWithoutDiscard(t *testing.T) {
	if os.Getenv("RUN_INTEGRATION") != "1" {
		t.Skip("requires postgres-test")
	}
	ctx := context.Background()
	dsn := os.Getenv("TEST_ADMIN_DATABASE_URL")
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "postgres-test" || cfg.ConnConfig.Database != "app_resto_test" {
		t.Fatal("refusing non-test database")
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if err = admin.Provision(ctx, pool, "integration_app_password"); err != nil {
		t.Fatal(err)
	}
	migrate(t, dsn, "up")
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	const c = "71000000-0000-4000-8000-000000000001"
	const u = "72000000-0000-4000-8000-000000000001"
	const a = "73000000-0000-4000-8000-000000000001"
	const event = "74000000-0000-4000-8000-000000000001"
	exec(`INSERT INTO comercio(id,nombre,slug) VALUES($1,'Retry','s01-retry')`, c)
	exec(`INSERT INTO usuario(id,nombre,email,password_hash) VALUES($1,'Retry','s01-retry@example.test','hash')`, u)
	exec(`INSERT INTO miembro_comercio(id,comercio_id,usuario_id,rol) VALUES($1,$2,$3,'propietario')`, a, c, u)
	exec(`INSERT INTO auditoria(id,comercio_id,actor_id,accion,entidad,entidad_id) VALUES($1,$2,$3,'comercio.actualizar','comercio',$2)`, event, c, a)
	exec(`UPDATE evento_salida SET siguiente_intento=clock_timestamp()+interval '1 day' WHERE id<>$1 AND cursor IS NULL`, event)
	exec(`CREATE FUNCTION test_s01_publication_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.cursor IS NOT NULL THEN RAISE EXCEPTION 'simulated publication failure'; END IF; RETURN NEW; END $$`)
	exec(`CREATE TRIGGER test_s01_publication_failure BEFORE UPDATE ON evento_salida FOR EACH ROW EXECUTE FUNCTION test_s01_publication_failure()`)
	exec(`SET LOCAL ROLE app_resto_app`)
	var published int
	if err = tx.QueryRow(ctx, `SELECT publicar_eventos(100)`).Scan(&published); err != nil || published != 0 {
		t.Fatalf("failed publication count=%d err=%v", published, err)
	}
	exec(`RESET ROLE`)
	var count, attempts int
	var pending bool
	var delay float64
	if err = tx.QueryRow(ctx, `SELECT count(*),max(intentos),bool_and(cursor IS NULL AND publicado_en IS NULL),max(extract(epoch FROM siguiente_intento-clock_timestamp())) FROM evento_salida WHERE id=$1`, event).Scan(&count, &attempts, &pending, &delay); err != nil {
		t.Fatal(err)
	}
	if count != 1 || attempts != 1 || !pending || delay <= 0 || delay > 1.3 {
		t.Fatalf("retry count=%d attempts=%d pending=%v delay=%f", count, attempts, pending, delay)
	}
	exec(`SET LOCAL ROLE app_resto_app`)
	if err = tx.QueryRow(ctx, `SELECT publicar_eventos(100)`).Scan(&published); err != nil || published != 0 {
		t.Fatalf("early retry published=%d err=%v", published, err)
	}
	exec(`RESET ROLE`)
	exec(`DROP TRIGGER test_s01_publication_failure ON evento_salida`)
	exec(`UPDATE evento_salida SET siguiente_intento=clock_timestamp()-interval '1 second' WHERE id=$1`, event)
	exec(`SET LOCAL ROLE app_resto_app`)
	if err = tx.QueryRow(ctx, `SELECT publicar_eventos(100)`).Scan(&published); err != nil || published != 1 {
		t.Fatalf("retry published=%d err=%v", published, err)
	}
	exec(`RESET ROLE`)
	var cursor int64
	if err = tx.QueryRow(ctx, `SELECT count(*),max(intentos),max(cursor),bool_and(publicado_en IS NOT NULL) FROM evento_salida WHERE id=$1`, event).Scan(&count, &attempts, &cursor, &pending); err != nil {
		t.Fatal(err)
	}
	if count != 1 || attempts != 2 || cursor != 1 || !pending {
		t.Fatalf("recovered count=%d attempts=%d cursor=%d published=%v", count, attempts, cursor, pending)
	}
	exec(`SET LOCAL ROLE app_resto_app`)
	if err = tx.QueryRow(ctx, `SELECT publicar_eventos(100)`).Scan(&published); err != nil || published != 0 {
		t.Fatalf("duplicate published=%d err=%v", published, err)
	}
}
