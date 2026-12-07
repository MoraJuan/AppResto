const locale = 'es-AR'

type DateInput = string | number | Date

function format(value: DateInput, options: Intl.DateTimeFormatOptions, timeZone?: string) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.valueOf())) return String(value)
  try {
    return date.toLocaleString(locale, timeZone ? { ...options, timeZone } : options)
  } catch (error) {
    // An unknown IANA zone throws RangeError: fall back to the browser zone.
    if (error instanceof RangeError && timeZone) return date.toLocaleString(locale, options)
    throw error
  }
}

/** Date and time, e.g. "7/12/2026, 14:05:00". Invalid values are returned unchanged. */
export function formatDateTime(value: DateInput, timeZone?: string) {
  return format(value, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }, timeZone)
}

/** Date only, e.g. "7/12/2026". Invalid values are returned unchanged. */
export function formatDate(value: DateInput, timeZone?: string) {
  return format(value, { year: 'numeric', month: 'numeric', day: 'numeric' }, timeZone)
}

/** Hours and minutes, e.g. "14:05". Invalid values are returned unchanged. */
export function formatTime(value: DateInput, timeZone?: string) {
  return format(value, { hour: '2-digit', minute: '2-digit' }, timeZone)
}
