# Frontend Comandante

Interfaz web en React, Vite y TypeScript para organización, acceso y operación gastronómica por sucursal. La interfaz está en español y se adapta a escritorio y móvil.

## Pantallas y funciones

- Ingreso con correo y contraseña, recuperación de sesión al recargar y cierre de sesión.
- Selección de comercio con el rol vigente del usuario.
- Datos del comercio: consulta para empleados; edición de nombre, razón social y CUIT para propietarios.
- Sucursales: consulta y búsqueda; creación, edición, desactivación y reactivación para propietarios. Los empleados ven las activas.
- Empleados: lista y búsqueda, cuenta nueva o vinculación de cuenta existente, cambio de rol y desactivación/reactivación. El propietario está protegido.

- Espacio gastronómico por sucursal: entrada desde una sucursal activa, contexto visible, cambio de sucursal y vuelta a la administración del comercio.
- Catálogo: categorías ordenadas, productos elaborados/reventa y presentaciones compartidos por comercio; precios y disponibilidad propios de la sucursal. Alta, edición, desactivación y reactivación para propietarios y encargados; consulta para los otros roles.
- Búsqueda por nombre o presentación, filtros por categoría y disponibilidad, ofertas sin configurar y manejo de errores sin perder el formulario.
- Mesas y pedidos por sucursal: listado de pedidos con filtros accesibles por estado y canal; creación de salón, mostrador y retiro; edición de datos e ítems, anulación y cancelación con motivo, versión e idempotencia. Cocina puede consultar, pero no crear ni editar; solo propietario y encargado pueden cancelar o anular. La API aplica la autorización.
- Cambios de pedido conservan el borrador si el servidor responde conflicto (409); la recarga explícita permite revisar la versión actualizada.

Salones y Mesas permite configurar el plano por sucursal y atender desde un panel lateral: comensales, búsqueda de productos, borrador persistido y confirmación de rondas independientes. Cocina muestra comandas digitales y sus estados. Caja permite abrir una sesión; Cobros confirma la cuenta y registra pagos parciales/combinados, liberando la mesa al cerrar con saldo cero. Los registros y permisos se validan en el servidor.

Gastos, reportes y stock siguen pendientes. Tampoco hay carga de imágenes, impresoras integradas ni pasarelas de pago. El alta inicial de comercio y propietario se realiza desde plataforma o con el comando administrativo del README principal. Esta interfaz no implementa registro público, recuperación de contraseña ni envío de invitaciones.

## Ejecutar con Docker

Desde la raíz del proyecto, con Docker Desktop iniciado y `.env` configurado:

```powershell
docker compose up -d --wait postgres
docker compose build tools
docker compose run --rm --no-deps tools go run ./cmd/admin provision-db
docker compose run --rm --no-deps tools goose up
docker compose --profile web up --build -d --wait api web
```

Abrir **http://localhost:5173**. Usar una cuenta creada por el administrador o por el propietario. No se cargan datos de ejemplo automáticamente.

`web` sirve el build mediante Nginx sin privilegios y dirige `/api` a la API. Las cookies, Origin y CSRF funcionan bajo el mismo origen. El puerto de la web se publica exclusivamente en localhost. Si se cambia, agregar el nuevo origen exacto a `ALLOWED_ORIGINS` y recrear la API. No ejecutar Vite y el contenedor web en el mismo puerto al mismo tiempo.

```powershell
docker compose --profile web stop web api postgres
```

## Desarrollo con Node

Requisito: Node 22.12 o superior; se verificó con Node 24.13.0. Iniciar PostgreSQL y la API como indica el README principal. Si `web` está usando el puerto 5173, detenerlo primero.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Abrir http://localhost:5173 o http://127.0.0.1:5173. Vite dirige `/api` a `http://127.0.0.1:8080`; preserva el Origin del navegador. Si la API usa otro puerto, definir `API_PROXY_TARGET` antes de iniciar Vite. Esa variable configura el proxy del servidor de desarrollo; no se expone como credencial al cliente.

`ALLOWED_ORIGINS` debe incluir los orígenes usados. `.env.example` y los valores locales de desarrollo incluyen localhost y 127.0.0.1 en el puerto 5173. En producción se requiere HTTPS y un proxy que sirva frontend y API bajo un único origen; no se habilita CORS.

## Estructura

```text
src/app/                   Composición, rutas, navegación y estilos
src/features/auth/         Sesión e ingreso
src/features/organization/ API tipada, comercios, sucursales y empleados
src/shared/api/            Fetch, errores y CSRF en memoria
src/shared/hooks/          Lecturas cancelables y reintentos
src/shared/ui/             Diálogo accesible, carga y mensajes
tests/                     Flujos Playwright contra PostgreSQL real
tests-mock/                Flujos Playwright con respuestas HTTP simuladas
```

Los componentes no acceden directamente a PostgreSQL. Los servicios de la funcionalidad usan el cliente HTTP compartido. La cookie de sesión es HttpOnly; el token CSRF vive solo en memoria y se recupera con `GET /auth/session`. No se guardan sesiones, tokens, contraseñas ni datos del comercio en localStorage.

Cada página está ligada al comercio seleccionado y cancela sus lecturas al cambiar de pantalla. Las escrituras pendientes deshabilitan el formulario. Un `401` limpia la sesión visible; un `403` de organización refresca los accesos. Los roles recuperados de la API determinan qué controles mostrar; el servidor autoriza cada solicitud.

La migración `00002_roles_en_comercios.sql` permite consultar exclusivamente las pertenencias propias en contexto global. `/comercios` y `/auth/session` incluyen `rol` para cada comercio accesible; se conserva el resto del contrato.

## Pruebas

```powershell
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd test
```

`npm test` exige Docker Desktop. Prepara únicamente `postgres-test/app_resto_test`, aplica y revierte migraciones, crea fixtures sintéticos y levanta una API aislada en 18080. Vite usa 5174 y el build Nginx se verifica en 5175. El alta de fixtures nunca utiliza `ADMIN_DATABASE_URL` de desarrollo. Los contenedores de prueba se detienen al finalizar.

No ejecutar esta suite y la integración Go simultáneamente: comparten la base desechable. Los puertos 18080, 5174 y 5175 y los nombres `app-resto-web-test-api` y `app-resto-web-test-nginx` deben estar libres. Las capturas, trazas y reporte se guardan en `test-results/` y `playwright-report/`, excluidos de Git.

Referencias del stack: [Vite](https://vite.dev/guide/) y [React](https://react.dev/learn/creating-a-react-app). Ver [evidencia de verificación](VERIFICACION.md).

## Panel de plataforma

`/plataforma` tiene su propio proveedor de sesión, cliente API y componentes en `features/platform`. Comparte estilos, feedback, modal y primitivas HTTP con el panel de comercios. Los tokens CSRF viven en memoria, separados por cliente; no se guardan credenciales ni datos de negocio en almacenamiento del navegador. El listado es paginado y obtiene búsqueda y filtros desde el servidor. El detalle permite cambios de estado con confirmación y motivo.

Para crear la cuenta inicial y aplicar migraciones, seguir el apartado Administración del SaaS del README principal. Las pruebas del panel provisionan usuarios sintéticos exclusivamente en `app_resto_test`.


## Navigation spaces

Administration keeps commerce, branch and employee management together. Active branches expose **Abrir software**. The restaurant software has an orange sidebar with grouped future modules marked **Próximamente**, disabled without routes. **Cambiar sucursal** and **Volver a administración** return to the current commerce branch list. Breadcrumbs preserve the current context. On mobile, **Menú** expands the navigation.

Catalog views use `?vista=productos|categorias`; Products is the default for absent or unknown values. Reload and browser history preserve the selected view. Categories, products and presentations remain shared across the commerce; prices and availability remain specific to the selected branch.
