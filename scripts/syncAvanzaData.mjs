#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AVANZA_FULL_SCHEDULES } from '../src/data/avanzaSchedules.js';
import {
  createAvanzaReviewReport,
  findOfficialBrochureUrl,
  renderAvanzaReviewMarkdown,
  validateExtractedBrochure,
  validateSourceBytes
} from './avanzaSyncCore.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTING_URL = 'https://soria.avanzagrupo.com/todas-las-lineas';
const BASELINE_PATH = path.join(PROJECT_ROOT, 'src/data/avanzaSource.json');
const REVIEW_DIR = process.env.AVANZA_REVIEW_DIR || path.join(os.tmpdir(), 'tusoria-avanza-review');
const REQUEST_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(url, headers) {
  return fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
}

async function writeFailure(error) {
  await fs.mkdir(REVIEW_DIR, { recursive: true });
  const failure = {
    status: 'SOURCE_CHECK_FAILED',
    observedAt: new Date().toISOString(),
    listingUrl: LISTING_URL,
    error: error.message || 'La comprobación no pudo completarse.'
  };
  await fs.writeFile(path.join(REVIEW_DIR, 'failure.json'), `${JSON.stringify(failure, null, 2)}\n`);
  await fs.writeFile(path.join(REVIEW_DIR, 'review.md'), [
    '# Informe de revisión de horarios Avanza Soria',
    '',
    '**Resultado:** no se pudo consultar o validar la fuente oficial.',
    `**Consultado:** ${failure.observedAt}`,
    `**Página:** ${LISTING_URL}`,
    `**Error:** ${failure.error}`,
    '',
    'No se modificaron ni publicaron horarios. Revisa la conectividad, el enlace oficial y la disponibilidad de `pdftotext` (paquete `poppler-utils`).',
    ''
  ].join('\n'));
  console.error(`[TUSoria Sync] ${failure.error}`);
}

async function main() {
  await fs.mkdir(REVIEW_DIR, { recursive: true });
  const listingResponse = await fetchWithTimeout(LISTING_URL, {
    Accept: 'text/html,application/xhtml+xml'
  });
  if (!listingResponse.ok) throw new Error(`Avanza devolvió HTTP ${listingResponse.status} en la página de líneas.`);

  const listingHtml = await listingResponse.text();
  const brochureUrl = findOfficialBrochureUrl(listingHtml, LISTING_URL);
  const brochureResponse = await fetchWithTimeout(brochureUrl, { Accept: 'application/pdf' });
  if (!brochureResponse.ok) throw new Error(`Avanza devolvió HTTP ${brochureResponse.status} al descargar el folleto.`);

  const effectiveUrl = new URL(brochureResponse.url || brochureUrl);
  if (effectiveUrl.origin !== new URL(LISTING_URL).origin) {
    throw new Error('La descarga redirigió fuera del dominio oficial de Avanza; requiere revisión manual.');
  }

  const pdfBytes = Buffer.from(await brochureResponse.arrayBuffer());
  validateSourceBytes(pdfBytes);
  const sha256 = createHash('sha256').update(pdfBytes).digest('hex');
  const pdfPath = path.join(REVIEW_DIR, 'official-brochure.pdf');
  const textPath = path.join(REVIEW_DIR, 'official-brochure.txt');
  await fs.writeFile(pdfPath, pdfBytes);

  let extractedText;
  try {
    extractedText = execFileSync('pdftotext', ['-layout', pdfPath, '-'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (error) {
    const detail = error.code === 'ENOENT'
      ? 'No se encontró pdftotext. Instala poppler-utils para extraer el folleto.'
      : `pdftotext no pudo extraer el folleto: ${String(error.stderr || error.message).trim()}`;
    throw new Error(detail);
  }
  await fs.writeFile(textPath, extractedText);

  const baseline = JSON.parse(await fs.readFile(BASELINE_PATH, 'utf8'));
  const validation = validateExtractedBrochure(extractedText, AVANZA_FULL_SCHEDULES);
  const report = createAvanzaReviewReport({
    observedAt: new Date().toISOString(),
    listingUrl: LISTING_URL,
    brochureUrl,
    sha256,
    etag: brochureResponse.headers.get('etag'),
    lastModified: brochureResponse.headers.get('last-modified'),
    baseline,
    validation
  });

  await fs.writeFile(path.join(REVIEW_DIR, 'review.json'), `${JSON.stringify(report, null, 2)}\n`);
  await fs.writeFile(path.join(REVIEW_DIR, 'review.md'), renderAvanzaReviewMarkdown(report, {
    pdfPath: 'official-brochure.pdf',
    textPath: 'official-brochure.txt'
  }));
  await fs.writeFile(path.join(REVIEW_DIR, 'detected-source.json'), `${JSON.stringify({
    listingUrl: LISTING_URL,
    brochureUrl,
    observedAt: report.observedAt,
    sha256,
    etag: report.etag,
    lastModified: report.lastModified
  }, null, 2)}\n`);

  console.log(`[TUSoria Sync] ${report.status}`);
  console.log(`[TUSoria Sync] Official brochure: ${brochureUrl}`);
  console.log(`[TUSoria Sync] SHA-256: ${sha256}`);
  console.log(`[TUSoria Sync] Review report: ${path.join(REVIEW_DIR, 'review.md')}`);
  if (report.needsHumanReview) {
    console.log('[TUSoria Sync] No application data was changed. Review the PDF/text/report before updating schedules.');
  }
  if (!validation.ok) process.exitCode = 1;
}

main().catch(async error => {
  await writeFailure(error);
  process.exitCode = 1;
});
