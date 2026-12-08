<div align="center">

<img src="frontend/Visual/image.png" alt="" width="72" height="72">

# Comandante

**Software para restaurantes: mesas, cocina, caja y stock de varios locales en una sola plataforma.**

[![CI](https://github.com/MoraJuan/Comandante/actions/workflows/ci.yml/badge.svg)](https://github.com/MoraJuan/Comandante/actions/workflows/ci.yml) ![Go](https://img.shields.io/badge/Go-1.25-00ADD8?logo=go&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17_con_RLS-4169E1?logo=postgresql&logoColor=white) ![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-estricto-3178C6?logo=typescript&logoColor=white) [![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)

[Qué hace](#qué-hace) · [Cómo está hecho](#cómo-está-hecho) · [Probarlo](#probarlo-en-local) · [Desarrollo](Docs/DESARROLLO.md) · [Arquitectura](backend/ARCHITECTURE.md) · [Estado](#estado)

</div>

<br>

<img src="Docs/capturas/mesas.png" alt="El plano del salón Principal de La Esquina: mesas libres en verde y ocupadas en naranja, con comensales y total de cada una">

<p align="center"><sub>El plano del salón muestra qué mesas están libres, cuáles ocupadas y cuánto lleva consumido cada una.</sub></p>

## Por qué existe

Un restaurante necesita que el mozo, la cocina y la caja miren lo mismo. Si la comanda se pierde, si dos personas cobran la misma mesa o si el dueño tiene que estar en el local para saber cuánto se vendió, el sistema no sirve. Comandante se ordena alrededor de tres reglas:

1. **Cada cosa se carga una vez.** El mozo confirma la ronda y aparece en cocina; cocina la marca lista y el mozo lo ve; la caja cobra sobre lo que se confirmó.
2. **La plata no se pierde ni se duplica.** Cada cobro, anulación y movimiento de caja queda auditado, y un reintento por un corte de red no duplica nada.
3. **Un dueño, varios locales.** Un mismo comercio maneja todas sus sucursales con una carta compartida y precios propios de cada local, y la plataforma aloja muchos comercios aislados entre sí.

## Qué hace

| | |
| --- | --- |
| <img src="Docs/capturas/atencion.png" alt="Panel lateral de la Mesa 1: total de la atención, cliente, nueva ronda y botones para solicitar cuenta, cobrar y dividir"> | <img src="Docs/capturas/cocina.png" alt="Pantalla de cocina con la comanda de la Mesa 1 y sus platos pendientes"> |
| **Atención de mesas.** Desde el plano se abre la mesa, se cargan comensales y mozo, se arma la ronda (que se guarda en el servidor mientras se edita) y se confirma. También hay pedidos de mostrador y para retirar. | **Cocina.** Las rondas confirmadas llegan como comandas, ordenadas por hora y filtrables por sector. Cada plato pasa de pendiente a en preparación, listo y entregado. |
| <img src="Docs/capturas/catalogo.png" alt="Catálogo de la sucursal con productos, categoría, tipo y precio"> | <img src="Docs/capturas/caja.png" alt="Caja con la sesión abierta, saldo inicial, efectivo esperado y el formulario de ingresos y egresos"> |
| **Carta.** Categorías, productos elaborados o de reventa, combos, presentaciones y modificadores, compartidos por todo el comercio. Cada sucursal fija su precio y disponibilidad. | **Caja.** Apertura con saldo inicial, ingresos y egresos con motivo, efectivo esperado y cierre con arqueo. Los cobros pueden ser parciales, combinar medios de pago o dividirse. |

Además: [historial de ventas](Docs/capturas/ventas.png) con filtros por canal, estado y fecha; reembolsos y gastos; stock con insumos y recetas; clientes, proveedores y compras; roles de propietario, encargado, cajero, mozo y cocina; pantallas que se actualizan solas cuando otro usuario cambia algo; y un panel para el dueño de la plataforma que da de alta y suspende comercios.

## Cómo está hecho

La decisión que ordena todo: **la base de datos es la que separa a un comercio de otro, no solo el código.** Cada consulta corre dentro de una transacción que le dice a PostgreSQL qué usuario y qué comercio la hace, y las políticas de Row-Level Security no dejan ver ni tocar nada ajeno.

```mermaid
flowchart LR
    subgraph Navegador
        UI["React 19<br/>mesas, cocina, caja"]
    end
    UI -- "mismo origen<br/>cookie + CSRF" --> Nginx["Nginx<br/>(web)"]
    Nginx -- "/api" --> API["API Go<br/>monolito modular"]
    API -- "una transacción<br/>por solicitud" --> PG[("PostgreSQL<br/>RLS por comercio")]
    PG -- "outbox de eventos" --> Worker["Worker<br/>de eventos"]
    Worker -.-> API
    API -. "eventos del comercio" .-> UI
```

Cómo se resuelven los problemas típicos de un sistema de restaurante:

- **Nada se cobra dos veces.** Las escrituras aceptan una `Idempotency-Key`: si la red se corta y el cliente reintenta, la API devuelve la misma respuesta en vez de repetir la operación.
- **Dos personas no pisan la misma cuenta.** Pedidos y cuentas llevan versión; si alguien cambió la mesa mientras otro la editaba, el segundo recibe un conflicto y su borrador se conserva.
- **Todo queda registrado.** La operación, su auditoría y el evento que avisa a las demás pantallas se confirman en la misma transacción.
- **La plata va en decimales exactos.** Importes en `numeric(19,4)` y cantidades en `numeric(20,6)`; ningún monto pasa por un `float`.
- **La API no tiene llaves de más.** Se conecta con un rol de base sin privilegios administrativos y se niega a arrancar si le dan uno que los tenga.

El detalle de cada módulo, las reglas de dependencias y el flujo de una solicitud están en [backend/ARCHITECTURE.md](backend/ARCHITECTURE.md). El modelo de datos está en [Docs/Base.md](Docs/Base.md) y el recorrido de una mesa, de la apertura al cobro, en [Docs/Flujo_Mesas_Pedidos.md](Docs/Flujo_Mesas_Pedidos.md).

## Stack

| Parte | Tecnología |
| --- | --- |
| API | Go 1.25 con `net/http`, pgx v5 |
| Base de datos | PostgreSQL 17 con Row-Level Security; migraciones con goose y consultas tipadas con sqlc |
| Web | React 19, React Router 7, TypeScript y Vite, servida por Nginx |
| Tests | `go test` (unitarios e integración contra PostgreSQL) y Playwright con axe-core |
| Infraestructura | Docker Compose, imágenes fijadas por digest y runtime distroless |

## Probarlo en local

Hace falta Docker Desktop. No hace falta instalar Go ni PostgreSQL.

```powershell
git clone https://github.com/MoraJuan/Comandante.git
cd Comandante
Copy-Item .env.example .env

docker compose up -d --wait postgres
docker compose build tools
docker compose run --rm --no-deps tools go run ./cmd/admin provision-db
docker compose run --rm --no-deps tools goose up
docker compose --profile web up --build -d --wait api web
```

La instalación arranca vacía, sin usuarios. Creá tu comercio y su propietario (el comando pide la contraseña):

```powershell
docker compose run --rm tools go run ./cmd/admin alta --comercio "Mi Restaurante" --slug mi-restaurante --sucursal Principal --nombre "Tu nombre" --email vos@example.com
```

Abrí http://localhost:5173, entrá con ese email, elegí la sucursal y tocá **Abrir software**. Para empezar a atender: cargá la carta en **Catálogo**, armá el plano en **Salones y mesas** y abrí la caja en **Caja**.

```powershell
docker compose run --rm --no-deps tools go test -race ./...   # tests del backend
cd frontend; npm.cmd ci; npx.cmd playwright test -c playwright.mock.config.ts   # tests de la web
```

Variables de entorno, el panel de plataforma, la integración contra PostgreSQL y cómo agregar migraciones: [Docs/DESARROLLO.md](Docs/DESARROLLO.md).

## Estructura

```
backend/
├── cmd/          api (el servidor) y admin (alta de comercios, rol de base, administradores)
├── internal/     Módulos: auth, organization, catalog, orders, inventory, parties, platform
├── migrations/   Migraciones goose
├── queries/      SQL fuente de sqlc
└── api/          Contrato OpenAPI
frontend/
├── src/features/ Pantallas por dominio: mesas, cocina, caja, catálogo, stock, clientes, plataforma
└── tests*/       Playwright contra la API real y con API simulada
Docs/             Modelo de datos, flujos, lineamientos de UI y guía de desarrollo
```

## Estado

Comandante está en desarrollo activo: todo lo de las capturas funciona hoy. Lo que todavía no tiene:

- Factura electrónica: el ticket es interno y convive con el sistema fiscal que ya use el comercio.
- Pasarelas de pago integradas. Los cobros con tarjeta o billetera se registran a mano después de comprobarlos.
- Impresoras de comandas, reportes consolidados, registro público y recuperación de contraseña por mail.

## Contribuir

Cada cambio llega a `main` por un pull request, y CI tiene que pasar: vet, build y tests del backend, `sqlc diff` y typecheck, build y Playwright del frontend. Si tocás SQL, regenerá sqlc y subí el código generado. Código, commits e issues van en español. Los pasos completos están en [Docs/DESARROLLO.md](Docs/DESARROLLO.md).

## Autor

Hecho por [Juan Cruz Mora](https://github.com/MoraJuan). Distribuido bajo la [licencia MIT](LICENSE).
