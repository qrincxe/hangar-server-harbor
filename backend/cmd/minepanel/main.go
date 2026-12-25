// minepanel is the panel service: REST API, background jobs and, in standalone mode, an
// embedded node agent for the machine it runs on.
package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"

	"minepanel/internal/agent"
	"minepanel/internal/panel"
)

func main() {
	cfg := panel.ConfigFromEnv()
	if cfg.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is not set")
	}
	db, err := sql.Open("pgx", cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	db.SetMaxOpenConns(20)
	for i := 0; ; i++ {
		if err = db.Ping(); err == nil {
			break
		}
		if i > 30 {
			log.Fatalf("database is not reachable: %v", err)
		}
		time.Sleep(2 * time.Second)
	}
	if err := panel.Migrate(db); err != nil {
		log.Fatalf("database migration failed: %v", err)
	}
	app := panel.New(cfg, db)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "reset-password":
			if len(os.Args) < 3 {
				log.Fatal("usage: minepanel reset-password <username or email>")
			}
			password, err := app.ResetPassword(ctx, os.Args[2])
			if err != nil {
				log.Fatal(err)
			}
			fmt.Printf("New password for %s: %s\nSign in and change it under Settings.\n", os.Args[2], password)
			return
		case "healthcheck":
			res, err := http.Get("http://127.0.0.1" + cfg.Listen + "/api/v1/health")
			if err != nil || res.StatusCode != http.StatusOK {
				os.Exit(1)
			}
			return
		default:
			log.Fatalf("unknown command %q", os.Args[1])
		}
	}

	// Standalone mode: the agent for this machine runs in-process on a loopback port with a
	// secret that is regenerated on every start and never leaves the process.
	if os.Getenv("DISABLE_LOCAL_NODE") != "1" {
		secret := randomSecret()
		local, err := agent.New(cfg.DataDir, secret, envOr("DOCKER_SOCKET", "/var/run/docker.sock"))
		if err != nil {
			log.Fatalf("local node: %v", err)
		}
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			log.Fatalf("local node: %v", err)
		}
		local.Run()
		go func() { log.Fatal(http.Serve(ln, local.Handler())) }()
		if err := app.RegisterLocal(ctx, "http://"+ln.Addr().String(), secret); err != nil {
			log.Fatalf("local node: %v", err)
		}
	}

	app.Run(ctx)
	srv := &http.Server{Addr: cfg.Listen, Handler: app.Handler(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	log.Printf("minepanel %s listening on %s", panel.Version, cfg.Listen)
	if cfg.SetupToken == "" {
		log.Print("warning: SETUP_TOKEN is empty, so the first administrator cannot be created")
	}
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func randomSecret() string {
	b := make([]byte, 32)
	f, err := os.Open("/dev/urandom")
	if err != nil {
		log.Fatal(err)
	}
	defer f.Close()
	if _, err := f.Read(b); err != nil {
		log.Fatal(err)
	}
	return fmt.Sprintf("%x", b)
}
