# Plan: refinamiento del diseño (21/12/2026)

Dirección elegida: **refinar**. Se conserva la identidad azul marino del libro de Excel, la tipografía Barlow y la estructura de barra lateral más tablas.

## Hallazgos de la auditoría (escritorio 1440 px y celular 390 px)

| Prioridad | Hallazgo | Corrección |
|---|---|---|
| Alta | Estado de orden: la tabla no cabe a 1440 px y la columna Estado queda oculta | Encabezados más cortos y barra de avance más angosta |
| Alta | Celular: el menú es una fila con desplazamiento; Descargar y Agregar Excel quedan fuera de la vista | Menú en varias líneas, acciones visibles |
| Alta | Textos que tratan de "tú" (acceso, avisos de error, modo lectura) | Pasar a "usted" |
| Media | Inicio repite el menú lateral en tarjetas | Quitar el bloque Menú |
| Media | Requiere atención muestra filas en 0 con botón Ver | Mostrar solo lo que tiene casos; mensaje cuando no hay nada |
| Media | Mayúsculas sostenidas en títulos, etiquetas y tarjetas | Mayúsculas solo en encabezados de tabla, como en el Excel |
| Media | Tarjetas de cifras con borde superior de color | Borde fino uniforme; la cifra lleva el color |
| Baja | Glifos ◂ ▸ como iconos en botones | Texto solo |
| Baja | Acciones de Excel mezcladas con la navegación, con estilos en línea | Grupo propio al pie de la barra lateral |

Fuera de alcance: cambiar colores, fuentes o la disposición de las tablas editables.
