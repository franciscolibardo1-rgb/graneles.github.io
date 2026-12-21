# CLAUDE.md: Programación de granel

Directivas obligatorias para cualquier sesión de Claude en este repositorio. Vienen de las reglas del equipo (proyecto InventarioPoll) adaptadas a este panel. Si algo contradice una petición del usuario, avise y pregunte antes de actuar.

## 1. Proyecto

- **Qué es:** panel web que reemplaza el libro de Excel `PROGRAMACION_GRANEL_<MES>_<AÑO>.xlsx` de VGR Italcol del Norte: cargues programados, órdenes de transporte, descargues recibidos, estado de cada orden y resumen mensual.
- **Stack:** HTML, CSS y JavaScript sin build (`index.html`, `style.css`, `app.js`), reglas de cálculo puras en `logic.js`, lectura del Excel en `excel-import.js` (SheetJS 0.18.5 por CDN), datos y sesión en Supabase (`sbdb.js`, `config.js`). Se publica con GitHub Pages.
- **Documentos de referencia (consúltelos antes de decidir):**
  - `docs/NEGOCIO.md`: modelo de negocio, procesos y reglas de cálculo del Excel.
  - `docs/DECISIONES.md`: decisiones de negocio pendientes. No se resuelven en código.
  - `README.md`: cómo funciona el panel y cómo autorizar usuarios.

## 2. Fuente de verdad

El Excel mensual define las reglas. El panel debe dar los mismos resultados que sus fórmulas (RIP, estado de orden, resumen por semana). Si una regla del panel difiere del Excel, se corrige el panel o se anota en `docs/DECISIONES.md`; no se inventa una regla nueva.

## 3. Verificación

No hay build ni pruebas automatizadas todavía. Antes de dar algo por terminado:

```bash
# Que los módulos carguen y la lógica corra
node -e "require('./logic.js'); require('./excel-import.js')"
```

- Si toca `logic.js` o `excel-import.js`: correr el importador contra el Excel del mes con Node y SheetJS 0.18.5 (fuera del repo) y comparar RIP y estado de orden con los valores del Excel.
- Si el cambio se ve en pantalla: abrir `index.html` en el navegador y probar el flujo.
- Al cambiar JS o CSS, subir el parámetro `?v=` en `index.html` para que el navegador no use la copia vieja.

Nunca dé una tarea por terminada sin ejecutar la verificación que corresponda y ver el resultado.

## 4. Reglas que siempre se cumplen

1. **Sin secretos en el repo.** `config.js` solo lleva la clave pública (publishable) de Supabase. Nunca se sube una clave `service_role`, contraseñas ni tokens, ni se muestran en respuestas, logs o commits.
2. **Datos fuera del repo.** Los Excel con datos reales, respaldos y exportaciones no se suben, ni los datos de conductores. El módulo Conductores guarda los datos personales que el usuario decidió (ver `docs/DECISIONES.md`, punto 7); no se agregan otros sin una nueva decisión, y nunca se muestran en respuestas, logs, commits ni pruebas (use datos inventados).
3. **Textos de interfaz en español**, tratando al usuario de **"usted"**.
4. **Lo que depende de una decisión del negocio** se documenta en `docs/DECISIONES.md` y no se cambia en el código.
5. **Código mínimo:** no sobreconstruya. Sin frameworks, dependencias ni archivos que la tarea no pida.
6. **Cambios en Supabase** (tablas, reglas RLS, `granel_usuarios`) se describen en el PR con el SQL aplicado; no se cambian sin que el usuario lo pida.
7. Antes de un push, revise `git status` y `git diff --staged` buscando secretos, Excel y archivos que no deben subir.

## 5. Skills

| Función | Skill | Uso |
|---|---|---|
| Código mínimo | `ponytail` | **Obligatoria** en toda implementación |
| Filtro anti-slop | `antislop` (núcleo), `antislop-code`, `antislop-copywriting`, `antislop-ui` | Siempre en revisión; la específica según el cambio |
| Auditoría de diseño | `unslop`, `impeccable` | Cuando el cambio toca la interfaz |
| Auditoría de seguridad | `security-skill` | Auditorías y cambios en sesión, datos o Supabase |
| Hojas de cálculo | `xlsx` | Cuando hay que leer o generar Excel |
| Apoyo de diseño | `emil-design-eng`, `break-ui`, `animate`, otras | **Solo si el usuario las pide** |

- Use solo ponytail, antislop y la skill del tema. No cargue las demás sin motivo.
- Si una skill obligatoria no está instalada, dígalo y pida confirmación antes de instalarla en el entorno personal (`~/.claude/skills/`). Nunca dentro del repo.

## 6. Workflow por niveles

Al recibir un encargo, proponga el nivel en una línea y espere confirmación si hay duda.

| Nivel | Cuándo | Flujo |
|---|---|---|
| **S** | Bug puntual, texto, ajuste de estilo | ponytail, implementar, verificar, PR |
| **M** | Funcionalidad acotada | Plan corto, implementar, revisión con antislop, verificar, PR |
| **L** | Auditorías, cambios transversales, seguridad | Auditoría por frentes, plan en `docs/plans/plan-<tema>.md`, implementación, supervisor con **APROBADO**, verificación completa, PR |

### Checklist de APROBADO

- [ ] Verificación ejecutada y en verde.
- [ ] El panel da los mismos resultados que el Excel en lo que se tocó.
- [ ] Sin secretos, Excel ni datos personales en el diff.
- [ ] Textos de interfaz en español, de "usted".
- [ ] Sin sobreconstrucción (cumple `ponytail`).
- [ ] Sin cambios fuera del alcance de la tarea.

## 7. Ramas y Git

- `main` publica el panel (GitHub Pages) y se actualiza solo por PR.
- No haga push a `main`, force-push ni borre ramas remotas sin que el usuario lo pida.
- Commits pequeños, con mensaje claro en español.

## 8. Cómo trabajar conmigo

- Responda en español.
- Ante una duda que cambie el alcance, haga una sola pregunta concreta y avance con lo que sí está claro.
- Al terminar, reporte: qué cambió, qué verificó (con resultado real) y qué quedó pendiente o depende del negocio.
- No afirme que algo funciona sin haberlo ejecutado.
