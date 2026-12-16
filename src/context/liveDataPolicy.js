export const INITIAL_POLL_MS = 20_000;
export const MAX_POLL_MS = 60_000;
export const STALE_THRESHOLD_MS = 45_000;
export const DEAD_THRESHOLD_MS = 180_000;
export const ETA_CACHE_TTL_MS = 20_000;

export function nextLivePollDelay(currentDelay, succeeded) {
  if (succeeded) return INITIAL_POLL_MS;
  return Math.min(MAX_POLL_MS, Math.max(INITIAL_POLL_MS, currentDelay * 2));
}

export function shouldPollLiveData(enabled, visibilityState, isOnline) {
  return Boolean(enabled) && visibilityState !== 'hidden' && isOnline !== false;
}
