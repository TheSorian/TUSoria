import { describe, expect, it } from 'vitest';
import {
  createAvanzaReviewReport,
  findOfficialBrochureUrl,
  validateExtractedBrochure,
  validateSourceBytes
} from '../scripts/avanzaSyncCore.mjs';

const listingUrl = 'https://soria.avanzagrupo.com/todas-las-lineas';
const brochureUrl = 'https://soria.avanzagrupo.com/documents/d/soria/folleto-lineas-y-horarios-soria_web_septiembre2025_comprimido';
const validText = `${'Folleto horarios de transporte urbano. '.repeat(50)} L1 L2 L3 L4 L4E C Circular EX 7:09 08:00`;
const schedules = Object.fromEntries(
  ['L1', 'L2', 'L3', 'L4', 'L4E', 'C', 'EX'].map(line => [line, {
    stops: [{ name: 'Parada inicial', tripTimes: ['07:09', '08:00'] }]
  }])
);

describe('official Avanza schedule review', () => {
  it('finds the official brochure link in the live-lines page markup', () => {
    const html = '<a href="/documents/d/soria/folleto-lineas-y-horarios-soria_web_septiembre2025_comprimido">Descargar mapa y horarios</a>';
    expect(findOfficialBrochureUrl(html, listingUrl)).toBe(brochureUrl);
  });

  it('rejects a brochure link outside the official HTTPS origin', () => {
    const html = '<a href="https://example.invalid/documents/horarios.pdf">Descargar mapa y horarios</a>';
    expect(() => findOfficialBrochureUrl(html, listingUrl)).toThrow('no pertenece al dominio HTTPS oficial');
  });

  it('validates required urban lines and compares first-stop timetable times', () => {
    const result = validateExtractedBrochure(validText, schedules);
    expect(result.ok).toBe(true);
    expect(result.scheduleCoverage).toHaveLength(7);
    expect(result.scheduleCoverage[0].missingAppDepartureTimes).toEqual([]);
  });

  it('flags timetable entries absent from the official text for human review', () => {
    const changed = Object.fromEntries(Object.entries(schedules).map(([line, schedule]) => [line, {
      stops: [{ ...schedule.stops[0], tripTimes: ['07:09', '11:42'] }]
    }]));
    const validation = validateExtractedBrochure(validText, changed);
    expect(validation.ok).toBe(true);
    expect(validation.warnings.some(warning => warning.includes('no aparecen'))).toBe(true);

    const report = createAvanzaReviewReport({
      observedAt: '2026-12-14T00:00:00.000Z', listingUrl, brochureUrl,
      sha256: 'a'.repeat(64), baseline: { lastReviewedDocumentUrl: brochureUrl, lastReviewedSha256: 'a'.repeat(64) },
      validation
    });
    expect(report.status).toBe('REVIEW_REQUIRED');
    expect(report.needsHumanReview).toBe(true);
  });

  it('does not consider a detected document approved without a human-approved hash', () => {
    const validation = validateExtractedBrochure(validText, schedules);
    const report = createAvanzaReviewReport({
      observedAt: '2026-12-14T00:00:00.000Z', listingUrl, brochureUrl,
      sha256: 'b'.repeat(64), baseline: {}, validation
    });
    expect(report.documentChanged).toBe(true);
    expect(report.status).toBe('REVIEW_REQUIRED');
  });

  it('requires a PDF signature and rejects non-PDF responses', () => {
    expect(() => validateSourceBytes(Buffer.from('%PDF-1.7 sample'))).not.toThrow();
    expect(() => validateSourceBytes(Buffer.from('<html>no pdf</html>'))).toThrow('no es un PDF válido');
  });
});
