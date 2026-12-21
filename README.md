# Programación de granel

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
