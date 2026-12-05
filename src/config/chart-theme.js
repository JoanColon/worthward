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

export const CHART_SERIES_COLORS = Object.freeze({
  assets: Object.freeze(['#25866f', '#345f8d', '#42968c', '#8271b8', '#5799ac', '#64966b']),
  liabilities: Object.freeze(['#bb6268', '#c18a32', '#8271b8', '#ad789f', '#98464e', '#93651f']),
  categories: Object.freeze(Object.values(EXPENSE_CATEGORY_COLORS)),
})
