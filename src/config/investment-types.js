// Icon, tone (`.mix-card-icon`) and name of Cash and every investment type wherever they are listed.
export const INVESTMENT_TYPE_META = Object.freeze({
  cash: { labelKey: 'whatIf.cash.title', icon: 'savings', tone: 'cash-return' },
  stockMarket: {
    labelKey: 'plan.investments.stockMarket',
    icon: 'trending_up',
    tone: 'stock-market',
  },
  realEstate: { labelKey: 'plan.investments.realEstate', icon: 'apartment', tone: 'real-estate' },
  fixedIncome: {
    labelKey: 'plan.investments.fixedIncome',
    icon: 'account_balance',
    tone: 'fixed-income',
  },
  crypto: { labelKey: 'plan.investments.crypto', icon: 'currency_bitcoin', tone: 'crypto' },
  businessEquity: {
    labelKey: 'plan.investments.businessEquity',
    icon: 'business_center',
    tone: 'business',
  },
  other: { labelKey: 'plan.investments.other', icon: 'category', tone: 'other' },
})
