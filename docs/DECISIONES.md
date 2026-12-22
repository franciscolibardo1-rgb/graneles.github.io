# Decisiones de negocio pendientes

Puntos que dependen del negocio. No se resuelven en código hasta que alguien con autoridad decida. Salen de la revisión del Excel de diciembre de 2026 (`PROGRAMACION_GRANEL_DICIEMBRE_2026_4.xlsx`).

## 1. Estados de orden forzados a mano (decidido el 21/12/2026)

**Decisión:** una orden se puede cerrar a mano aunque falten carros. En el panel se escribe CERRADA en las observaciones de la orden y queda en estado CERRADA, que cuenta como completa y no se arrastra al mes siguiente. Al importar el Excel, las filas de ESTADO DE ORDEN con "COMPLETA" escrito encima de la fórmula entran como CERRADA (en diciembre: 3119, 3155, 3157, 3159, 3162 y 3203).

## 1b. Lectura de órdenes desde imagen (decidido el 21/12/2026)

**Decisión:** la captura de la orden se lee en el navegador con un lector de texto (Tesseract), sin enviarla a servicios externos ni pagar por uso. La imagen no sale del equipo; la primera vez el navegador descarga el lector en español desde el CDN de las librerías. La orden siempre se revisa antes de guardarla.

## 2. Orden 3159 repetida

La orden 3159 aparece en tres filas con motonaves y BL distintos (LOWLANDS HOPE BL 23, LOWLANDS HOPE BL 18, NM SAKURA BL 13), todas SALDOS de OKENDO. **Decidir:** ¿un número de orden puede cubrir varias motonaves o BL?

## 3. Descargues sin orden y que exceden la orden

De 405 descargues, 47 quedan SIN ORDEN y 39 EXCEDE ORDEN. La mayoría son de noviembre (motonaves LOWLANDS HOPE, KL SOMERSET, KOBAYASHI MARU, BAKUNAWA BL 32) cuyas órdenes ya no están en ÓRDENES. **Decidir:** ¿los descargues de órdenes de un mes cerrado se borran al pasar al mes siguiente o se mantienen como histórico?

## 4. Cargues con órdenes no registradas

Hay cargues de diciembre con órdenes que no están en ÓRDENES (3209 a 3225) y uno con la orden 2128, que parece ser 3128. **Decidir:** ¿se puede programar un cargue antes de registrar la orden?

## 5. Nombres de producto distintos entre hojas

ÓRDENES usa "TORTA DE SOYA" y "SALVADO DE ARROZ IMPORTADO"; LISTAS y cargues usan "TORTA" y "SALVADO". Descargues usa el nombre del puerto ("TORTA SOYA USA", "MAIZ AMARILLO"…). Una orden tiene la transportadora "RI" (3197), que no está en LISTAS. **Decidir:** ¿se unifican los nombres de producto en una sola lista?

## 6. Columnas "llegaron / faltan" a mano en ÓRDENES

Las columnas J y K de ÓRDENES se llenan a mano con carros que llegaron y faltan, y el importador las junta como texto en observaciones. El cálculo automático de ESTADO DE ORDEN ya da esos valores. **Decidir:** ¿se dejan de llenar a mano?

## 7. Datos personales de conductores (decidido el 21/12/2026)

**Decisión del usuario:** el módulo Conductores guarda todas las columnas que traen los Excel de descargues: cédula, nombre, fecha de nacimiento, tipo de sangre, placa, vencimientos de SOAT, tecnomecánica, licencia y ARL, marca, modelo, color y celular. En Descargues cada carro guarda la cédula y el nombre; los demás datos se consultan del módulo.

Pendiente del negocio (Ley 1581 de 2012): fecha de nacimiento y tipo de sangre son datos sensibles (el tipo de sangre es dato de salud). Italcol debe tener la autorización expresa de cada conductor, definir la finalidad (por ejemplo, requisitos de ingreso a planta) y el plazo tras el cual se borran o anonimizan. Solo los correos autorizados en `granel_usuarios` pueden leerlos.

## 8. Facturación Carjex y Solicitud de Ventas

Son hojas nuevas que el panel no maneja. Las tarifas están escritas a mano y algunas fórmulas apuntan a una celda fija (por ejemplo el valor por bulto 1.094 escrito dentro de la fórmula). **Decidir:** ¿estas hojas entran al panel?

## 9. Kilos que no cuadran con los vehículos

El 02/12/2026, la orden 3141 (OKENDO) tiene 4 vehículos y 105.000 kg; con 35.000 kg por vehículo serían 140.000. **Confirmar** cuál de los dos datos es el correcto.

## 10. Pedidos del cliente para la fase 2 (respondido el 21/12/2026)

Detalle en `docs/plans/plan-fase2.md`.

**Decidido por el cliente:**
- Transportadora: se muestra el nombre corto.
- La placa de un descargue es siempre la del vehículo que cargó.
- Placas o información duplicada: informar. Caso especial de **saldos**: un vehículo que va por dos productos, o por el mismo, con cantidades menores; no es error.
- SOAT y tecnomecánica vencidos: avisar.
- Participación semanal: porcentaje sobre todo lo cargado en la semana; si una transportadora se pasa de lo que le corresponde, avisar de inmediato (ejemplo: le tocan 105 t y aparecen 140 t). Se compara también lo proyectado para descargar cada día contra lo recibido.
- Carjex: lo que se ensacó lo define el cliente y lo escribe en un formato personalizado con valor y descripción de cada caso. Las tarifas están vigentes y cambian según la negociación. Los códigos de ítem son referencias del ERP. Se factura el día siguiente a la labor.

**Regla de saldos aplicada en F3 (22/12/2026), por confirmar con el cliente:** si la misma placa sale más de una vez el mismo día con cargas distintas (otro artículo u otro peso), el panel lo marca como **posible saldo** y alguien lo confirma una vez. Si la placa repite la misma salida, artículo y peso, o la misma remesa aparece en dos descargues, lo marca como **duplicado**. La regla se calibró con diciembre: 3 casos de saldo (todos con órdenes SALDOS) y 3 duplicados exactos. No usa el tipo de orden ni el peso mínimo.

**Pendiente:** los porcentajes de una semana real, confirmar la regla de saldos, confirmar el aviso cuando una transportadora queda por debajo de su meta, y un ejemplo del correo de Carjex.
