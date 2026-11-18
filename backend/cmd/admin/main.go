package main

import (
	"app-resto/backend/internal/admin"
	"app-resto/backend/internal/database"
	"bufio"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"golang.org/x/term"
	"io"
	"os"
	"time"
	_ "time/tzdata"
)

func main() { os.Exit(run()) }
func run() int {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "Uso: admin provision-db | alta | crear-plataforma [opciones]")
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	dsn := os.Getenv("ADMIN_DATABASE_URL")
	if dsn == "" {
		fmt.Fprintln(os.Stderr, "ADMIN_DATABASE_URL es obligatoria")
		return 1
	}
	pool, err := database.Open(ctx, dsn)
	if err != nil {
		fmt.Fprintln(os.Stderr, "No se pudo configurar la conexión administrativa")
		return 1
	}
	defer pool.Close()
	switch os.Args[1] {
	case "provision-db":
		if err := admin.Provision(ctx, pool, os.Getenv("APP_DB_PASSWORD")); err != nil {
			fmt.Fprintln(os.Stderr, "No se pudo provisionar el rol restringido; verificar credenciales y permisos administrativos")
			return 1
		}
		fmt.Println("Rol app_resto_app configurado")
		return 0
	case "crear-plataforma":
		flags := flag.NewFlagSet("crear-plataforma", flag.ContinueOnError)
		name := flags.String("nombre", "", "Nombre del administrador")
		email := flags.String("email", "", "Correo del administrador")
		if err := flags.Parse(os.Args[2:]); err != nil || flags.NArg() != 0 {
			return 1
		}
		id, err := admin.CreatePlatform(ctx, pool, *name, *email, readPassword)
		if err != nil {
			fmt.Fprintln(os.Stderr, "Alta de plataforma rechazada; verificar datos y correo unico")
			return 1
		}
		if err := json.NewEncoder(os.Stdout).Encode(map[string]string{"administrador_id": id}); err != nil {
			return 1
		}
		return 0
	case "alta":
		flags := flag.NewFlagSet("alta", flag.ContinueOnError)
		var in admin.Input
		flags.StringVar(&in.Comercio, "comercio", "", "Nombre del comercio")
		flags.StringVar(&in.Slug, "slug", "", "Slug único")
		flags.StringVar(&in.Sucursal, "sucursal", "", "Primera sucursal")
		flags.StringVar(&in.Nombre, "nombre", "", "Nombre del propietario (ignorado si ya existe)")
		flags.StringVar(&in.Email, "email", "", "Email del propietario")
		flags.StringVar(&in.Moneda, "moneda", "ARS", "Moneda ISO de tres letras")
		flags.StringVar(&in.ZonaHoraria, "zona-horaria", "America/Argentina/Buenos_Aires", "Zona IANA")
		flags.StringVar(&in.Corte, "corte", "00:00", "Corte del día operativo HH:MM")
		if err := flags.Parse(os.Args[2:]); err != nil || flags.NArg() != 0 {
			return 1
		}
		result, err := admin.Alta(ctx, pool, in, readPassword)
		if err != nil {
			fmt.Fprintln(os.Stderr, "Alta rechazada; verificar campos, usuario activo y slug único. No se guardaron cambios.")
			return 1
		}
		if err := json.NewEncoder(os.Stdout).Encode(result); err != nil {
			return 1
		}
		return 0
	default:
		fmt.Fprintln(os.Stderr, "Comando desconocido")
		return 1
	}
}
func readPassword() (string, error) {
	if term.IsTerminal(int(os.Stdin.Fd())) {
		fmt.Fprint(os.Stderr, "Contraseña de la nueva cuenta: ")
		b, err := term.ReadPassword(int(os.Stdin.Fd()))
		fmt.Fprintln(os.Stderr)
		return string(b), err
	}
	reader := bufio.NewReader(io.LimitReader(os.Stdin, 258))
	line, err := reader.ReadString('\n')
	if err != nil && err != io.EOF {
		return "", err
	}
	if len(line) > 257 {
		return "", fmt.Errorf("contraseña demasiado larga")
	}
	for len(line) > 0 && (line[len(line)-1] == '\n' || line[len(line)-1] == '\r') {
		line = line[:len(line)-1]
	}
	return line, nil
}
