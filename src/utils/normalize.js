export function normalizeOptionalId(value) {
  return String(value || '').trim() || null
}
