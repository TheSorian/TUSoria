export function isAlertActive(alert, now = new Date()) {
  if (!alert || alert.status !== 'published') return false;

  const timestamp = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(timestamp)) return false;

  if (alert.startsAt) {
    const startsAt = Date.parse(alert.startsAt);
    if (!Number.isFinite(startsAt) || startsAt > timestamp) return false;
  }

  if (alert.endsAt) {
    const endsAt = Date.parse(alert.endsAt);
    if (!Number.isFinite(endsAt) || endsAt <= timestamp) return false;
  }

  return true;
}

export function getActiveServiceAlerts(alerts = [], now = new Date()) {
  if (!Array.isArray(alerts)) return [];
  return alerts.filter(alert => isAlertActive(alert, now));
}
