# Próximos apartados para estabilizar el ERP

## Cierre solicitado el 03/11/2026

Se congeló el alcance por indicación del usuario y se actualizó la aplicación local en `http://localhost:5173`. API, web y PostgreSQL quedaron saludables; web y readiness de API respondieron HTTP 200. Se aplicaron las migraciones 00008–00013 y se guardó un respaldo previo en la carpeta temporal `AppResto-backups` del usuario.

Validación de cierre ejecutada: SQLC regenerado, `go test ./...` satisfactorio, integración focalizada HTTP de pedidos con `-race` satisfactoria, build Docker de API/web y smoke frontend dirigido 4/4. La última corrida completa de interfaz quedó en 12/21: no se declara validación integral ni cumplimiento completo hasta el apartado 10.

Pendientes conocidos: terminar y recuperar en la interfaz los contratos de descripción/orden de salones, tamaño de mesas y configuración de grupos/modificadores; corregir los fixtures/selectores E2E y repetir sus recorridos afectados. Los controles que invocaban contratos incompletos se retiraron del cierre. Se mantienen los cambios financieros, stock, recetas y clientes/proveedores disponibles, sin certificarlos como una versión de producción estable.

Estos pasos complementan el alcance operativo hasta clientes y proveedores. No representan funcionalidades ya implementadas ni pruebas ya ejecutadas.

1. **Conciliación y reportes (apartado 11).** Separar ventas, cobros, propinas, movimientos de caja y compras recibidas. Cada cifra debe permitir consultar sus operaciones de origen. Comparar períodos con pagos parciales, traslados y cierres de caja.
2. **Permisos y aislamiento (apartado 12).** Mantener una matriz de acciones por rol y pruebas HTTP negativas por negocio y sucursal. Revisar especialmente cancelaciones, ajustes de stock, traslados y movimientos manuales de caja.
3. **Pruebas de regresión del circuito completo.** Automatizar apertura, rondas adicionales, cocina, cuentas divididas, traslado, pagos combinados, cierre, persistencia y consumo único de inventario. Probar dos usuarios concurrentes y reintentos de solicitudes.
4. **Recuperación de datos.** Definir copias de seguridad, retención y responsables. Probar una restauración en un entorno separado y documentar tiempos de recuperación. Una copia sin restauración comprobada no certifica recuperación.
5. **Despliegues y migraciones.** Ejecutar primero las migraciones sobre una copia de ensayo, conservar respaldo y comprobar compatibilidad API/interfaz. No revertir migraciones borrando historia financiera; usar recuperación o migración compensatoria cuando corresponda.
6. **Operación y observabilidad.** Registrar identificadores de solicitud, errores y origen de operaciones sin exponer credenciales o datos privados. Vigilar disponibilidad, tiempos de respuesta, fallas de base de datos y retrasos de actualización entre módulos.
7. **Prueba piloto en restaurante.** Validar computadora y tablet con personal de salón, cocina y caja. Medir tareas concretas: abrir mesa, añadir una ronda, encontrar un cobro y cerrar un turno. Corregir bloqueos operativos antes de agregar integraciones avanzadas.

## Condición para una versión estable

El circuito principal debe pasar en una base aislada, mantenerse después de recargar, conciliar importes y respetar permisos. El despliegue debe identificar su versión y disponer de una recuperación comprobada. Los resultados y limitaciones se registran por versión, sin reemplazar pruebas reales por respuestas simuladas.
