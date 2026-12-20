/** Pure helpers shared by the Learn simulators: input validation, formatting and chart geometry. */

export const defaultValues = (fields) =>
  Object.fromEntries(fields.map((field) => [field.key, field.value]))

/** Returns `{ value }` for a usable input, or `{ error }` with a readable message. */
export function parseField(field, raw) {
  const value = String(raw).trim() === '' ? NaN : Number(raw)
  const valid =
    Number.isFinite(value) &&
    value >= field.min &&
    value <= field.max &&
    (!field.integer || Number.isInteger(value))
  if (valid) return { value }
  const kind = field.integer ? 'a whole number' : 'a number'
  return { error: `Enter ${kind} from ${formatAmount(field.min)} to ${formatAmount(field.max)}.` }
}

const amountFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const moneyFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export const formatAmount = (value) => amountFormat.format(value)
export const formatMoney = (value) => moneyFormat.format(value)

export function formatPercent(value, digits = 1) {
  const rounded = Number(Math.abs(value).toFixed(digits))
  const sign = rounded === 0 ? '' : value > 0 ? '+' : '−'
  return `${sign}${rounded.toFixed(digits)}%`
}

export function formatDuration(months) {
  const years = Math.floor(months / 12)
  const rest = months % 12
  return [years && `${years} yr`, rest && `${rest} mo`].filter(Boolean).join(' ') || '0 mo'
}

/** Axes for a chart whose value axis always starts at zero. `lastYear` is the right edge. */
function buildAxes({ highest, lastYear }, { width, height }) {
  const frame = { left: 62, right: width - 10, top: 12, bottom: height - 28 }
  const step = niceStep(Math.max(highest, 1) / 4)
  const top = Math.ceil(Math.max(highest, 1) / step) * step
  const span = lastYear || 1
  const x = (year) => frame.left + (year / span) * (frame.right - frame.left)
  const y = (value) => frame.bottom - (value / top) * (frame.bottom - frame.top)
  const whole = Math.floor(span)
  const years = [0, 0.25, 0.5, 0.75, 1].map((share) => Math.round(share * whole))

  return {
    frame,
    x,
    y,
    yTicks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => ({
      value: i * step,
      y: y(i * step),
    })),
    xTicks: [...new Set(years)].map((year) => ({ year, x: x(year) })),
  }
}

/**
 * Line series given as `{ className, points: [[x, value], …] }`. `x` is a year unless `xSuffix`
 * says otherwise; `marker` is an optional `[x, value]` point to highlight.
 */
export function buildLineChart(series, size, { xSuffix, marker } = {}) {
  const all = series.flatMap(({ points }) => points)
  const axes = buildAxes(
    {
      highest: Math.max(...all.map(([, value]) => value)),
      lastYear: Math.max(...all.map(([year]) => year)),
    },
    size,
  )
  return {
    ...axes,
    xSuffix,
    marker: marker && { x: axes.x(marker[0]), y: axes.y(marker[1]) },
    paths: series.map(({ className, points }) => ({
      className,
      d: points
        .map(
          ([year, value], i) =>
            `${i ? 'L' : 'M'}${axes.x(year).toFixed(1)} ${axes.y(value).toFixed(1)}`,
        )
        .join(' '),
    })),
  }
}

/**
 * Stacked monthly bars. `layers` are `{ className, key }` drawn bottom-up from the numeric `key`
 * of each row; row `i` covers month `i` to `i + 1`.
 */
export function buildStackedBars(rows, layers, size) {
  const stack = (row, count) => layers.slice(0, count).reduce((sum, l) => sum + row[l.key], 0)
  const axes = buildAxes(
    {
      highest: Math.max(...rows.map((row) => stack(row, layers.length))),
      lastYear: rows.length / 12,
    },
    size,
  )
  const width = (axes.frame.right - axes.frame.left) / Math.max(rows.length, 1)
  return {
    ...axes,
    paths: layers.map(({ className }, layer) => ({
      className,
      d: rows
        .map((row, i) => {
          const top = axes.y(stack(row, layer + 1))
          const height = axes.y(stack(row, layer)) - top
          // A slight overlap avoids hairline gaps between neighbouring months.
          return `M${axes.x(i / 12).toFixed(1)} ${top.toFixed(1)}h${(width + 0.2).toFixed(2)}v${height.toFixed(1)}h${(-width - 0.2).toFixed(2)}z`
        })
        .join(''),
    })),
  }
}

function niceStep(rough) {
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  return [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= rough) * magnitude
}
