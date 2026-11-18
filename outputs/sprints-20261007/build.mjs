import fs from 'node:fs/promises';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';
const out = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
const w = Workbook.create();
const s = w.worksheets.add('Próximos sprints');
const f = w.worksheets.add('Ampliaciones futuras');
const dark='#020617', orange='#D9531E';
function base(sh, range) { sh.showGridLines=false; sh.getRange(range).format.font={name:'Arial',size:10,color:dark}; sh.getRange(range).format.verticalAlignment='center'; }
function title(sh,text) { sh.getRange('A2').values=[[text]]; sh.getRange('A2').format.font={name:'Arial',size:16,bold:true,color:dark}; sh.getRange('A3:J3').format.borders={bottom:{style:'thin',color:orange}}; }
function header(sh,range) { sh.getRange(range).format={fill:dark,font:{name:'Arial',size:10,bold:true,color:'#FFFFFF'},rowHeight:30,horizontalAlignment:'center',verticalAlignment:'center',wrapText:true}; }
base(s,'A1:J29'); base(f,'A1:F21');
title(s,'AppResto · próximos sprints'); s.tabColor=orange;
s.getRange('A4').values=[['Inicio']]; s.getRange('B4').values=[[new Date('2026-10-12T00:00:00Z')]]; s.getRange('B4').setNumberFormat('dd/mm/yyyy');
s.getRange('D4').values=[['Semanas por sprint']]; s.getRange('E4').values=[[2]];
s.getRange('G4').values=[['Plan propuesto al 07/10/2026']];
s.getRange('B4').format.fill='#FFF0C2'; s.getRange('E4').format.fill='#FFF0C2';
s.getRange('E4').dataValidation={rule:{type:'whole',operator:'between',formula1:1,formula2:8}};
s.getRange('A6').values=[['Calendario estimado. Ajustar según capacidad, validación y feriados. Celdas amarillas: editables.']];
s.getRange('A7').values=[['Base actual: organización, acceso, plataforma SaaS y catálogo presentes en código. No se ejecutaron pruebas de la app para este plan.']];
s.getRange('A8').values=[['Cada sprint incluye migraciones, API/OpenAPI, interfaz web y validación de sus reglas. Una secuencia, sin solapamientos.']];
s.getRange('A10:J10').values=[['Sprint','Objetivo','Semanas','Inicio estimado','Fin estimado','Depende de','Estado','Entrega prevista','Criterios de aceptación','Base.md / alcance']];
const rows=[
['S01','Integridad de operaciones','Base actual','Auditoría existente reutilizada; clave_idempotencia y evento_salida. Procesador de outbox y política de reintentos.','Misma clave y contenido recuperan el resultado. Contenido distinto se rechaza. Eventos después del commit y consumidores deduplican. RLS y permisos por comercio/sucursal.','Integridad y comunicación; reglas 1, 7 y 8'],
['S02','Mesas y pedidos','S01','mesa, pedido e item_pedido. UI de salón, mostrador y retiro; cantidades y precios históricos; disponibilidad validada en servidor.','Un pedido abierto por mesa. Cambios con versión esperada. Totales calculados en servidor. Nuevas rondas en el mismo pedido. Anulaciones auditadas y sin cruces entre comercios.','Mesas, pedidos y cocina; reglas 2, 3 y 4'],
['S03','Cocina y entrega','S02','Enviar ítems y consultar pendientes, en preparación, listos y entregados. Avisos por outbox. Confirmación de entrega para mostrador.','Enviar dos veces no duplica. Un ítem enviado conserva cantidad: anular con aviso y crear nueva línea. Consumidores recuperan el estado del servidor tras reconexión.','Mesas, pedidos y cocina; integridad y comunicación'],
['S04','Apertura de caja','S01, S03','caja, sesion_caja y movimiento_dinero. Abrir caja con saldo inicial, consultar sesión y registrar entradas/salidas manuales autorizadas.','Una sesión abierta por caja. Movimiento manual exige motivo. Libro inmutable. Saldo inicial se contabiliza una sola vez. Zona horaria y día operativo coherentes.','Caja y gastos; reglas 3, 8 y 9'],
['S05','Cuentas y cobros','S02, S04','cuenta_venta y pago. Confirmación, pagos parciales, varios medios, vuelto, reembolso autorizado y cierre comercial.','Confirmar congela consumos. Cobros no superan saldo. Reembolso no supera cobro disponible y conserva medio. Pago, movimiento, auditoría, idempotencia y evento son atómicos. Cierre con saldo cero.','Venta y cobro; reglas 4 a 7'],
['S06','Gastos y cierre de caja','S04, S05','gasto. Registrar solo gastos pagados; resumen por medio, efectivo esperado, declarado y diferencia; compensaciones autorizadas.','Cada gasto genera un movimiento. Esperado = inicial + movimientos de efectivo. No duplicar pagos/gastos en caja. Caja cerrada no recibe movimientos. Compensación en sesión abierta y vinculada al original.','Caja y gastos; reglas 7, 8, 9 y 10'],
['S07','Ticket interno','S05, S06','Vista e impresión desde navegador del ticket de cuenta confirmada con ítems y pagos. Reimpresión del mismo ticket.','Descripción y precio históricos. Número único por sucursal. Reimprimir no cobra ni crea otra venta. Se identifica como ticket interno; la emisión fiscal sigue en el mecanismo externo del comercio.','Venta y cobro; límites explícitos'],
['S08','Stock simple de reventa','S03, S05','movimiento_stock. Entradas, ajuste inicial, salidas de venta y reversión autorizada. Integrar descuento al enviar o confirmar entrega.','Existencia = suma de movimientos. Bloqueo por variante/sucursal. Una salida por ítem; sin stock negativo por carreras. Reposición vinculada no supera salida. Anular o reembolsar no repone automáticamente.','Stock simple; reglas 1, 7 y 8'],
['S09','Carta QR y reportes','S05, S06, S08','Carta pública de consulta con catálogo disponible por local. Reportes de ventas, cobros/reembolsos, gastos y productos vendidos.','QR respeta precios y disponibilidad de la sucursal y no expone datos internos. Ventas desde cuentas/ítems; cobros desde pagos; caja desde movimientos. Días de venta y cobro separados. Sin reporte de utilidad real.','Qué permite vender; reglas 9 y 10'],
['S10','Piloto del circuito completo','S01 a S09','Piloto inicial con una sucursal y una caja por comercio. Corregir fallas, documentar operación y preparar respaldo/restauración y despliegue.','Demostrar pedido → cocina/entrega → cobro → ticket → cierre y stock. Validar roles, aislamiento, concurrencia y reintentos. Ensayar restauración y registrar aceptación del comercio antes de ampliar.','Orden de desarrollo sugerido; propuesta de cierre del plan']
];
s.getRange('A11:J20').values=rows.map(r=>[r[0],r[1],null,null,null,r[2],'Pendiente',r[3],r[4],r[5]]);
for(let i=11;i<=20;i++) {
 s.getRange(`C${i}`).formulas=[['=$E$4']];
 s.getRange(`D${i}`).formulas=[[i===11?'=$B$4':`=E${i-1}+1`]];
 s.getRange(`E${i}`).formulas=[[`=D${i}+C${i}*7-1`]];
 if(i%2===0)s.getRange(`A${i}:J${i}`).format.fill='#F3F4F6';
}
s.getRange('D11:E20').setNumberFormat('dd/mm/yyyy');
s.getRange('G11:G20').format.fill='#FFF0C2';
s.getRange('G11:G20').dataValidation={rule:{type:'list',values:['Pendiente','En curso','Bloqueado','Completado']}};
for(const [state,color] of [['Completado','#DCFCE7'],['En curso','#DBEAFE'],['Bloqueado','#FEE2E2']]) s.getRange('G11:G20').conditionalFormats.add('containsText',{text:state,format:{fill:color}});
s.getRange('A11:J20').format.rowHeight=82; s.getRange('B11:J20').format.wrapText=true;
s.getRange('H11:J20').format.verticalAlignment='top'; header(s,'A10:J10');
s.tables.add('A10:J20',true,'SprintsPlan').style='TableStyleLight1'; header(s,'A10:J10'); s.freezePanes.freezeRows(10); s.freezePanes.freezeColumns(2);
s.getRange('A22').values=[['Duración total (semanas)']]; s.getRange('C22').formulas=[['=SUM(C11:C20)']];
s.getRange('D22').values=[['Fin del plan']];s.getRange('E22').formulas=[['=E20']];s.getRange('E22').setNumberFormat('dd/mm/yyyy');
s.getRange('F22').values=[['Completados']];s.getRange('G22').formulas=[['=COUNTIFS(G11:G20,"Completado")']];
s.getRange('A24').values=[['Fuentes y supuestos']];s.getRange('A24').format.font.bold=true;
s.getRange('A25').values=[['Fuente principal: Docs/Base.md, incluidas las 22 tablas de negocio y 3 de plataforma SaaS.']];
s.getRange('A26').values=[['Estado actual contrastado con README.md, backend/migrations y rutas de backend/internal/httpapi.']];
s.getRange('A27').values=[['Cantidad, duración y fechas de sprints son una propuesta; Base.md define el alcance y el orden general. Sin capacidad ni velocidad histórica confirmadas.']];
s.getRange('A28').values=[['Primera versión: una cuenta por pedido, cobros electrónicos manuales, disponibilidad manual de elaborados y stock solo de reventa.']];
s.getRange('A29').values=[['Sin facturación fiscal integrada, división de cuentas, recetas, pagos integrados ni offline en estos sprints. Las ampliaciones tienen hoja propia.']];
const widths=[10,29,12,20,20,19,17,58,72,32];widths.forEach((v,i)=>s.getRange(`${String.fromCharCode(65+i)}1:${String.fromCharCode(65+i)}29`).format.columnWidth=v);
s.getRange('A4:J8').format.rowHeight=23; s.getRange('A24:J29').format.rowHeight=23;
title(f,'AppResto · ampliaciones posteriores');
f.getRange('A4').values=[['Fuera de la primera versión. Orden orientativo, sin fechas ni duración comprometidas; validar después del piloto.']];
f.getRange('A5').values=[['Fuente: Docs/Base.md, «Qué se pospone y cómo se incorpora». Dependencias propuestas para planificar la evolución.']];
f.getRange('A7:F7').values=[['ID','Módulo','Ampliación prevista','Requisito previo','Estado','Decisión antes de planificar']];
const future=[
['F01','Permisos','Roles configurables y acceso por sucursal','S10; organización y acceso','Definir matriz de permisos y migración de roles fijos.'],
['F02','Suscripciones SaaS','Planes, suscripciones, cuotas y cobro automático','S10; administración de plataforma','Definir planes, límites y ciclo de suspensión sin perder datos.'],
['F03','Clientes','Clientes, direcciones, cuenta corriente y fidelización','S10; pedidos y cobros','Separar identificación de cliente, crédito y fidelización en entregas.'],
['F04','Cocina e impresión','Sectores, envíos, comandas y cola persistente de impresión','S03, S07, S10','Validar flujo real y equipos; definir agente local y recuperación.'],
['F05','División de cuentas','Asignación de ítems y aplicaciones de pagos','S05, S10','Definir reparto, redondeo, concurrencia y relación entre cuentas y pagos.'],
['F06','Facturación fiscal','Configuración fiscal, comprobantes e intentos de emisión','S05, S07, S10','Relevar mecanismo fiscal requerido; emisión y reintentos sin volver a cobrar.'],
['F07','Inventario avanzado','Insumos, depósitos, recetas versionadas, producción y lotes','S08, S10','Definir unidades, consumo, trazabilidad y costos antes de ampliar el modelo.'],
['F08','Compras','Proveedores, recepciones, documentos, deuda y pagos','S06, S08, S10','Separar recepción de stock, documento, deuda y pago.'],
['F09','Delivery','Entrega, direcciones, zonas y repartidores','S02, S03, S10; direcciones de F03','Definir zonas, costos de entrega y estados de reparto.'],
['F10','Pedidos y cobro online','Carrito, pedidos y cobro online desde la web','S05, S09, S10','Elegir integración de pago y validar webhooks, confirmación e idempotencia.'],
['F11','Offline','Diario SQLite, sincronización, conflictos y agente local','S01 a S10 estabilizados','Definir operaciones offline permitidas y resolución de conflictos de dinero/stock.'],
['F12','Finanzas','Cuentas financieras, transferencias y conciliación','S05, S06, S10','Definir saldos financieros y conciliación separados de la caja operativa.']
];
f.getRange('A8:F19').values=future.map(r=>[r[0],r[1],r[2],r[3],'Pospuesto',r[4]]);
f.getRange('A8:F19').format.rowHeight=55;f.getRange('B8:F19').format.wrapText=true;
f.getRange('C8:F19').format.verticalAlignment='top';
for(let i=8;i<=19;i++)if(i%2===0)f.getRange(`A${i}:F${i}`).format.fill='#F3F4F6';
f.getRange('E8:E19').format.fill='#FFF0C2';f.getRange('E8:E19').dataValidation={rule:{type:'list',values:['Pospuesto','Por definir','Priorizado']}};
[9,26,54,40,16,65].forEach((v,i)=>f.getRange(`${String.fromCharCode(65+i)}1:${String.fromCharCode(65+i)}21`).format.columnWidth=v);
header(f,'A7:F7');f.tables.add('A7:F19',true,'FuturePlan').style='TableStyleLight1';header(f,'A7:F7');f.freezePanes.freezeRows(7);f.freezePanes.freezeColumns(2);
w.recalculate();
console.log((await w.inspect({kind:'table',range:"'Próximos sprints'!A11:G12",include:'values,formulas',tableMaxRows:2,tableMaxCols:7})).ndjson);
console.log((await w.inspect({kind:'table',range:"'Próximos sprints'!C22:G22",include:'values,formulas',tableMaxRows:1,tableMaxCols:5})).ndjson);
console.log((await w.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!',options:{useRegex:true,maxResults:20},summary:'Errores de fórmulas'})).ndjson);
for(const [sheetName,range,name] of [['Próximos sprints','A1:G13','sprints'],['Próximos sprints','H10:J12','detalle'],['Ampliaciones futuras','A1:F11','futuro']]) {
 const blob=await w.render({sheetName,range,scale:1,format:'png'}); await fs.writeFile(`${out}/${name}.png`,new Uint8Array(await blob.arrayBuffer()));
}
await (await SpreadsheetFile.exportXlsx(w)).save(`${out}/AppResto_Proximos_Sprints.xlsx`);
console.log('Excel exportado.');
