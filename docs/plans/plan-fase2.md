# Plan: fase 2 (pedidos del cliente, centro de pendientes y limpieza)

Fecha: 21/12/2026. Rama: `no-oficial` (modo local, sin Supabase). Nivel **L**: varios frentes, cambios en datos y en interfaz.

Estado (22/12/2026, rama `no-oficial`): **F0, F1, F2, F3 y F5 están hechas.** F4 sigue en plan y espera los porcentajes. Todo lo hecho se probó con los Excel de diciembre y noviembre y los reportes de RIVERPORT y COMPAS.

## Resumen

| # | Frente | Tamaño | Depende de una decisión del negocio |
|---|---|---|---|
| F0 | Limpieza del código (ponytail y antislop). **Hecha** | S | No |
| F1 | Nombres cortos de transportadora y columnas ajustables. **Hecha** | S | No |
| F2 | Centro de pendientes, con el motivo de cada caso. **Hecha** | M | No |
| F3 | Vehículo separado del conductor y alerta de duplicados. **Hecha** | M | Solo confirmar la regla de saldos |
| F4 | Participación semanal por transportadora, con alertas | M | Faltan los porcentajes de una semana real |
| F5 | Formato de facturación de Carjex. **Hecha** | M | Falta un ejemplo del correo actual |
| F6 | Captura de orden nueva | - | Cerrado: no es importante |

Orden propuesto: F0, F1 y F2 primero, porque F2 sirve de base para las alertas de F3 y F4. Luego F3, F5 y F4; F4 espera los porcentajes de una semana real.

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

## F1. Nombres cortos de transportadora y columnas ajustables

**Pedido:** en Descargues la transportadora sale cortada. **Respuesta del cliente:** mostrar el nombre corto.

- Descargues, Cargues, Consulta y Estado de orden muestran el nombre corto de Listas (TLSCARGA, IMPOCOMA...) en lugar de la razón social del puerto. Se usan las equivalencias de Listas (columnas K y L del Excel); lo que no tenga equivalencia se muestra tal cual y entra a Pendientes.
- El dato guardado no cambia: se sigue guardando la razón social del reporte y solo se traduce al mostrar.
- Se puede ensanchar cualquier columna arrastrando el borde del encabezado; el ancho se recuerda en el navegador. Al pasar el mouse sobre una celda cortada se ve el texto completo.

## F2. Centro de pendientes

**Hecho:** pantalla **Pendientes** (segunda del menú, con la cantidad de casos), resumen en Inicio y los avisos al guardar una orden con el botón "Ver el motivo". Las reglas están en `Logic.pendientes` (`logic.js`). Los casos de placa o dato duplicado y de participación entran con F3 y F4. Los carros que esperan en un reporte se agrupan por motonave, BL y transportadora.

**Pedido:** hoy el panel avisa con un mensaje que se va solo, pero no hay dónde ver qué sigue pendiente ni por qué.

**Qué se ve:** una pantalla **Pendientes** (y su resumen en Inicio) con una fila por caso. Cada fila dice qué es, el motivo exacto y tiene un botón para ir al lugar donde se resuelve. El motivo se calcula con los datos del momento: no es un registro de avisos viejos.

| Caso | Motivos que distingue |
|---|---|
| Orden sin carros todavía | No hay reporte cargado de ese puerto · el reporte no trae carros de esa motonave, BL y transportadora · hay carros, pero ya llenaron otra orden con la misma combinación |
| Orden con menos carros que vehículos | Cuántos faltan y si hay carros esperando en reportes |
| Carro del reporte esperando orden | No hay orden con esa combinación · la transportadora no está en Listas ni en equivalencias · las órdenes de esa combinación no tienen cupo |
| Descargue SIN ORDEN | Qué dato no coincide con la orden más parecida |
| Descargue EXCEDE ORDEN | Qué orden se llenó y con cuántos carros |
| Cargue con orden no registrada | El número de orden y desde qué fecha está programado |
| Cédula sin conductor | La cédula escrita en Descargues no está en Conductores |
| Documentos vencidos | SOAT o tecnomecánica de la placa; licencia o ARL de la cédula |
| **Placa o dato duplicado** | Ver la regla de duplicados en F3 |
| **Participación fuera de la meta** | Ver F4 |

**Cómo se hace:** las reglas van en `logic.js` como funciones puras, una por caso, que devuelven `{tipo, motivo, ir_a}`. Se prueban con Node usando los Excel de diciembre y noviembre. La pantalla solo las lista y filtra. Los avisos que ya existen (al guardar una orden, al cargar un reporte) pasan a decir "Ver en Pendientes".

## F3. Vehículo separado del conductor, y duplicados

**Hecho (22/12/2026):** Listas guarda `vehiculos` por placa, aparte de los conductores; el mismo Excel alimenta las dos listas y los datos que ya estaban se reparten solos la primera vez. Descargues toma los datos del conductor de la cédula y los del vehículo de la placa de cada descargue. Pendientes avisa duplicados exactos y posibles saldos (con botón **Confirmar saldo**), y los SOAT y tecnomecánicas vencidos salen por vehículo. La regla de saldos quedó distinta de la propuesta aquí abajo: ver `docs/DECISIONES.md`.

**Pedido:** "el conductor no siempre será el mismo vehículo". **Respuesta del cliente:** la placa de un descargue es siempre la del vehículo que cargó (el cabezote); no hay otra placa que seguir.

- **Conductores** (por cédula): nombre, nacimiento, tipo de sangre, licencia, ARL y celular.
- **Vehículos** (por placa): marca, modelo, color, SOAT y tecnomecánica. Son documentos del vehículo, no del conductor.
- En **Descargues**, los datos del conductor salen de la cédula y los del vehículo, de la placa de ese descargue. Un conductor que cambia de camión muestra en cada descargue el vehículo correcto.
- El mismo Excel alimenta las dos listas: cada fila aporta su conductor (por cédula) y su vehículo (por placa). Los datos actuales se reparten solos.
- Vencimientos: SOAT y tecnomecánica vencidos de la placa **avisan** en Pendientes; el descargue no se impide.

**Placas o información duplicada (respuesta del cliente: informar):**
- **Duplicado exacto**: misma placa con la misma fecha y hora de salida, o la misma remesa. Es un error de digitación o de reporte. Pendientes lo marca y ofrece borrar uno.
- **Saldo (caso especial)**: un vehículo que va por dos productos, o por el mismo producto, con cantidades menores. No es error. Se reconoce cuando la placa se repite con salidas distintas y al menos una orden es de saldos, o la carga es claramente parcial. Aparece en Pendientes como **"posible saldo, confirmar"**, no como duplicado, y al confirmarlo deja de avisar.

## F4. Participación semanal por transportadora

**Pedido:** cada semana se le da a cada transportadora un porcentaje, y el panel debe avisar cuando suba o baje.

**Respuestas del cliente:**
- Se mide en **porcentaje**, sobre todo lo que se carga en la semana.
- Si una transportadora se pasa de lo que le corresponde, **avisar de una**, sin margen. Ejemplo del cliente: le corresponden 105 toneladas y aparecen 140.
- Además se compara **lo proyectado para descargar ese día con lo que se recibió**.

**Propuesta:**
- En **Resumen del mes**, para cada transportadora y semana: **meta %**, **toneladas que le corresponden**, **real programado** y la diferencia. Las toneladas salen de la meta por el total cargado de la semana.
- **Se pasa de la meta:** aviso inmediato en rojo, con las toneladas de más ("IMPOCOMA: 140 t programadas, le corresponden 105 t"). Aparece en Pendientes e Inicio.
- **Queda por debajo:** aviso en ámbar al cerrar la semana (domingo), porque durante la semana siempre va por debajo.
- **Proyectado contra recibido, por día y transportadora:** una tabla con los vehículos y las toneladas que se programaron en Cargues contra lo que llegó en Descargues ese día, con la diferencia.
- La meta se escribe en la misma tabla, se guarda por semana y, si no se cambia, se repite la de la semana anterior.

Datos: clave nueva `metas` en Listas. No cambia Supabase.

## F5. Formato de facturación de Carjex

**Hecho (22/12/2026):** pantalla **Carjex** (última del menú) con las líneas del mes, las tarifas y los productos con su código de ítem, todo editable en la misma pantalla. Al elegir el caso se llena el valor; al escribir la placa se completan producto, PTM y fecha del último descargue de esa placa. **Copiar para el correo** copia el formato como tabla con el diseño de la hoja (rosado, bordes, $ 470.400) para pegarlo en el correo, porque SheetJS 0.18.5 no escribe colores en el Excel. **Descargar formato** genera el Excel con la misma estructura, sin colores (una tabla por producto y GRAN TOTAL con suma). Se guarda en `carjex` dentro de Listas; no cambia Supabase. Cambios respecto a la propuesta: las tarifas no llevan fecha de vigencia (cada línea guarda su valor, así un cambio de tarifa no altera lo ya escrito) y no hay aviso en Pendientes, porque lo que se ensacó lo define el cliente y no todo descargue se factura.

**Pedido:** generar el formato para mandar a facturar a Carjex.

**Respuestas del cliente:**
- Qué carros se ensacaron **lo define el cliente, no el panel**. Lo que necesita es un **formato personalizado** donde escribir esa información y enviarlo por correo.
- Cada línea lleva el **valor en pesos y la descripción del caso** (por ejemplo "mula completa en big bag").
- Las tarifas siguen vigentes y cambian cada cierto tiempo, según la negociación.
- Los códigos de ítem son las referencias del sistema ERP (por ahora 76, 38, 72 y 96).
- Se factura **al día siguiente** de la labor: si hoy descargaron, la factura sale mañana.

**Propuesta:**
- Pantalla **Carjex**: una tabla de líneas con fecha, producto (con su código de ítem), placa, PTM, **descripción del caso** (lista desplegable: mula completa en big bag, mula completa en bultos, media mula en big bag, por unidad en bultos, por unidad en big bag, mitad bultos y mitad big bag) y **valor**. El valor se llena con la tarifa del caso y se puede cambiar a mano.
- Al escribir la placa se completan la fecha de salida, el PTM y el producto desde Descargues, si el carro está ahí.
- Las **tarifas** y los **códigos de ítem** se editan en Listas, con la fecha desde la que rigen, para que un cambio de tarifa no altere las facturas ya hechas.
- Botón **Descargar formato**: genera el Excel con el mismo diseño que hoy envían (una tabla por producto y GRAN TOTAL), listo para pegar en el correo.
- Aviso en Pendientes: carros descargados ayer que todavía no tienen línea en Carjex, solo si el cliente marca ese producto como facturable.

Datos: clave nueva `carjex` en Listas. No cambia Supabase.

## F6. Captura de orden nueva

El cliente indicó que la captura de RIVERPORT (DDGS, TLSCARGA) no es nada importante. Queda cerrada, sin trabajo.

## Lo que todavía hace falta del cliente

1. **Los porcentajes de la semana por transportadora.** Sin ellos no se pueden probar las alertas de F4. Basta una foto o una tabla de una semana real.
2. **Saldos (F3):** confirmar la regla propuesta. Una placa repetida con salidas distintas se marca como "posible saldo" cuando alguna orden es de SALDOS o el peso es bajo, y alguien lo confirma una vez.
3. **Por debajo de la meta (F4):** confirmar que el aviso es al cerrar la semana. El cliente solo indicó el caso de pasarse.
4. **Carjex (F5):** un ejemplo del correo con los valores que hoy se escriben a mano, para copiar el formato exacto.

## Flujo de trabajo (CLAUDE.md, nivel L)

1. Implementación por frente, con `ponytail` al escribir y `antislop` al revisar; `impeccable` y `antislop-ui` en lo que se ve en pantalla.
2. En cada frente: verificación con Node contra los Excel reales y prueba en el navegador en escritorio y celular, temas claro y oscuro.
3. Revisión por un supervisor con el checklist de **APROBADO** antes de dar el frente por terminado.
4. Commits pequeños en `no-oficial`. El paso a la versión oficial (`main`, con Supabase) se decide aparte.
