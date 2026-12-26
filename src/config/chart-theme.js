// Accents used by illustrations (Learn, Strategy, Achievements, real-estate projection) that sit
// outside the semantic palette; kept here so repeated uses share one value.
export const ACCENT_COLORS = Object.freeze({
  violet: '#8754ed',
  blue: '#0870d8',
  teal: '#39a8a3',
  orange: '#e58b43',
  rose: '#dc4c64',
})

export const CHART_COLORS = Object.freeze({
  ink: '#172b40',
  copy: '#52677c',
  muted: '#607387',
  mutedLight: '#8291a0',
  axis: '#d1dae3',
  axisSoft: '#e1e6eb',
  grid: '#edf1f5',
  inverse: '#fff',
  primary: '#345f8d',
  success: '#25866f',
  successDark: '#1d6d59',
  danger: '#bb6268',
  purple: '#8271b8',
  teal: '#42968c',
  blue: '#518eb9',
  warning: '#c18a32',
})

export const EXPENSE_CATEGORY_COLORS = Object.freeze({
  housing: '#6475a0',
  transportation: '#518eb9',
  food: '#c18a32',
  utilities: '#647d8e',
  healthcare: '#42968c',
  debt: '#bb6268',
  personal: '#8271b8',
  leisure: '#64966b',
  travel: '#ad789f',
  education_childcare: '#5799ac',
  other: '#8291a0',
})

// Level 1 category identities, keyed by persisted category ID. Assets and
// Liabilities keep the colours previously assigned by catalogue position.
const ASSET_CATEGORY_COLORS = Object.freeze({
  real_estate: '#25866f',
  investment: '#345f8d',
  cash: '#42968c',
  business: '#8271b8',
  vehicle_valuable: '#5799ac',
  other: '#64966b',
})

const LIABILITY_CATEGORY_COLORS = Object.freeze({
  mortgage: '#bb6268',
  car_loan: '#c18a32',
  student_loan: '#ad789f',
  personal_loan: '#8271b8',
  credit_card_debt: '#98464e',
  other_debt: '#93651f',
})

const INCOME_CATEGORY_COLORS = Object.freeze({
  employment: '#25866f',
  business: '#42968c',
  rental: '#345f8d',
  investments: '#8271b8',
  pensions_benefits: '#5799ac',
  other: '#8291a0',
})

const CATEGORY_COLORS_BY_DOMAIN = Object.freeze({
  assets: ASSET_CATEGORY_COLORS,
  liabilities: LIABILITY_CATEGORY_COLORS,
  income: INCOME_CATEGORY_COLORS,
  expenses: EXPENSE_CATEGORY_COLORS,
})

const CATEGORY_FALLBACK_COLORS = Object.freeze({
  assets: ASSET_CATEGORY_COLORS.other,
  liabilities: LIABILITY_CATEGORY_COLORS.other_debt,
  income: INCOME_CATEGORY_COLORS.other,
  expenses: EXPENSE_CATEGORY_COLORS.other,
})

export function financialCategoryColor(domain, categoryId) {
  return CATEGORY_COLORS_BY_DOMAIN[domain]?.[categoryId] || CATEGORY_FALLBACK_COLORS[domain]
}

export const CHART_SERIES_COLORS = Object.freeze({
  assets: Object.freeze(['#25866f', '#345f8d', '#42968c', '#8271b8', '#5799ac', '#64966b']),
  liabilities: Object.freeze(['#bb6268', '#c18a32', '#8271b8', '#ad789f', '#98464e', '#93651f']),
  categories: Object.freeze(Object.values(EXPENSE_CATEGORY_COLORS)),
})
