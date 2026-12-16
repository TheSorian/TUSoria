import { describe, expect, it } from 'vitest';
import { validateAlertDocument } from '../lib/alertValidation.js';

const updatedAt = '2026-12-14T12:00:00.000Z';

function validAlert(overrides = {}) {
  return {
    id: 'roadworks-l2',
    title: 'Obras en la línea L2',
    description: 'Parada provisional junto a la avenida.',
    severity: 'warning',
    lines: ['L2', 'L2'],
    status: 'published',
    startsAt: null,
    endsAt: null,
    source: 'manual',
    sourceUrl: 'https://soria.avanzagrupo.com/avisos',
    ...overrides
  };
}

describe('validateAlertDocument', () => {
  it('normalizes valid alerts and removes duplicate line codes', () => {
    const result = validateAlertDocument({ alerts: [validAlert()] }, updatedAt);
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ version: 1, updatedAt });
    expect(result.data.alerts[0]).toMatchObject({ id: 'roadworks-l2', status: 'published', updatedAt });
    expect(result.data.alerts[0].lines).toEqual(['L2']);
  });

  it('accepts an empty alert list', () => {
    expect(validateAlertDocument({ alerts: [] }, updatedAt).data.alerts).toEqual([]);
  });

  it('rejects duplicate identifiers and unsupported line codes', () => {
    const duplicate = validateAlertDocument({ alerts: [validAlert(), validAlert()] }, updatedAt);
    expect(duplicate.ok).toBe(false);
    expect(duplicate.error).toContain('repetido');

    const invalidLine = validateAlertDocument({ alerts: [validAlert({ lines: ['L99'] })] }, updatedAt);
    expect(invalidLine.ok).toBe(false);
    expect(invalidLine.error).toContain('líneas');
  });

  it('rejects draft statuses outside the supported states and invalid dates', () => {
    expect(validateAlertDocument({ alerts: [validAlert({ status: 'scheduled' })] }, updatedAt).ok).toBe(false);
    expect(validateAlertDocument({ alerts: [validAlert({ startsAt: '14/12/2026 12:00' })] }, updatedAt).ok).toBe(false);
    expect(validateAlertDocument({ alerts: [validAlert({
      startsAt: '2026-12-15T12:00:00.000Z',
      endsAt: '2026-12-14T12:00:00.000Z'
    })] }, updatedAt).ok).toBe(false);
  });

  it('only accepts HTTPS source URLs without embedded credentials', () => {
    expect(validateAlertDocument({ alerts: [validAlert({ sourceUrl: 'http://example.com' })] }, updatedAt).ok).toBe(false);
    expect(validateAlertDocument({ alerts: [validAlert({ sourceUrl: 'https://user:pass@example.com' })] }, updatedAt).ok).toBe(false);
    expect(validateAlertDocument({ alerts: [validAlert({ sourceUrl: null })] }, updatedAt).ok).toBe(true);
  });

  it('rejects missing required content and excessive alert counts', () => {
    expect(validateAlertDocument({ alerts: [validAlert({ title: ' ' })] }, updatedAt).ok).toBe(false);
    expect(validateAlertDocument({ alerts: Array.from({ length: 101 }, (_, index) => validAlert({ id: `notice-${index}` })) }, updatedAt).ok).toBe(false);
  });
});
