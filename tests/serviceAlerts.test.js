import { describe, expect, it } from 'vitest';
import { getActiveServiceAlerts, isAlertActive } from '../src/utils/serviceAlerts';

const now = new Date('2026-12-14T12:00:00.000Z');

function makeAlert(overrides = {}) {
  return {
    id: 'works-l2',
    title: 'Works on route L2',
    description: 'A stop is temporarily relocated.',
    status: 'published',
    startsAt: null,
    endsAt: null,
    ...overrides
  };
}

describe('service alert visibility', () => {
  it('only considers explicitly published alerts', () => {
    expect(isAlertActive(makeAlert(), now)).toBe(true);
    expect(isAlertActive(makeAlert({ status: 'draft' }), now)).toBe(false);
    expect(isAlertActive(makeAlert({ status: undefined }), now)).toBe(false);
  });

  it('respects the start boundary and hides future alerts', () => {
    expect(isAlertActive(makeAlert({ startsAt: '2026-12-14T12:00:00.000Z' }), now)).toBe(true);
    expect(isAlertActive(makeAlert({ startsAt: '2026-12-14T12:00:01.000Z' }), now)).toBe(false);
    expect(isAlertActive(makeAlert({ startsAt: 'invalid' }), now)).toBe(false);
  });

  it('hides an alert at and after its exclusive expiry time', () => {
    expect(isAlertActive(makeAlert({ endsAt: '2026-12-14T12:00:01.000Z' }), now)).toBe(true);
    expect(isAlertActive(makeAlert({ endsAt: '2026-12-14T12:00:00.000Z' }), now)).toBe(false);
    expect(isAlertActive(makeAlert({ endsAt: '2026-12-14T11:59:59.000Z' }), now)).toBe(false);
    expect(isAlertActive(makeAlert({ endsAt: 'invalid' }), now)).toBe(false);
  });

  it('filters non-arrays and returns only active published notices', () => {
    const alerts = [
      makeAlert(),
      makeAlert({ id: 'draft', status: 'draft' }),
      makeAlert({ id: 'future', startsAt: '2026-12-15T00:00:00.000Z' }),
      makeAlert({ id: 'expired', endsAt: '2026-12-13T23:59:59.000Z' })
    ];

    expect(getActiveServiceAlerts(alerts, now).map(alert => alert.id)).toEqual(['works-l2']);
    expect(getActiveServiceAlerts(null, now)).toEqual([]);
  });
});
