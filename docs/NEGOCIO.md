# Modelo de negocio y procesos

Lo que hace el libro `PROGRAMACION_GRANEL_<MES>_<AÑO>.xlsx` de VGR Italcol del Norte, leído del archivo de diciembre de 2026. El panel reproduce estas reglas.

## Qué se controla

Italcol importa materia prima a granel (maíz, torta de soya, destilado, gluten, salvado de arroz) que llega en motonave a puertos de la Costa Caribe. Desde el puerto, transportadoras contratadas la llevan en tractomula a la planta. El libro coordina ese traslado:

1. **Orden:** compras emite una orden de transporte por motonave, BL y transportadora, con los kilos a mover.
2. **Cargue:** se programa día a día cuántos vehículos de cada transportadora cargan en el puerto para cada orden.
3. **Descargue:** la planta registra cada carro que llega (placa, peso, remesa) y se asigna a su orden.
4. **Estado:** se compara lo pedido con lo que llegó para saber qué orden está completa, en proceso o pendiente.

Un vehículo equivale a **35.000 kg** (parámetro en LISTAS!B5).

## Datos maestros (hoja LISTAS)

| Lista | Valores en diciembre 2026 |
|---|---|
| Transportadoras | IMPOCOMA, TTCARGA, TRANSOLICAR, OKENDO, TLSCARGA, COVOLCO, CONTRASUR, TRANSBASILOS, MULTINEXA, LANCARGO, FORTIA |
| Productos | MAIZ, TORTA, DESTILADO, GLUTEN, SALVADO |
| Puertos | RIVERPORT, TRADEMAR, PALERMO y COMPAS (Barranquilla); OPERLOG (Santa Marta) |
| Equivalencias (K:L) | Razón social que usa el puerto en sus reportes → nombre corto de la transportadora. Ejemplo: "TTC GRANEL" y "TRANSPORTES TERRESTRES DE CARGA LTDA" → TTCARGA |

## Cómo avisa el panel

La pantalla **Pendientes** junta lo que falta resolver, cada caso con su motivo: órdenes sin carros o incompletas, carros de los reportes de puertos esperando una orden, descargues SIN ORDEN o que EXCEDEN su orden, cargues con orden no registrada o sin transportadora, cédulas que no están en Conductores y documentos vencidos de conductores con descargues en los últimos 30 días. No es un registro de avisos: se recalcula con los datos de ahora y un caso desaparece cuando se resuelve.

## Hojas y procesos

### ÓRDENES

Una fila por orden: número, puerto, producto, motonave, BL, importación (código `VGRG…`, o SALDOS, DEVOLUCION, PRESTAMO), transportadora, kilos y vehículos.

- Vehículos = `ROUNDUP(kilos / 35.000)`.
- Una orden con "ANUL" en observaciones queda ANULADA; con "CERRADA", queda cerrada a mano.
- Las columnas J y K se usan a mano como "llegaron" y "faltan" (J + K = vehículos pedidos), y L como comentario. El encabezado solo dice OBSERVACIONES.

### Orden desde imagen (panel)

Las órdenes llegan al correo como captura de la "Orden de entrega bodega externa". En Órdenes, **Leer orden desde imagen** (o pegar la captura con Ctrl + V) lee la imagen en el navegador y llena un formulario que se revisa antes de guardar:

| Campo | De dónde sale en la captura |
|---|---|
| Orden | Documento: `501-RIP-00003216` → 3216 |
| Puerto | Señores (COMPAS, RIVERPORT…) → nombre de LISTAS |
| Producto | Descripción → producto de LISTAS (TORTA DE SOYA AMERICANA → TORTA) |
| Transportadora, motonave, BL, importación | Notas: `COVOLCO : M/N NM SAKURA : BL25 : VGRG000253` |
| Kilos | Total de la tabla |
| Vehículos | Kilos ÷ 35.000, redondeado hacia arriba |

Correcciones automáticas, que el formulario muestra como aviso:

- Puerto que no está en LISTAS (por ejemplo "VGR PUERTO BQUILLA"): se toma de los Cargues que ya tienen ese número de orden.
- Motonave casi igual a una que ya existe en Órdenes o Descargues (la captura dice OUT PARIS y los descargues UOT PARIS): se usa la existente, para que el RIP asigne los carros.
- Transportadora mal leída (TICARGA): se usa la más parecida de LISTAS. Importación con un dígito de más: se usa la que tiene el formato VGRG + 6 dígitos.

### PROGRAMACION DE CARGUES

Bloques semanales. En cada bloque se escribe el lunes (columna E) y hay un cuadro por día de lunes a sábado con: vehículos, kilos (= vehículos × 35.000), transportadora, producto, orden, lote (`BL-MOTONAVE-n`), puerto y cumplimiento (texto libre: "cumple", "falta 2", "no cumple"). El archivo de diciembre trae 10 bloques, del 23/11/2026 al 25/01/2027.

En el panel solo se escriben la **orden** y los **vehículos**. Transportadora, producto (con el nombre de LISTAS), puerto y lote salen de la orden registrada; los kilos, de vehículos × 35.000. El lote se copia del último cargue con la misma motonave y BL (el número final lo pone el equipo); la primera vez se arma BL + 7 letras de la motonave + "-1". Si la orden aún no está registrada, el cargue queda en rojo y sus campos se llenan cuando se registre.

**BASE CARGUES** (oculta) aplana los cuadros en una tabla fecha / vehículos / kilos / transportadora / producto / orden / lote / puerto, que alimentan CONSULTA, RESUMEN e INICIO.

### PROGRAMACION DE DESCARGUES

Un carro por fila, tal como llega del reporte del puerto: PTM, TIS, puerto, fecha de salida, placa, turno, fecha y hora de descargue, peso, artículo, transportadora (razón social), motonave (`NOMBRE:n`), BL, remesa y datos del conductor y del vehículo.

**RIP (ORDEN)**, columna A, se calcula solo:

1. Clave = puerto (sin espacios) + motonave (antes de `:`) + BL + transportadora (traducida con las equivalencias).
2. Se buscan las órdenes con la misma clave, en el orden en que están en ÓRDENES.
3. Los carros de esa clave se ordenan por fecha de salida de puerto y se van llenando las órdenes según sus vehículos: los primeros N van a la primera orden, los siguientes a la segunda.
4. Sin orden que coincida: **SIN ORDEN**. Más carros que vehículos pedidos: **EXCEDE ORDEN**.

Columnas auxiliares AC:AF: motonave limpia, transportadora traducida, órdenes que coinciden y placa repetida.

### Reportes de puertos (panel)

Cada puerto manda un Excel semanal con los carros que despachó. En Descargues, **Reportes de puertos** guarda el reporte en el puerto que el usuario elija (el nombre del archivo cambia, por eso se asigna a mano). El reporte nuevo se suma al anterior sin repetir carros, y se guardan 60 días.

Solo se guardan los carros con destino **ITALCOL VGR CUCUTA**, en todos los puertos; los demás son de otros clientes. Un carro pasa a Descargues solo cuando hay una orden registrada con el mismo puerto, motonave, BL y transportadora (con las equivalencias de LISTAS) **y con cupo de vehículos**. Se revisa al cargar un reporte y cada vez que se crea o edita una orden. Los carros pasan por fecha de salida, se reconocen por placa + fecha de salida para no duplicarlos, y luego el RIP los asigna a su orden. Turno, fecha y hora de descargue se llenan en planta.

Formatos reconocidos:

| Puerto | Columnas | Particularidades |
|---|---|---|
| RIVERPORT (Crystal Reports, .xls) | Orden, Placa, Fecha, Peso, Artículo, Destino, Transportador, Motonave, BL | Una columna corrida desde Destino; destino "ITALCOL VGR CUCUTA" |
| COMPAS (Listado, guardado como .xlsx) | BL, Fecha, Placa, Neto, Transportador, Destino, Producto | Sin motonave: se toma de la orden con el mismo puerto, BL y transportadora. Transportador y producto con código delante. Destino "CUCUTA VGR ITALCOL". Lo que baja del sistema de COMPAS es la portada de una página web: hay que abrirlo en Excel y guardarlo como Libro de Excel (.xlsx) |

Un carro que ya está en Descargues no se repite: se reconoce por placa + fecha de salida, o, si se registró a mano sin fecha de salida, por placa y fecha de descargue hasta 6 días después de la salida. Los carros de transportadoras que no están en LISTAS ni en sus equivalencias no pasan hasta que se agregue la equivalencia.

### Conductores (panel)

Lista de conductores por cédula, cargada desde cualquier Excel con la columna "C.C conductor" (las columnas se reconocen por su encabezado; las celdas con #REF! se ignoran). Si la cédula ya existe, se actualizan sus datos. En Descargues se escribe la cédula: el nombre se llena y nacimiento, tipo de sangre, placa, vencimientos, vehículo y celular se consultan del módulo. Vencimientos anteriores a hoy en rojo. Al juntar varios Excel, los vencimientos (SOAT, tecnomecánica, licencia, ARL) conservan la fecha más lejana, para que un archivo viejo no los haga retroceder. En el Excel de noviembre, "Vto ARL" trae el texto de la planilla de seguridad social; se guarda solo la fecha HASTA.

### ESTADO DE ORDEN

Por orden: carros pedidos, carros que llegaron (cuántos descargues tienen ese RIP), kilos que llegaron y carros que faltan.

| Estado | Regla |
|---|---|
| ANULADA | "ANUL" en observaciones |
| CERRADA | "CERRADA" en observaciones: cierre a mano aunque falten carros |
| EXCEDIDA | llegaron > pedidos |
| COMPLETA | llegaron = pedidos |
| EN PROCESO | llegó al menos uno |
| PENDIENTE | no ha llegado ninguno |

### CONSULTA DE CARGUES

Filtro por rango de fechas, transportadora, producto, orden y puerto sobre BASE CARGUES, con totales de vehículos, kilos y número de cargues. Si la orden del cargue no está en ÓRDENES muestra NO REGISTRADA.

### RESUMEN MENSUAL

Se elige año y mes. Las semanas van del día 1 al primer domingo, luego de lunes a domingo, y la última se corta en fin de mes (numeración ISO, `WEEKNUM(…,21)`). Muestra vehículos por semana, total de kilos y participación, por transportadora y por producto, con filtro de puerto, producto y transportadora.

### INICIO

Tablero con órdenes registradas, órdenes completas, vehículos programados en el mes actual (según `TODAY()`) y avance general (carros que llegaron / carros pedidos).

### Hojas que el panel no maneja

- **Facturacion Carjex** (en el panel: pantalla Carjex): cobro del servicio de ensacado de Carjex por mula, con tarifas en J:K (mula completa en big bag, en bultos, media mula, por unidad). Una tabla por producto con fecha, ítem, placa, PTM y valor.
- **Solicitud de Ventas:** solicitud de producto ensacado: referencia de entrada, bultos, kilos (bultos × 40), empaque, bodega de salida y valor Carjex (bultos × tarifa por bulto).

## Cierre de mes

Al cargar el Excel de un mes nuevo, el panel reemplaza todo pero conserva las órdenes del mes anterior que siguen PENDIENTE o EN PROCESO y no vienen en el Excel nuevo, con sus descargues, y les agrega "ARRASTRADA DEL MES ANTERIOR" en observaciones. Las órdenes cerradas a mano no se arrastran. Antes descarga una copia en Excel de lo que había.
