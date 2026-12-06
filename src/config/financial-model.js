// Single definition of the four Financial model modules, shared by the drawer tree and the
// mobile "Model" bottom sheet so routes, icons, accents and copy keys are not duplicated.

export const FINANCIAL_MODEL_MODULES = [
  {
    key: 'assets',
    routeName: 'assets',
    icon: 'inventory_2',
    labelKey: 'navigation.assets',
    descriptionKey: 'navigation.modelDescriptions.assets',
    accent: 'var(--color-financial-assets)',
    routeNames: ['assets', 'asset-category', 'investment-portfolio'],
  },
  {
    key: 'liabilities',
    routeName: 'liabilities',
    icon: 'request_quote',
    labelKey: 'navigation.liabilities',
    descriptionKey: 'navigation.modelDescriptions.liabilities',
    accent: 'var(--color-financial-liabilities)',
    routeNames: ['liabilities', 'liability-category'],
  },
  {
    key: 'income',
    routeName: 'income',
    icon: 'payments',
    labelKey: 'navigation.income',
    descriptionKey: 'navigation.modelDescriptions.income',
    accent: 'var(--color-financial-income)',
    routeNames: ['income', 'income-category'],
  },
  {
    key: 'expenses',
    routeName: 'expenses',
    icon: 'credit_card',
    labelKey: 'navigation.expenses',
    descriptionKey: 'navigation.modelDescriptions.expenses',
    accent: 'var(--color-financial-expenses)',
    routeNames: ['expenses', 'expense-category'],
  },
]

export const FINANCIAL_MODEL_ROUTE_NAMES = FINANCIAL_MODEL_MODULES.flatMap(
  ({ routeNames }) => routeNames,
)
