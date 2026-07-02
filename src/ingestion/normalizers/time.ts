/**
 * Pure time normalizers. Everything persisted is UTC; localization is a
 * display-only helper (catalog T1).
 */

/**
 * Parses an ISO-8601 timestamp to a UTC `Date`. Accepts `Z`, `+03:00`, and the
 * colon-less `+0300` offset form (which `Date` does not parse reliably) by
 * inserting the missing colon first.
 */
export function parseToUtc(value: string): Date {
  const normalized = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Unparseable timestamp: ${value}`);
  }
  return date;
}

/**
 * Formats a UTC instant as wall-clock time in Asia/Riyadh (fixed UTC+3, no DST).
 * Display helper only — never persisted.
 */
export function localizeToRiyadh(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
