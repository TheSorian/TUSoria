const OFFICIAL_LINE_CODES = ['L1', 'L2', 'L3', 'L4', 'L4E', 'C', 'EX'];
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)));
}

function stripTags(value) {
  return decodeHtml(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findOfficialBrochureUrl(html, listingUrl) {
  const anchors = [...String(html || '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)];
  const anchor = anchors.find(([, attributes, content]) => {
    const label = stripTags(content).toLowerCase();
    const href = attributes.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    return label.includes('descargar mapa y horarios') || /folleto.*lineas.*horarios/i.test(decodeHtml(href));
  });

  const href = anchor?.[1].match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2];
  if (!href) throw new Error('La página oficial no contiene el enlace esperado «Descargar mapa y horarios».');

  const resolved = new URL(decodeHtml(href), listingUrl);
  const expectedOrigin = new URL(listingUrl).origin;
  if (resolved.protocol !== 'https:' || resolved.origin !== expectedOrigin || !resolved.pathname.includes('/documents/')) {
    throw new Error('El enlace al folleto no pertenece al dominio HTTPS oficial de Avanza.');
  }
  return resolved.toString();
}

function hasLineHeading(text, lineCode) {
  const normalized = text.toUpperCase();
  if (lineCode === 'C') return /\bC\s+(?:CIRCULAR|CIRCULAR\s*[-–—])/i.test(normalized);
  if (lineCode === 'EX') return /\bEX\b|\bLINEA\s+EXPRES\b/i.test(normalized);
  return new RegExp(`\\b${escapeRegExp(lineCode)}\\b`, 'i').test(normalized);
}

function hasTimeToken(text, time) {
  const [rawHour, minute] = String(time).split(':');
  if (!/^\d{1,2}$/.test(rawHour || '') || !/^\d{2}$/.test(minute || '')) return false;
  const hour = String(Number(rawHour));
  const pattern = new RegExp(`(?:^|\\D)0?${escapeRegExp(hour)}:${escapeRegExp(minute)}(?!\\d)`);
  return pattern.test(text);
}

export function validateExtractedBrochure(text, schedules) {
  const sourceText = String(text || '').replace(/\s+/g, ' ').trim();
  const errors = [];
  const warnings = [];
  if (sourceText.length < 1200) errors.push('El texto extraído es demasiado corto para ser un folleto de horarios válido.');

  const missingLines = OFFICIAL_LINE_CODES.filter(line => !hasLineHeading(sourceText, line));
  if (missingLines.length) errors.push(`No se detectaron encabezados para estas líneas: ${missingLines.join(', ')}.`);

  const scheduleCoverage = [];
  for (const lineCode of OFFICIAL_LINE_CODES) {
    const schedule = schedules?.[lineCode];
    const firstStop = schedule?.stops?.find(stop => Array.isArray(stop.tripTimes));
    const publishedTimes = [...new Set((firstStop?.tripTimes || []).filter(Boolean))];
    const missingTimes = publishedTimes.filter(time => !hasTimeToken(sourceText, time));
    scheduleCoverage.push({
      lineCode,
      stopName: firstStop?.name || null,
      appDepartureCount: publishedTimes.length,
      foundInBrochureCount: publishedTimes.length - missingTimes.length,
      missingAppDepartureTimes: missingTimes
    });

    if (!publishedTimes.length) warnings.push(`No hay una secuencia de horarios inicial que comprobar para ${lineCode}.`);
    if (missingTimes.length) {
      warnings.push(`${lineCode}: ${missingTimes.length} horario(s) de la parada inicial de la app no aparecen en el folleto extraído.`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    scheduleCoverage
  };
}

export function createAvanzaReviewReport({
  observedAt,
  listingUrl,
  brochureUrl,
  sha256,
  etag = null,
  lastModified = null,
  baseline = {},
  validation
}) {
  const reviewedHash = typeof baseline.lastReviewedSha256 === 'string'
    ? baseline.lastReviewedSha256.toLowerCase()
    : '';
  const reviewedUrl = typeof baseline.lastReviewedDocumentUrl === 'string'
    ? baseline.lastReviewedDocumentUrl
    : '';
  const hasApprovedBaseline = /^[a-f\d]{64}$/.test(reviewedHash) && Boolean(reviewedUrl);
  const documentChanged = !hasApprovedBaseline || reviewedHash !== sha256 || reviewedUrl !== brochureUrl;
  const hasCoverageGaps = validation.warnings.length > 0;
  const needsHumanReview = documentChanged || !validation.ok || hasCoverageGaps;

  return {
    status: validation.ok ? (needsHumanReview ? 'REVIEW_REQUIRED' : 'NO_CHANGE') : 'SOURCE_VALIDATION_FAILED',
    needsHumanReview,
    observedAt,
    listingUrl,
    brochureUrl,
    sha256,
    etag,
    lastModified,
    baseline: {
      lastReviewedDocumentUrl: reviewedUrl || null,
      lastReviewedSha256: hasApprovedBaseline ? reviewedHash : null
    },
    documentChanged,
    validation
  };
}

export function renderAvanzaReviewMarkdown(report, artifactPaths = {}) {
  const statusText = report.status === 'NO_CHANGE'
    ? 'Sin cambios frente a la revisión aprobada.'
    : report.status === 'SOURCE_VALIDATION_FAILED'
      ? 'Falló la validación de la fuente; no se deben importar cambios.'
      : 'Revisión humana necesaria; no se modificaron los horarios de la aplicación.';
  const coverage = report.validation.scheduleCoverage.map(item => {
    const gaps = item.missingAppDepartureTimes.length
      ? ` · faltan: ${item.missingAppDepartureTimes.join(', ')}`
      : '';
    return `| ${item.lineCode} | ${item.stopName || '—'} | ${item.foundInBrochureCount}/${item.appDepartureCount} |${gaps}`;
  });
  const findings = [
    ...report.validation.errors.map(message => `- **Error:** ${message}`),
    ...report.validation.warnings.map(message => `- **Revisar:** ${message}`)
  ];

  return [
    '# Informe de revisión de horarios Avanza Soria',
    '',
    `**Resultado:** ${statusText}`,
    `**Consultado:** ${report.observedAt}`,
    `**Página oficial:** ${report.listingUrl}`,
    `**Folleto enlazado:** ${report.brochureUrl}`,
    `**SHA-256:** \`${report.sha256}\``,
    `**ETag:** ${report.etag || 'no informado'}`,
    `**Última modificación HTTP:** ${report.lastModified || 'no informada'}`,
    `**Folleto aprobado previamente:** ${report.baseline.lastReviewedDocumentUrl || 'ninguno'}`,
    `**Hash aprobado previamente:** ${report.baseline.lastReviewedSha256 || 'ninguno'}`,
    '',
    '## Comparación de cobertura',
    '',
    '| Línea | Primera parada de la matriz local | Horarios locales encontrados en el folleto |',
    '| --- | --- | --- |',
    ...coverage,
    '',
    '## Hallazgos',
    '',
    ...(findings.length ? findings : ['- No se detectaron diferencias automáticas en la comprobación limitada. La coincidencia de horas no sustituye una revisión humana de paradas, recorridos y excepciones.']),
    '',
    '## Artefactos de esta ejecución',
    '',
    `- PDF oficial: \`${artifactPaths.pdfPath || 'no disponible'}\``,
    `- Texto extraído con pdftotext: \`${artifactPaths.textPath || 'no disponible'}\``,
    '',
    '## Acción recomendada',
    '',
    '1. Abrir el PDF oficial y contrastar por línea las paradas, secuencias, días de servicio, horas y prolongaciones con `src/data/avanzaSchedules.js`, `src/data/soriaLinesData.js` y `src/data/topologyMap.js`.',
    '2. Si hay cambios, preparar un cambio de código separado para revisión; este proceso no edita datos ni publica horarios automáticamente.',
    '3. Solo después de aprobar la comparación, guardar el URL y SHA-256 revisados en `src/data/avanzaSource.json`.',
    ''
  ].join('\n');
}

export function validateSourceBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 5 || bytes.length > MAX_SOURCE_BYTES) {
    throw new Error('El archivo oficial está vacío o supera el límite de 20 MiB.');
  }
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('El recurso enlazado por Avanza no es un PDF válido.');
  }
}
