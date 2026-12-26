import { computed, ref } from 'vue'

const DEFAULT_CURRENCY = 'EUR'
const activeCurrency = ref(DEFAULT_CURRENCY)
const formatterCache = new Map()

export const workspaceCurrency = computed(() => activeCurrency.value)
export const currencySymbol = computed(
  () =>
    currencyFormatter(activeCurrency.value)
      .formatToParts(0)
      .find((part) => part.type === 'currency')?.value || activeCurrency.value,
)

export function setWorkspaceCurrency(currency) {
  const normalized = String(currency || '')
    .trim()
    .toUpperCase()
  activeCurrency.value = /^[A-Z]{3}$/.test(normalized) ? normalized : DEFAULT_CURRENCY
}

export function formatCurrency(value) {
  return currencyFormatter(activeCurrency.value).format(value)
}

export function formatPercentage(value, maximumFractionDigits = 1) {
  return `${new Intl.NumberFormat('en-IE', { maximumFractionDigits }).format(Number(value) || 0)}%`
}

function currencyFormatter(currency) {
  if (!formatterCache.has(currency)) {
    formatterCache.set(
      currency,
      new Intl.NumberFormat('en-IE', {
        style: 'currency',
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }),
    )
  }
  return formatterCache.get(currency)
}

export function formatOptionalCurrency(value) {
  return value == null ? '—' : formatCurrency(value)
}

export function formatSignedCurrency(value) {
  return `${value >= 0 ? '+' : '−'}${formatCurrency(Math.abs(value || 0))}`
}

export function formatCompactCurrency(value) {
  return new Intl.NumberFormat('en-IE', {
    notation: 'compact',
    style: 'currency',
    currency: activeCurrency.value,
    maximumFractionDigits: 1,
  }).format(value)
}

/** Compact amount with three significant digits (`€1.08M`), for summaries whose exact value is elsewhere. */
export function formatSummaryCurrency(value) {
  if (Math.abs(value) < 1000) return formatCurrency(value)
  return new Intl.NumberFormat('en-IE', {
    notation: 'compact',
    style: 'currency',
    currency: activeCurrency.value,
    minimumSignificantDigits: 3,
    maximumSignificantDigits: 3,
  }).format(value)
}

/** Month and year of an ISO `YYYY-MM-DD` date. */
export function formatMonthYear(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`))
}

export function formatDuration(months, t) {
  const total = Math.max(0, Number(months) || 0)
  const years = Math.floor(total / 12)
  const remainingMonths = total % 12
  if (!years) return t('liabilities.mortgage.durationMonths', { months: remainingMonths })
  if (!remainingMonths) return t('liabilities.mortgage.durationYears', { years })
  return t('liabilities.mortgage.duration', { years, months: remainingMonths })
}

export function formatYears(value, t) {
  return t('progress.yearsValue', {
    value: new Intl.NumberFormat('en-IE', { maximumFractionDigits: 1 }).format(value || 0),
  })
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}
