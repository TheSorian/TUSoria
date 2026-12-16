# Fuente oficial y revisión de horarios Avanza

**Comprobación de la web oficial:** 14 de diciembre de 2026 (UTC).

**Página de líneas:** [Todas las líneas de Avanza Soria](https://soria.avanzagrupo.com/todas-las-lineas).

**Folleto enlazado por esa página al comprobarla:** [Folleto de líneas y horarios, septiembre de 2025](https://soria.avanzagrupo.com/documents/d/soria/folleto-lineas-y-horarios-soria_web_septiembre2025_comprimido).

La página oficial presenta las líneas L1, L2, L3, L4, L4E, C y EX y enlaza actualmente el folleto rotulado septiembre de 2025. El PDF describe L1 y L2 como laborables y sábados; L3, L4 y L4E como laborables (L4/L4E en horario de mañana); EX como laborables y sábados; y C como domingos y festivos. La comprobación del PDF y el texto extraído confirma que es una fuente de transporte urbano, pero **no equivale a contrastar todas las filas, paradas, excepciones, geometrías y expediciones contra los datos de la aplicación**.

## Estado de los datos del repositorio

- `src/data/avanzaSchedules.js` todavía identifica su procedencia como el PDF vigente desde el **20 de marzo de 2025**. No se ha reemplazado esa matriz por el folleto más reciente, porque la comparación completa no está automatizada ni revisada.
- `src/data/avanzaSource.json` registra el enlace observado y mantiene `lastReviewedDocumentUrl`/`lastReviewedSha256` vacíos hasta que una persona apruebe el PDF y su hash.
- Se corrigió la regla semanal verificada de servicio: L1/L2/EX de lunes a sábado; L3/L4/L4E de lunes a viernes; C los domingos. El calendario local no identifica por sí solo todos los festivos nacionales, autonómicos y locales; para festivos distintos del domingo hace falta ampliar esa fuente de calendario antes de prometer una disponibilidad exacta.
- Los textos de este documento y los horarios del código no afirman que la matriz de marzo de 2025 esté vigente en diciembre de 2026.

## Revisión automatizada, sin publicación

`npm run sync` (o el flujo de GitHub Actions **Review official Avanza schedules**) hace lo siguiente:

1. Consulta la página oficial de líneas y extrae el enlace HTTPS al folleto de su mismo dominio.
2. Descarga el PDF, comprueba la firma `%PDF-`, calcula SHA-256 y conserva el PDF como artefacto temporal.
3. Extrae texto con `pdftotext` y compara encabezados de línea y cobertura de horarios de la primera parada de cada matriz.
4. Genera `review.md`, `review.json`, `detected-source.json`, el PDF y el texto extraído para revisión.

El proceso **no edita `src/data/`, no actualiza la línea base de hash, no crea commits ni publica horarios**. Una coincidencia de horas no prueba por sí misma que el resto de la tabla sea correcto. Una persona debe revisar la fuente completa antes de cambiar horarios, paradas, calendarios o topologías y antes de actualizar los campos `lastReviewed*` de `src/data/avanzaSource.json`.

El flujo semanal solo publica un artefacto de revisión, retenido 14 días. Para ejecutar localmente se requiere conexión a la página oficial y `pdftotext` (`poppler-utils` en Ubuntu/Debian).
