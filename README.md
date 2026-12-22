# Programación de granel

> **Rama `no-oficial`: modo local.** Esta versión no se conecta a Supabase: guarda todo en el navegador donde se abre (`localdb.js`), sin inicio de sesión. Empieza vacía; cargue el Excel mensual con **Agregar Excel** y los conductores en **Conductores**. "Borrar datos locales" la deja vacía otra vez. Los datos de un navegador no se ven en otro ni en el panel oficial.

Panel web para la programación de cargues y descargues de granel: órdenes, cargues, descargues, estado de orden y resumen mensual.

## Cómo funciona

- `index.html`, `style.css`, `logic.js`, `app.js`: el panel.
- `sbdb.js` y `config.js`: conexión a Supabase (datos, tiempo real e inicio de sesión).
- `docs/NEGOCIO.md`: procesos y reglas del Excel que el panel reproduce. `docs/DECISIONES.md`: lo que depende del negocio.

## Seguridad

- Los datos viven en Supabase, no en este repositorio.
- Hay que iniciar sesión con correo y contraseña.
- Solo los correos de la tabla `granel_usuarios` pueden leer o escribir, aunque alguien se registre.
- La clave de `config.js` es la clave pública (publishable); no da acceso a datos sin sesión autorizada.

## Autorizar a un compañero

1. Crear su usuario en Supabase (Authentication → Users → Add user) con correo y contraseña.
2. Agregar su correo en la tabla `granel_usuarios`.

## Agregar el Excel de un mes nuevo

En el menú, **Agregar Excel**: se elige el archivo `.xlsx` y el panel muestra una comparación antes de cargar.
Reemplaza todas las tablas con el Excel nuevo, pero **mantiene las órdenes del mes anterior que siguen abiertas**
(pendientes o en proceso) y que no vienen en el Excel nuevo, junto con sus descargues ya recibidos.
Antes de reemplazar se descarga una copia en Excel de lo que había.

## Carjex

En **Carjex** se escribe, mes por mes, cada mula que se ensacó: producto, placa y caso. El valor sale de la tarifa del caso y se puede cambiar. Con **Copiar para el correo** se copia el formato como tabla (encabezado y total en rosado, bordes negros) para pegarlo en el correo; con **Descargar formato** se baja el Excel. Los dos traen una tabla por producto y su gran total. Las tarifas y los códigos de ítem se editan en la misma pantalla.

## Conductores

En **Conductores** se cargan Excel con la columna "C.C conductor" (el de descargues de la semana o el mensual). Cada fila aporta un conductor (por cédula: nombre, nacimiento, sangre, licencia, ARL, celular) y un vehículo (por placa: SOAT, tecnomecánica, marca, modelo, color). En **Descargues** se escribe la cédula y el nombre sale solo; los datos del conductor salen de la cédula y los del vehículo, de la placa de ese descargue. Los vencimientos que ya pasaron salen en rojo.

Para que cada descargue guarde la cédula, hay que crear una columna una sola vez en Supabase (SQL Editor):

```sql
alter table public.granel_descargues add column if not exists cc text;
```

Mientras no exista, el panel sigue guardando lo demás y en Descargues avisa que falta la columna.
