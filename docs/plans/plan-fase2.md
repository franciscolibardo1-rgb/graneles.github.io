# Plan: fase 2 (pedidos del cliente, centro de pendientes y limpieza)

Fecha: 21/12/2026. Rama: `no-oficial` (modo local, sin Supabase). Nivel **L**: varios frentes, cambios en datos y en interfaz.

Este documento es solo el plan; nada de esto está implementado todavía.

## Resumen

| # | Frente | Tamaño | Depende de una decisión del negocio |
|---|---|---|---|
| F0 | Limpieza del código (ponytail y antislop) | S | No |
| F1 | Columnas que se pueden ensanchar y nombre completo visible | S | No |
| F2 | Centro de pendientes, con el motivo de cada caso | M | No |
| F3 | Separar vehículo y conductor | M | Sí (preguntas 3 y 4) |
| F4 | Participación semanal por transportadora, con alertas | M | Sí (preguntas 5 a 8) |
| F5 | Formato de facturación de Carjex | M | Sí (preguntas 9 a 12) |
| F6 | Revisar la captura de orden nueva que envió el cliente | S | Sí (pregunta 1) |

Orden propuesto: F0, F1 y F2 primero, porque no esperan respuestas del cliente y F2 sirve de base para las alertas de F4. Luego F3, F4 y F5 según lleguen las respuestas.

## F0. Limpieza del código

Auditoría con `ponytail-audit` y revisión de comentarios con `antislop-code`. Solo se quita complejidad; el comportamiento no cambia.

| # | Tipo | Qué se quita | Reemplazo | Dónde |
|---|---|---|---|---|
| 1 | delete | Ramas para correr dentro de un artefacto de claude.ai (`window.claude.use`, `window.claude.hot`): el panel ya solo corre en GitHub Pages o local | Nada | `app.js` (4 lugares) |
| 2 | delete | `SBDB.importAll`: ninguna parte del panel lo llama | Nada | `sbdb.js`, `localdb.js` |
| 3 | delete | Respaldo por si falta la columna `cc` en Supabase (`conReintento`, `faltaColumna` y el aviso en Descargues): la columna ya existe | Nada | `sbdb.js`, `localdb.js`, `app.js` |
| 4 | reuse | Las tres ventanas (Agregar Excel, Orden desde imagen, Reportes de puertos) arman a mano el fondo, el cierre y la tecla Escape | Una función `dialogo(titulo)` que devuelve la caja y `cerrar()` | `app.js` |
| 5 | shrink | Los colores del modo oscuro están repetidos (bloque `prefers-color-scheme` y bloque `data-theme`), igual que la regla del lema | El script del `<head>` fija siempre `data-theme` según la preferencia del sistema; queda un solo bloque oscuro | `index.html`, `style.css` |
| 6 | delete | `Logic` exporta funciones que nadie usa desde fuera (`ddmm`, `toMs`) | Dejarlas internas | `logic.js` |
| 7 | antislop-code | El comentario inicial de `app.js` habla de "la capacidad db del artefacto", que ya no aplica | Describir lo que hace hoy | `app.js` |

Verificación: las pruebas de navegador que ya existen (órdenes desde imagen, reportes de puertos, cargues automáticos, conductores y modo local) deben dar el mismo resultado antes y después.

## F1. Columnas que se pueden ensanchar

**Pedido:** en Descargues, la transportadora sale cortada ("TRANSPORTE DE CARGA SOLI…").

- Arrastrar el borde derecho de cualquier encabezado de tabla para ensanchar esa columna. Es una sola función en la tabla editable, así que sirve para todas las pantallas.
- El ancho elegido se recuerda en el navegador, por pantalla y columna.
- Al pasar el mouse sobre una celda cortada se ve el texto completo.

Verificación: en escritorio y celular, ensanchar la transportadora en Descargues, recargar y confirmar que se conserva.

## F2. Centro de pendientes

**Pedido:** hoy el panel avisa con un mensaje que se va solo, pero no hay dónde ver qué sigue pendiente ni por qué.

**Qué se ve:** una pantalla **Pendientes** (y su resumen en Inicio) con una fila por caso. Cada fila dice qué es, el motivo exacto y tiene un botón para ir al lugar donde se resuelve. El motivo se calcula con los datos del momento: no es un registro de avisos viejos.

| Caso | Motivos que distingue |
|---|---|
| Orden sin carros todavía | No hay reporte cargado de ese puerto · el reporte no trae carros de esa motonave, BL y transportadora · hay carros, pero ya llenaron otra orden con la misma combinación |
| Orden con menos carros que vehículos | Cuántos faltan y si hay carros esperando en reportes |
| Carro del reporte esperando orden | No hay orden con esa combinación · la transportadora no está en Listas ni en equivalencias · las órdenes de esa combinación no tienen cupo |
| Descargue SIN ORDEN | Qué dato no coincide con la orden más parecida (por ejemplo: "hay orden de UOT PARIS BL 18 para OKENDO, pero este carro es de TLSCARGA") |
| Descargue EXCEDE ORDEN | Qué orden se llenó y con cuántos carros |
| Cargue con orden no registrada | El número de orden y desde qué fecha está programado |
| Cédula sin conductor | La cédula escrita en Descargues no está en Conductores |
| Documentos vencidos | Conductor o vehículo con SOAT, tecnomecánica, licencia o ARL vencidos y que tiene descargues recientes |

**Cómo se hace:** las reglas van en `logic.js` como funciones puras, una por caso, que devuelven `{tipo, motivo, ir_a}`. Se prueban con Node usando los Excel de diciembre y noviembre. La pantalla solo las lista y filtra. Los avisos que ya existen (al guardar una orden, al cargar un reporte) pasan a decir "Ver en Pendientes".

Verificación: con el Excel de diciembre y los reportes de RIVERPORT y COMPAS, cada caso de la prueba de 12 escenarios debe aparecer con el motivo correcto, y desaparecer al resolverlo.

## F3. Separar vehículo y conductor

**Pedido:** "el conductor no siempre será el mismo vehículo". Hoy Conductores guarda placa, marca, modelo y color dentro de cada conductor.

**Propuesta:**
- **Conductores** (por cédula): nombre, nacimiento, tipo de sangre, licencia, ARL y celular.
- **Vehículos** (por placa, pantalla nueva o pestaña dentro de Conductores): marca, modelo, color, SOAT y tecnomecánica. El SOAT y la tecnomecánica son documentos del vehículo, no del conductor.
- En **Descargues**, los datos del conductor salen de la cédula y los del vehículo de la placa de ese descargue. Así, un conductor que cambia de camión muestra en cada descargue el vehículo correcto.
- El mismo Excel alimenta las dos listas: cada fila aporta su conductor (por cédula) y su vehículo (por placa).
- Los datos actuales se reparten automáticamente: los campos de vehículo pasan a la placa registrada de cada conductor.

Datos: van en el mismo registro de Listas que hoy usan conductores y reportes (clave nueva `vehiculos`). No hace falta cambiar tablas en Supabase.

## F4. Participación semanal por transportadora

**Pedido:** cada semana se le da a cada transportadora un porcentaje, y el panel debe avisar cuando suba o baje.

**Propuesta:**
- En **Resumen del mes**, junto a cada transportadora y semana: **meta %**, **real %** y la **diferencia**, en rojo cuando se pasa del margen permitido y en ámbar cuando queda por debajo.
- La meta se escribe en la misma tabla. Se guarda por semana y, si no se cambia, se repite la de la semana anterior.
- Inicio y Pendientes muestran un aviso del tipo "IMPOCOMA lleva X % esta semana (meta Y %)".
- El real sale de los cargues programados, con la misma regla de semanas que ya usa el Resumen.

Datos: clave nueva `metas` en Listas. No cambia Supabase.

## F5. Facturación de Carjex

**Pedido:** generar el formato para facturar a Carjex.

**Lo que muestra el Excel actual** (hoja "Facturacion Carjex"): una tabla por producto con FECHA, ITEM, REFERENCIA, PLACAS, PTM y VALOR ENSACADA, y GRAN TOTAL al final. Las tarifas están en las columnas J y K: mula completa en big bag, mula completa en bultos, media mula en big bag, bultos por unidad, mitad bultos y mitad big bag, y big bag por unidad. Los códigos de ítem usados son 76 (DDGS), 38 (torta de soya), 72 (gluten) y 96 (salvado de arroz).

**Propuesta:**
- Tarifas y códigos de ítem en **Listas**, editables.
- En **Descargues**, marcar qué carros se ensacaron y con qué modalidad (y la cantidad cuando es por unidad).
- Botón **Formato Carjex**: elige el rango de fechas y descarga un Excel con el mismo formato que hoy envían, agrupado por producto y con el total.

Datos: tarifas en Listas; la marca de ensacado se guarda en el descargue. Esto último necesita una columna nueva en Supabase cuando se pase a la versión oficial; en el modo local no hace falta nada.

## F6. Captura de orden nueva

El cliente envió una captura de "Orden de entrega bodega externa" que parece ser de RIVERPORT, con DESTILADO DE MAIZ (DDGS) y notas de TLSCARGA y UOT PARIS (la imagen del chat es pequeña y no se lee con certeza). No tiene comentario. Se probará con el lector de órdenes cuando llegue la imagen original (la del chat está reducida) y se ajusta si algún campo sale mal.

## Preguntas para el cliente

Estas preguntas quedan anotadas en `docs/DECISIONES.md`:

1. La captura de la orden de RIVERPORT (DDGS, TLSCARGA): ¿qué hay que revisar en ella? ¿Falló algo al leerla?
2. Columnas: ¿basta con poder ensancharlas, o prefiere ver el nombre corto de la transportadora (TLSCARGA en lugar de la razón social)?
3. Vehículos: ¿la placa de un descargue siempre es la del vehículo que cargó (cabezote), o hay remolques con otra placa?
4. Vehículos: ¿quiere alertas de SOAT y tecnomecánica vencidos para la placa, o también impedir registrar el descargue?
5. Participación: ¿el porcentaje se mide sobre vehículos o sobre kilos?
6. Participación: ¿la meta es por transportadora en general, o por transportadora y producto, o por transportadora y puerto?
7. Participación: ¿cuál es el margen para avisar (por ejemplo, más o menos 5 puntos)?
8. Participación: ¿se compara contra lo programado en Cargues o contra lo que llegó en Descargues?
9. Carjex: ¿cómo se sabe qué carros se ensacaron? ¿Lo dice algún reporte o lo marca la persona?
10. Carjex: ¿las tarifas de la hoja actual están vigentes? ¿Cambian por mes?
11. Carjex: ¿de dónde salen los códigos de ítem (76, 38, 72, 96)? ¿Hay otros productos?
12. Carjex: ¿la factura es por semana, quincena o mes?

## Flujo de trabajo (CLAUDE.md, nivel L)

1. Implementación por frente, con `ponytail` al escribir y `antislop` al revisar; `impeccable` y `antislop-ui` en lo que se ve en pantalla.
2. En cada frente: verificación con Node contra los Excel reales y prueba en el navegador en escritorio y celular, temas claro y oscuro.
3. Revisión por un supervisor con el checklist de **APROBADO** antes de dar el frente por terminado.
4. Commits pequeños en `no-oficial`. El paso a la versión oficial (`main`, con Supabase) se decide aparte.
