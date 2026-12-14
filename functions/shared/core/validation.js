export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function assertText(value, message) {
  if (!String(value || '').trim()) throw new Error(message)
}
