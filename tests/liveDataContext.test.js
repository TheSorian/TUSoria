import { describe, expect, it } from 'vitest';
import {
  DEAD_THRESHOLD_MS,
  ETA_CACHE_TTL_MS,
  INITIAL_POLL_MS,
  MAX_POLL_MS,
  STALE_THRESHOLD_MS,
  nextLivePollDelay,
  shouldPollLiveData
} from '../src/context/liveDataPolicy.js';

describe('LiveDataContext polling policy', () => {
  it('aligns refresh and ETA caches with the server-side 20-second freshness window', () => {
    expect(INITIAL_POLL_MS).toBe(20_000);
    expect(ETA_CACHE_TTL_MS).toBe(20_000);
  });

  it('backs off after errors and resets to the normal cadence after success', () => {
    expect(nextLivePollDelay(INITIAL_POLL_MS, false)).toBe(40_000);
    expect(nextLivePollDelay(40_000, false)).toBe(MAX_POLL_MS);
    expect(nextLivePollDelay(MAX_POLL_MS, false)).toBe(MAX_POLL_MS);
    expect(nextLivePollDelay(MAX_POLL_MS, true)).toBe(INITIAL_POLL_MS);
  });

  it('does not poll while the view is disabled, hidden, or offline', () => {
    expect(shouldPollLiveData(false, 'visible', true)).toBe(false);
    expect(shouldPollLiveData(true, 'hidden', true)).toBe(false);
    expect(shouldPollLiveData(true, 'visible', false)).toBe(false);
    expect(shouldPollLiveData(true, 'visible', true)).toBe(true);
  });

  it('sets stale/dead thresholds wider than a normal refresh interval', () => {
    expect(STALE_THRESHOLD_MS).toBeGreaterThan(INITIAL_POLL_MS);
    expect(DEAD_THRESHOLD_MS).toBeGreaterThan(STALE_THRESHOLD_MS);
  });
});
