/**
 * Deterministic generator of the canonical `worthward_demo` fixture: a shared workspace of a couple
 * with five complete years (2022-01 … 2026-12) of closed months plus the open month.
 *
 * Nothing financial is re-implemented here. Items are validated with the same canonical validators
 * as the callables, and every month of `financialYears` is produced with the shared month builders
 * (`buildPositionMonth`, `buildIncomeMonth`, `buildExpenseMonth`) and the shared position engine
 * (`calculatePositionsAt`) the backend uses. This module only invents the household: its items,
 * its amounts over time, and the Tracker entries.
 */
import { DEMO_REFERENCE_DATE, DEMO_WORKSPACE_ID } from '../../shared/workspaces/demo.js'
import { CALENDAR_MONTH_IDS } from '../../shared/core/calendar-months.js'
import { roundMoneyOrZero as money } from '../../shared/core/money.js'
import { calculatePositionsAt } from '../../shared/positions/position-calculations.js'
import {
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
} from '../../shared/positions/month-builders.js'
import { assetCategories } from '../../shared/assets/categories.js'
import { liabilityCategories } from '../../shared/liabilities/categories.js'
import { incomeCategories } from '../../shared/income/categories.js'
import {
  defaultExpenseNecessity,
  expenseCategoryIds,
  unclassifiedSubcategoryId,
} from '../../shared/expenses/categories.js'
import {
  buildMonthlyExpenseSchedule,
  calculateExpenseAmountForMonth,
} from '../../shared/expenses/calculations.js'
import { calculateFrenchMortgageMonthlyPayment } from '../../shared/liabilities/mortgage.js'
import { calculateRealEstateValuation } from '../../shared/assets/real-estate.js'
import { normalizeWhatIfConfig, STRATEGY_SCHEMA_VERSION } from '../../shared/plan/what-if.js'
import { milestoneDefinitions } from '../../shared/milestones/definitions.js'
import { validatedCanonicalItem } from '../../features/financial-model/canonical.js'
import { normalizeInvestmentPortfolio } from '../../features/investment-portfolios/schema.js'

export const ALEX = 'demo-alex'
export const SAM = 'demo-sam'
export const FIRST_YEAR = 2022
export const LAST_YEAR = Number(DEMO_REFERENCE_DATE.slice(0, 4))
export const REFERENCE_PERIOD = DEMO_REFERENCE_DATE.slice(0, 7)
/** First month with Tracker records (the household started tracking mid-2024). */
export const TRACKING_START = '2024-07'

const ROOT = `workspaces/${DEMO_WORKSPACE_ID}`
const WORKSPACE_CREATED = '2022-01-05T09:00:00.000Z'
const PRO_UNTIL = new Date('2099-01-01T00:00:00.000Z')
const ENTITLEMENT = { tier: 'pro', expiresAt: PRO_UNTIL, lastProEndedAt: null }
const MEMBER_IDS = [ALEX, SAM]
const SPREADSHEET_ID = 'worthward-demo-portfolio'

const ts = (iso) => ({ $timestamp: iso })
const pad = (value) => String(value).padStart(2, '0')
const lastDayOf = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const own = (alex, sam = 100 - alex) => {
  const shares = [
    ...(alex > 0 ? [{ memberId: ALEX, percentage: alex }] : []),
    ...(sam > 0 ? [{ memberId: SAM, percentage: sam }] : []),
  ]
  return { mode: shares.length > 1 ? 'shared' : 'single', shares }
}
const both = own(50)
const alexOnly = own(100, 0)
const samOnly = own(0, 100)

function periods() {
  const result = []
  for (let year = FIRST_YEAR; year <= LAST_YEAR; year += 1) {
    for (let month = 1; month <= 12; month += 1) {
      const period = `${year}-${pad(month)}`
      if (period <= REFERENCE_PERIOD) result.push({ year, month, period })
    }
  }
  return result
}

function random(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  next.between = (min, max) => min + (max - min) * next()
  next.int = (min, max) => Math.floor(next.between(min, max + 1))
  next.pick = (list) => list[next.int(0, list.length - 1)]
  next.normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  return next
}

const audit = (createdAt = WORKSPACE_CREATED, updatedAt = '2026-12-01T10:00:00.000Z') => ({
  createdAt: ts(createdAt),
  createdBy: ALEX,
  updatedAt: ts(updatedAt),
  updatedBy: ALEX,
})

// ---------------------------------------------------------------------------------------------
// Household model
// ---------------------------------------------------------------------------------------------

const HOME_ID = 'demo-home'
const RENTAL_ID = 'demo-rental-flat'
const PORTFOLIO_ID = 'demo-portfolio'
const MORTGAGE_ID = 'demo-mortgage'

const MORTGAGE = (() => {
  const originalPrincipal = 228000
  const annualInterestRate = 2.9
  const termMonths = 360
  return {
    schemaVersion: 2,
    originalPrincipal,
    annualInterestRate,
    termMonths,
    startDate: '2023-03-10',
    monthlyPayment: calculateFrenchMortgageMonthlyPayment({
      principal: originalPrincipal,
      annualInterestRate,
      termMonths,
    }),
    amortizationType: 'french',
    fixedRate: true,
    balanceAnchor: { amount: originalPrincipal, date: '2023-03-10' },
  }
})()

/** Asset definitions. `from` is the first period the item exists; `ratio` is its cash allocation. */
const ASSETS = [
  { id: HOME_ID, category: 'real_estate', sub: 'primary_home', name: 'Family home', owner: both, from: '2023-03', model: true },
  { id: RENTAL_ID, category: 'real_estate', sub: 'rental_property', name: 'Rental flat', owner: both, model: true },
  { id: PORTFOLIO_ID, category: 'investment', sub: 'brokerage', name: 'Global equity portfolio', owner: own(60), portfolio: true },
  { id: 'demo-pension', category: 'investment', sub: 'pension', name: 'Alex pension plan', owner: alexOnly },
  { id: 'demo-bonds', category: 'investment', sub: 'bonds', name: 'Government bonds', owner: both },
  { id: 'demo-crypto', category: 'investment', sub: 'crypto', name: 'Crypto', owner: samOnly },
  { id: 'demo-joint', category: 'cash', sub: 'joint_account', name: 'Joint account', owner: both },
  { id: 'demo-alex-current', category: 'cash', sub: 'current_account', name: 'Alex current account', owner: alexOnly },
  { id: 'demo-sam-savings', category: 'cash', sub: 'savings_account', name: 'Emma savings account', owner: samOnly },
  { id: 'demo-emergency', category: 'cash', sub: 'emergency_fund', name: 'Emergency fund', owner: both, cash: 2.5 },
  { id: 'demo-car', category: 'vehicle_valuable', sub: 'vehicle', name: 'Family car', owner: both },
]

const ASSET_CATEGORIES = Object.fromEntries(
  assetCategories.map(({ id }) => [
    id,
    { enabled: ['real_estate', 'investment', 'cash', 'vehicle_valuable'].includes(id) },
  ]),
)
const LIABILITY_CATEGORIES = Object.fromEntries(
  liabilityCategories.map(({ id }) => [
    id,
    { enabled: ['mortgage', 'car_loan', 'student_loan', 'credit_card_debt'].includes(id) },
  ]),
)
const INCOME_CATEGORIES = Object.fromEntries(
  incomeCategories.map(({ id }) => [
    id,
    { enabled: ['employment', 'business', 'rental', 'investments'].includes(id) },
  ]),
)
const EXPENSE_CATEGORIES = Object.fromEntries(
  expenseCategoryIds.map((id) => [id, { enabled: id !== 'education_childcare' }]),
)

const weights = (values) =>
  Object.fromEntries(CALENDAR_MONTH_IDS.map((month, index) => [month, values[index]]))

const YEARLY = (values) => (year) => values[year - FIRST_YEAR]

/**
 * Income definitions: `calculation(year, context)` returns the persisted calculation for a year.
 * Salaries rise every January; the freelance activity starts in June 2023.
 */
const INCOME = [
  {
    id: 'demo-income-alex-salary', category: 'employment', sub: 'salary', name: 'Alex salary', owner: alexOnly,
    calculation: (year) => ({ mode: 'annual_salary', annualAmount: YEARLY([38400, 40100, 42200, 44100, 46000])(year), paymentsPerYear: 14 }),
  },
  {
    id: 'demo-income-alex-bonus', category: 'employment', sub: 'bonus', name: 'Annual bonus', owner: alexOnly,
    calculation: (year) => ({ mode: 'recurring', amount: YEARLY([2200, 2500, 3000, 3200, 3600])(year), frequency: 'yearly', distribution: 'march' }),
  },
  {
    id: 'demo-income-sam-salary', category: 'employment', sub: 'salary', name: 'Emma salary', owner: samOnly,
    calculation: (year) => ({ mode: 'annual_salary', annualAmount: YEARLY([21600, 22400, 24000, 25200, 26400])(year), paymentsPerYear: 12 }),
  },
  {
    id: 'demo-income-sam-freelance', category: 'business', sub: 'freelance', name: 'Emma freelance design', owner: samOnly, from: '2023-06',
    calculation: (year) => ({
      mode: 'recurring', amount: YEARLY([0, 3600, 6200, 7800, 8600])(year), frequency: 'yearly', distribution: 'irregular',
      monthlyWeights: weights([4, 5, 6, 3, 2, 7, 2, 1, 8, 7, 6, 5]),
    }),
  },
  {
    id: 'demo-income-rent', category: 'rental', sub: 'residential_rent', name: 'Rental flat income', owner: both, propertyAssetId: RENTAL_ID,
    calculation: (year) => ({ mode: 'recurring', amount: YEARLY([720, 740, 760, 780, 800])(year), frequency: 'monthly' }),
  },
  {
    id: 'demo-income-dividends', category: 'investments', sub: 'dividends', name: 'Portfolio dividends', owner: own(60), portfolioAssetId: PORTFOLIO_ID,
    disposablePercentage: 60,
    calculation: (year, { dividendsByYear }) => ({
      mode: 'recurring', amount: dividendsByYear[year], frequency: 'yearly', distribution: 'irregular',
      monthlyWeights: weights([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    }),
  },
]

const MORTGAGE_PAYMENT = MORTGAGE.monthlyPayment

/**
 * Expense definitions in reference-year euros. Past years are discounted by 3 % a year, `from`/`to`
 * bound the period an item exists, and `monthly` (ratios of the annual amount) shapes irregular ones.
 */
const EXPENSES = [
  { key: 'rent', cat: 'housing', sub: 'mortgage_rent', name: 'Rent (old flat)', amount: 980, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both, to: '2023-03' },
  { key: 'mortgage', cat: 'housing', sub: 'mortgage_rent', name: 'Mortgage payment', amount: MORTGAGE_PAYMENT, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both, from: '2023-03', flat: true, liabilityId: MORTGAGE_ID },
  { key: 'ibi-home', cat: 'housing', sub: 'property_taxes', name: 'Property tax (home)', amount: 520, freq: 'yearly', start: 'october', var: 'fixed', rec: 'recurring', owner: both, from: '2023-03' },
  { key: 'ibi-rental', cat: 'housing', sub: 'property_taxes', name: 'Property tax (rental flat)', amount: 340, freq: 'yearly', start: 'october', var: 'fixed', rec: 'recurring', owner: both },
  { key: 'home-insurance', cat: 'housing', sub: 'home_insurance', name: 'Home insurance', amount: 310, freq: 'yearly', start: 'may', var: 'fixed', rec: 'recurring', owner: both, from: '2023-03' },
  { key: 'community', cat: 'housing', sub: 'community_fees', name: 'Community fees', amount: 85, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both, from: '2023-03' },
  { key: 'repairs', cat: 'housing', sub: 'home_repairs', name: 'Repairs and upkeep', amount: 600, freq: 'irregular', var: 'variable', rec: 'occasional', owner: both, monthly: { february: 0.15, june: 0.25, november: 0.6 } },
  { key: 'cleaning', cat: 'housing', sub: 'cleaning', name: 'Cleaning service', amount: 160, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both },
  { key: 'car-payment', cat: 'transportation', sub: 'vehicle_payment', name: 'Car loan payment', amount: 330, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: alexOnly, flat: true, to: 'car-loan-end' },
  { key: 'car-insurance', cat: 'transportation', sub: 'vehicle_insurance', name: 'Car insurance', amount: 640, freq: 'yearly', start: 'february', var: 'fixed', rec: 'recurring', owner: alexOnly },
  { key: 'fuel', cat: 'transportation', sub: 'fuel_charging', name: 'Fuel', amount: 135, freq: 'monthly', var: 'variable', rec: 'recurring', owner: alexOnly, track: { count: [2, 4], owners: [alexOnly], notes: ['Fuel station', 'Motorway fuel'] } },
  { key: 'car-maintenance', cat: 'transportation', sub: 'vehicle_maintenance', name: 'Car service and ITV', amount: 450, freq: 'yearly', start: 'september', var: 'variable', rec: 'occasional', owner: alexOnly },
  { key: 'car-tax', cat: 'transportation', sub: 'vehicle_taxes', name: 'Road tax', amount: 95, freq: 'yearly', start: 'april', var: 'fixed', rec: 'recurring', owner: alexOnly },
  { key: 'transit', cat: 'transportation', sub: 'public_transport', name: 'Public transport pass', amount: 40, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: samOnly },
  { key: 'groceries', cat: 'food', sub: 'groceries', name: 'Groceries', amount: 700, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both, track: { count: [9, 13], owners: [both], notes: ['Supermarket', 'Weekly shop', 'Greengrocer', 'Bakery'] } },
  { key: 'restaurants', cat: 'food', sub: 'restaurants_takeaway', name: 'Restaurants and takeaway', amount: 340, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both, track: { count: [4, 7], owners: [both, both, alexOnly, samOnly], notes: ['Dinner out', 'Takeaway', 'Lunch with friends', 'Brunch'] } },
  { key: 'coffee', cat: 'food', sub: 'coffee_snacks', name: 'Coffee and snacks', amount: 45, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both },
  { key: 'electricity', cat: 'utilities', sub: 'electricity', name: 'Electricity', amount: 85, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both },
  { key: 'water', cat: 'utilities', sub: 'water', name: 'Water', amount: 38, freq: 'every_two_months', start: 'february', var: 'variable', rec: 'recurring', owner: both },
  { key: 'gas', cat: 'utilities', sub: 'gas_heating', name: 'Gas and heating', amount: 55, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both },
  { key: 'phone', cat: 'utilities', sub: 'phone', name: 'Mobile lines', amount: 49, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both },
  { key: 'internet', cat: 'utilities', sub: 'internet', name: 'Internet', amount: 39, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both },
  { key: 'health-insurance', cat: 'healthcare', sub: 'health_insurance', name: 'Private health insurance', amount: 118, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both },
  { key: 'medical', cat: 'healthcare', sub: 'medical_care', name: 'Medical appointments', amount: 300, freq: 'yearly', start: 'november', var: 'variable', rec: 'occasional', owner: both },
  { key: 'dental', cat: 'healthcare', sub: 'dental_vision', name: 'Dental and optician', amount: 280, freq: 'yearly', start: 'june', var: 'variable', rec: 'occasional', owner: both },
  { key: 'student-loan', cat: 'debt', sub: 'student_loan', name: 'Student loan payment', amount: 240, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: alexOnly, flat: true, to: '2024-11' },
  { key: 'credit-card', cat: 'debt', sub: 'credit_card', name: 'Credit card repayment', amount: 150, freq: 'monthly', var: 'variable', rec: 'recurring', owner: samOnly, flat: true, to: '2024-06' },
  { key: 'gym', cat: 'personal', sub: 'gym_fitness', name: 'Gym membership', amount: 69, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: samOnly },
  { key: 'subscriptions', cat: 'personal', sub: 'subscriptions', name: 'Software and news subscriptions', amount: 42, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both },
  { key: 'personal-care', cat: 'personal', sub: 'personal_care', name: 'Personal care', amount: 70, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both },
  { key: 'clothes', cat: 'personal', sub: 'clothes_shoes', name: 'Clothes and shoes', amount: 900, freq: 'irregular', var: 'variable', rec: 'occasional', owner: both, monthly: { january: 0.2, april: 0.2, september: 0.3, november: 0.3 }, track: { count: [1, 3], owners: [alexOnly, samOnly, both], notes: ['Clothes shop', 'Shoes', 'Sales'] } },
  { key: 'gifts', cat: 'personal', sub: 'gifts', name: 'Gifts', amount: 600, freq: 'irregular', var: 'variable', rec: 'occasional', owner: both, monthly: { may: 0.15, july: 0.1, december: 0.75 } },
  { key: 'pets', cat: 'personal', sub: 'pets', name: 'Dog food and vet', amount: 90, freq: 'monthly', var: 'variable', rec: 'recurring', owner: samOnly, track: { count: [2, 4], owners: [samOnly], notes: ['Pet shop', 'Vet', 'Dog food'] } },
  { key: 'personal-unclassified', cat: 'personal', sub: unclassifiedSubcategoryId('personal'), name: 'Unclassified', amount: 40, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both, unclassified: true },
  { key: 'streaming', cat: 'leisure', sub: 'streaming', name: 'Streaming services', amount: 28, freq: 'monthly', var: 'fixed', rec: 'recurring', owner: both },
  { key: 'hobbies', cat: 'leisure', sub: 'hobbies', name: 'Hobbies', amount: 150, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both, track: { count: [2, 3], owners: [alexOnly, samOnly], notes: ['Climbing gym', 'Art supplies', 'Camera gear'] } },
  { key: 'events', cat: 'leisure', sub: 'events', name: 'Concerts and festivals', amount: 400, freq: 'yearly', start: 'june', var: 'variable', rec: 'occasional', owner: both },
  { key: 'entertainment', cat: 'leisure', sub: 'entertainment', name: 'Cinema and outings', amount: 200, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both, track: { count: [3, 5], owners: [both, both, samOnly], notes: ['Cinema', 'Theatre', 'Bowling', 'Museum'] } },
  { key: 'holidays', cat: 'travel', sub: 'holidays', name: 'Holidays', amount: 4200, freq: 'irregular', var: 'variable', rec: 'recurring', owner: both, monthly: { april: 0.18, august: 0.62, december: 0.2 } },
  { key: 'flights', cat: 'travel', sub: 'flights_transport', name: 'Flights and transport', amount: 900, freq: 'yearly', start: 'july', var: 'variable', rec: 'occasional', owner: both },
  { key: 'other', cat: 'other', sub: unclassifiedSubcategoryId('other'), name: 'expenses.categories.other.name', amount: 60, freq: 'monthly', var: 'variable', rec: 'recurring', owner: both, simple: true },
]

const TRACKED_SUBCATEGORIES = [
  ...new Set(EXPENSES.filter(({ track }) => track).map(({ sub }) => sub)),
]

const inflation = (year) => 1.03 ** (year - LAST_YEAR)

// ---------------------------------------------------------------------------------------------
// Builders of persisted documents
// ---------------------------------------------------------------------------------------------

function expenseSchedule(definition, year) {
  const factor = definition.flat ? 1 : inflation(year)
  const amount = money(definition.amount * factor)
  const estimate = {
    amount,
    frequency: definition.freq,
    ...(definition.start ? { startMonth: definition.start } : {}),
  }
  let monthlyAmounts = buildMonthlyExpenseSchedule(estimate)
  if (definition.monthly) {
    monthlyAmounts = Object.fromEntries(
      CALENDAR_MONTH_IDS.map((month) => [month, money(amount * (definition.monthly[month] || 0))]),
    )
  }
  return { estimate, monthlyAmounts }
}

function expenseDocument(definition, year, { archived = false } = {}) {
  const { estimate, monthlyAmounts } = expenseSchedule(definition, year)
  const zero = Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 0]))
  const archivedEstimate = { amount: 0, frequency: definition.freq === 'irregular' ? 'monthly' : definition.freq }
  return {
    categoryId: definition.cat,
    subcategoryId: definition.sub,
    itemName: definition.name,
    notes: '',
    estimate: archived ? archivedEstimate : estimate,
    monthlyAmounts: archived ? zero : monthlyAmounts,
    variability: definition.var,
    recurrence: definition.rec,
    necessity: defaultExpenseNecessity(definition.cat, definition.sub),
    ownership: definition.owner,
    entryMode: definition.simple || definition.unclassified ? (definition.simple ? 'simple' : 'detailed') : 'detailed',
    ...(definition.unclassified ? { isUnclassified: true, unclassifiedLevel: 'category' } : {}),
    ...(definition.liabilityId ? { liabilityId: definition.liabilityId, mortgagePaymentSync: true } : {}),
    ...(archived ? { archived: true } : {}),
  }
}

/** Item as it exists in `period` (undefined when it does not exist yet or any more). */
function activeIn(definition, period, endOfCarLoan) {
  const to = definition.to === 'car-loan-end' ? endOfCarLoan : definition.to
  if (definition.from && period < definition.from) return false
  if (to && period > to) return false
  return true
}

/** An ended expense is archived, not deleted: it stays in every later snapshot at zero. */
const existsIn = (definition, period) => !definition.from || period >= definition.from

const expenseId = (definition) => `demo-expense-${definition.key}`

// ---------------------------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------------------------

function carLoanSchedule(periodList) {
  const balances = new Map()
  let balance = 13800
  let end = null
  for (const { period } of periodList) {
    balance = Math.max(0, money(balance * (1 + 0.04 / 12) - 330))
    balances.set(period, balance)
    if (balance === 0 && !end) end = period
  }
  return { balances, end }
}

function marketReturns(periodList, rng) {
  const mean = { 2022: -0.9, 2023: 1.4, 2024: 1.2, 2025: 0.6, 2026: 0.9 }
  return new Map(
    periodList.map(({ period, year }) => [
      period,
      {
        equity: (mean[year] + 2.6 * rng.normal()) / 100,
        crypto: (mean[year] * 1.6 + 8 * rng.normal()) / 100,
      },
    ]),
  )
}

/** Tracker entries for one tracked expense item, summing to a noisy share of its monthly plan. */
function trackedEntries(definition, planned, period, year, month, rng, partialMonthDay) {
  if (!(planned > 0)) return []
  const days = partialMonthDay || lastDayOf(year, month)
  const count = Math.max(1, rng.int(...definition.track.count) - (partialMonthDay ? 1 : 0))
  const target = money(planned * rng.between(0.84, 1.18) * (partialMonthDay ? partialMonthDay / lastDayOf(year, month) : 1))
  const weights = Array.from({ length: count }, () => rng.between(0.4, 1.6))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  let remaining = target
  return weights.map((weight, index) => {
    const amount = index === count - 1 ? money(remaining) : money((target * weight) / totalWeight)
    remaining = money(remaining - amount)
    const day = rng.int(1, days)
    return {
      id: `${period}-${definition.key}-${index + 1}`,
      itemId: expenseId(definition),
      amount: Math.max(0.5, amount),
      date: `${period}-${pad(day)}T12:00:00.000Z`,
      notes: rng.pick(definition.track.notes),
      ownership: rng.pick(definition.track.owners),
    }
  })
}

function sumCategories(section, field) {
  let total = 0
  for (const category of Object.values(section.categories || {})) {
    for (const subcategory of Object.values(category.subcategories || {})) {
      total += Number(subcategory[field]) || 0
    }
  }
  return money(total)
}

function disposableIncome(incomeMonth) {
  let total = 0
  let reinvested = 0
  for (const category of Object.values(incomeMonth.categories || {})) {
    for (const subcategory of Object.values(category.subcategories || {})) {
      for (const item of Object.values(subcategory.items || {})) {
        const available = (item.total * item.disposablePercentage) / 100
        total += available
        reinvested += item.total - available
      }
    }
  }
  return { available: money(total), reinvested: money(reinvested) }
}

/**
 * Builds the whole fixture. Returns `{ workspaceId, documents, series }`, where `series` carries the
 * simulated monthly figures the tests and the achievements use.
 */
export function buildDemoFixture() {
  const periodList = periods()
  const rng = random(20261215)
  const returns = marketReturns(periodList, rng)
  const car = carLoanSchedule(periodList)
  const documents = {}
  const series = {}

  // Opening balances at the end of 2022-01.
  const balances = {
    'demo-joint': 8200,
    'demo-alex-current': 2400,
    'demo-sam-savings': 21000,
    'demo-emergency': 14500,
    [PORTFOLIO_ID]: 26000,
    'demo-pension': 14800,
    'demo-bonds': 6500,
    'demo-crypto': 1900,
    'demo-car': 17500,
  }
  const dividendsByYear = {}
  const dividendPayments = []

  const financialYears = {}
  const trackingDocuments = {}
  const trackedSubcategoryIds = new Set(TRACKED_SUBCATEGORIES)
  const emergencyTarget = 28000

  for (const { year, month, period } of periodList) {
    const isReference = period === REFERENCE_PERIOD
    const monthName = CALENDAR_MONTH_IDS[month - 1]
    const asOfDate = isReference ? DEMO_REFERENCE_DATE : `${period}-${pad(lastDayOf(year, month))}`
    if (month === 1 || !dividendsByYear[year]) {
      dividendsByYear[year] = money(balances[PORTFOLIO_ID] * 0.021)
    }

    // --- Liabilities (model-controlled mortgage, manual loans) -------------------------------
    const liabilityDocuments = []
    if (period >= '2023-03') {
      liabilityDocuments.push({
        id: MORTGAGE_ID, categoryId: 'mortgage', subcategoryId: 'mortgage', itemName: 'Family home mortgage',
        notes: '', balance: MORTGAGE.originalPrincipal, entryMode: 'detailed', ownership: both,
        detail: { mortgage: MORTGAGE }, valueSource: 'model',
      })
    }
    const studentBalance = Math.max(0, 8400 - 240 * (periodList.findIndex((p) => p.period === period) + 1))
    liabilityDocuments.push(
      {
        id: 'demo-student-loan', categoryId: 'student_loan', subcategoryId: 'student_loan', itemName: 'Student loan',
        notes: '', balance: studentBalance, entryMode: 'detailed', ownership: alexOnly, valueSource: 'manual',
      },
      {
        id: 'demo-car-loan', categoryId: 'car_loan', subcategoryId: 'car_loan', itemName: 'Car loan',
        notes: '', balance: car.balances.get(period), entryMode: 'detailed', ownership: alexOnly, valueSource: 'manual',
      },
      {
        id: 'demo-credit-card', categoryId: 'credit_card_debt', subcategoryId: 'credit_card_debt', itemName: 'Credit card',
        notes: '', balance: period > '2024-06' ? 0 : money(rng.between(520, 1450)), entryMode: 'detailed', ownership: samOnly, valueSource: 'manual',
      },
    )

    // --- Income ------------------------------------------------------------------------------
    const incomeDocuments = INCOME.filter(({ from }) => !from || period >= from).map((definition) => ({
      id: definition.id,
      categoryId: definition.category,
      subcategoryId: definition.sub,
      itemName: definition.name,
      notes: '',
      calculation: definition.calculation(year, { dividendsByYear }),
      entryMode: 'detailed',
      ownership: definition.owner,
      disposablePercentage: definition.disposablePercentage ?? 100,
      propertyAssetId: definition.propertyAssetId ?? null,
      portfolioAssetId: definition.portfolioAssetId ?? null,
      portfolioIncomeSync: Boolean(definition.portfolioAssetId),
    }))
    const incomeMonth = buildIncomeMonth(INCOME_CATEGORIES, incomeDocuments, month - 1)

    // --- Expenses and Tracker ----------------------------------------------------------------
    const expenseDefinitions = EXPENSES.filter((definition) => existsIn(definition, period))
    const expenseDocuments = expenseDefinitions.map((definition) => ({
      id: expenseId(definition),
      ...expenseDocument(definition, year, { archived: !activeIn(definition, period, car.end) }),
    }))
    const tracking = { schemaVersion: 2, entries: [], reconciliation: {} }
    if (period >= TRACKING_START) {
      const partialDay = isReference ? Number(DEMO_REFERENCE_DATE.slice(8, 10)) : null
      for (const definition of expenseDefinitions.filter(({ track }) => track)) {
        const planned = calculateExpenseAmountForMonth(
          expenseDocuments.find(({ id }) => id === expenseId(definition)),
          monthName,
        )
        const entries = trackedEntries(definition, planned, period, year, month, rng, partialDay)
        tracking.entries.push(...entries)
        if (!entries.length) continue
        const draw = rng()
        if (isReference) {
          if (definition.key === 'pets') tracking.reconciliation[expenseId(definition)] = { decision: 'tracked' }
        } else {
          tracking.reconciliation[expenseId(definition)] = {
            decision: draw < 0.78 ? 'tracked' : draw < 0.9 ? 'combined' : 'model',
          }
        }
      }
    }
    const expenseMonth = buildExpenseMonth(
      EXPENSE_CATEGORIES,
      expenseDocuments,
      {
        ...tracking,
        entries: tracking.entries.map((entry) => ({ ...entry })),
      },
      monthName,
      liabilityDocuments,
      year,
      month - 1,
      ENTITLEMENT,
    )

    // --- Cash flow and balances --------------------------------------------------------------
    const { available, reinvested } = disposableIncome(incomeMonth)
    const effective = sumCategories(expenseMonth, 'effective')
    const pensionContribution = 200
    const net = money(available - effective - pensionContribution)
    const market = returns.get(period)
    const first = period === periodList[0].period

    if (!first) {
      balances[PORTFOLIO_ID] = money(balances[PORTFOLIO_ID] * (1 + market.equity))
      balances['demo-pension'] = money(balances['demo-pension'] * (1 + market.equity * 0.6))
      balances['demo-bonds'] = money(balances['demo-bonds'] * 1.0028)
      balances['demo-crypto'] = money(Math.max(150, balances['demo-crypto'] * (1 + market.crypto)))
      balances['demo-emergency'] = money(balances['demo-emergency'] * 1.002)
      balances['demo-sam-savings'] = money(balances['demo-sam-savings'] * 1.0016)
      balances['demo-pension'] = money(balances['demo-pension'] + pensionContribution)
      balances[PORTFOLIO_ID] = money(balances[PORTFOLIO_ID] + reinvested)
      if (net > 0) {
        const toEmergency = Math.min(net * 0.15, Math.max(0, emergencyTarget - balances['demo-emergency']))
        balances['demo-emergency'] = money(balances['demo-emergency'] + toEmergency)
        balances['demo-sam-savings'] = money(balances['demo-sam-savings'] + net * 0.1)
        balances[PORTFOLIO_ID] = money(balances[PORTFOLIO_ID] + net * 0.45)
        balances['demo-bonds'] = money(balances['demo-bonds'] + (period <= '2024-12' ? net * 0.05 : 0))
        balances['demo-crypto'] = money(balances['demo-crypto'] + net * 0.02)
        const kept = net - toEmergency - net * 0.1 - net * 0.45 - (period <= '2024-12' ? net * 0.05 : 0) - net * 0.02
        balances['demo-joint'] = money(balances['demo-joint'] + kept)
      } else {
        balances['demo-joint'] = money(balances['demo-joint'] + net)
      }
      // The month the home was bought: deposit and costs leave cash first, then the portfolio.
      if (period === '2023-03') {
        let outflow = 71000
        for (const [id, floor] of [['demo-joint', 1500], ['demo-sam-savings', 2000], ['demo-emergency', 9000], [PORTFOLIO_ID, 0]]) {
          const taken = Math.min(outflow, Math.max(0, balances[id] - floor))
          balances[id] = money(balances[id] - taken)
          outflow = money(outflow - taken)
        }
      }
      // Keep the joint account usable: top it up from savings after a heavy month.
      if (balances['demo-joint'] < 1500) {
        const gap = money(1500 - balances['demo-joint'])
        const source = balances['demo-sam-savings'] > gap + 2000 ? 'demo-sam-savings' : PORTFOLIO_ID
        balances[source] = money(balances[source] - gap)
        balances['demo-joint'] = 1500
      }
      balances['demo-alex-current'] = money(2400 + rng.between(-350, 650))
      balances['demo-car'] = money(Math.max(6500, balances['demo-car'] - 165))
    }

    // --- Positions at the month's date -------------------------------------------------------
    const assetDocuments = ASSETS.filter(({ from }) => !from || period >= from).map((definition) =>
      ({
        ...assetDocument(definition, balances[definition.id] ?? 0, period, asOfDate),
        ...(definition.id === HOME_ID ? { mortgageLiabilityId: MORTGAGE_ID } : {}),
      }),
    )
    const positions = calculatePositionsAt({
      assets: assetDocuments,
      liabilities: liabilityDocuments,
      asOfDate,
      workspaceEntitlement: ENTITLEMENT,
    })

    const month_ = {
      positionStatus: isReference ? 'current' : 'closed',
      positionAsOf: asOfDate,
      ...(isReference ? {} : {
        positionClosure: 'scheduled',
        positionClosedAt: ts(`${nextPeriodStart(year, month)}T04:00:00.000Z`),
      }),
      moduleStatus: { assets: 'ready', liabilities: 'ready', income: 'ready', expenses: 'ready' },
      assets: buildPositionMonth(ASSET_CATEGORIES, positions.assets, 'currentValue', { asOfDate }),
      liabilities: buildPositionMonth(LIABILITY_CATEGORIES, positions.liabilities, 'balance', {
        asOfDate,
      }),
      income: incomeMonth,
      expenses: expenseMonth,
    }
    const yearDocument = (financialYears[year] ||= {
      schemaVersion: 2,
      year,
      status: year === LAST_YEAR ? 'active' : 'closed',
      generatedAt: ts(`${year}-01-01T04:00:00.000Z`),
      updatedAt: ts(year === LAST_YEAR ? '2026-12-15T09:30:00.000Z' : `${year + 1}-01-01T04:00:00.000Z`),
      months: {},
    })
    yearDocument.months[pad(month)] = month_

    const total = (section, field) => sumCategories(month_[section], field)
    const assetTotal = positionTotal(month_.assets)
    const liabilityTotal = positionTotal(month_.liabilities)
    series[period] = {
      assets: assetTotal,
      liabilities: liabilityTotal,
      netWorth: money(assetTotal - liabilityTotal),
      cash: categoryTotal(month_.assets, 'cash'),
      income: incomeTotal(incomeMonth),
      expenses: total('expenses', 'effective'),
      studentLoan: studentBalance,
      carLoan: car.balances.get(period),
      creditCard: liabilityDocuments.find(({ id }) => id === 'demo-credit-card').balance,
      portfolio: balances[PORTFOLIO_ID],
      investable: investableWealth(month_),
    }
    if (period >= TRACKING_START) trackingDocuments[period] = tracking

    if ([3, 6, 9, 12].includes(month)) {
      dividendPayments.push({ period, year, month })
    }
  }

  // --- Model documents (state at the reference date) ------------------------------------------
  const referenceYear = LAST_YEAR
  const referenceAssetValues = Object.fromEntries(
    Object.entries(balances).map(([id, value]) => [id, value]),
  )
  const assetDocs = ASSETS.map((definition) =>
    assetDocument(definition, referenceAssetValues[definition.id] ?? 0, REFERENCE_PERIOD, DEMO_REFERENCE_DATE, {
      portfolio: definition.portfolio ? portfolioDetail(balances[PORTFOLIO_ID], dividendsByYear, dividendPayments) : null,
    }),
  )
  const referencePositions = calculatePositionsAt({
    assets: assetDocs,
    liabilities: [],
    asOfDate: DEMO_REFERENCE_DATE,
    workspaceEntitlement: ENTITLEMENT,
  })
  for (const definition of ASSETS) {
    const resolved = referencePositions.assets.find(({ id }) => id === definition.id)
    const { id, ...data } = { ...resolved }
    const canonical = validatedCanonicalItem('assets', { ...data, ...(definition.id === HOME_ID ? { mortgageLiabilityId: MORTGAGE_ID } : {}) })
    documents[`${ROOT}/modelAssets/${id}`] = { ...canonical, ...audit() }
  }
  const liabilityDefinitions = [
    {
      id: MORTGAGE_ID, categoryId: 'mortgage', subcategoryId: 'mortgage', itemName: 'Family home mortgage', notes: '',
      entryMode: 'detailed', ownership: both, detail: { mortgage: MORTGAGE }, valueSource: 'model',
    },
    { id: 'demo-student-loan', categoryId: 'student_loan', subcategoryId: 'student_loan', itemName: 'Student loan', notes: '', balance: series[REFERENCE_PERIOD].studentLoan, entryMode: 'detailed', ownership: alexOnly, valueSource: 'manual' },
    { id: 'demo-car-loan', categoryId: 'car_loan', subcategoryId: 'car_loan', itemName: 'Car loan', notes: '', balance: series[REFERENCE_PERIOD].carLoan, entryMode: 'detailed', ownership: alexOnly, valueSource: 'manual' },
    { id: 'demo-credit-card', categoryId: 'credit_card_debt', subcategoryId: 'credit_card_debt', itemName: 'Credit card', notes: '', balance: 0, entryMode: 'detailed', ownership: samOnly, valueSource: 'manual' },
  ]
  const mortgageBalance = calculatePositionsAt({
    assets: [],
    liabilities: [{ ...liabilityDefinitions[0], balance: MORTGAGE.originalPrincipal }],
    asOfDate: DEMO_REFERENCE_DATE,
    workspaceEntitlement: ENTITLEMENT,
  }).liabilities[0].balance
  for (const definition of liabilityDefinitions) {
    const { id, ...data } = definition
    const withBalance = id === MORTGAGE_ID ? {
      ...data,
      balance: mortgageBalance,
      valueAsOfDate: DEMO_REFERENCE_DATE,
      valueAsOfKind: 'model_snapshot',
    } : data
    documents[`${ROOT}/modelLiabilities/${id}`] = { ...validatedCanonicalItem('liabilities', withBalance), ...audit() }
  }

  for (const definition of INCOME) {
    const calculation = definition.calculation(referenceYear, { dividendsByYear })
    const item = validatedCanonicalItem('income', {
      categoryId: definition.category,
      subcategoryId: definition.sub,
      itemName: definition.name,
      notes: '',
      calculation,
      entryMode: 'detailed',
      ownership: definition.owner,
      ...(definition.propertyAssetId ? { propertyAssetId: definition.propertyAssetId } : {}),
      ...(definition.portfolioAssetId ? { portfolioAssetId: definition.portfolioAssetId, portfolioIncomeSync: true } : {}),
      ...(definition.disposablePercentage != null ? { disposablePercentage: definition.disposablePercentage } : {}),
    })
    documents[`${ROOT}/modelIncome/${definition.id}`] = { ...item, ...audit(definition.from ? `${definition.from}-05T09:00:00.000Z` : WORKSPACE_CREATED) }
  }

  const archivedAfterReference = (definition) => !activeIn(definition, REFERENCE_PERIOD, car.end)
  for (const definition of EXPENSES) {
    const archived = archivedAfterReference(definition)
    const item = validatedCanonicalItem('expenses', { ...expenseDocument(definition, referenceYear, { archived }) })
    documents[`${ROOT}/modelExpenses/${expenseId(definition)}`] = { ...item, ...audit() }
  }

  // --- Configuration --------------------------------------------------------------------------
  const configAudit = { schemaVersion: 1, setupCompleted: true, ...audit() }
  documents[`${ROOT}/modelConfig/assets`] = { ...configAudit, categories: ASSET_CATEGORIES }
  documents[`${ROOT}/modelConfig/liabilities`] = { ...configAudit, categories: LIABILITY_CATEGORIES }
  documents[`${ROOT}/modelConfig/income`] = { ...configAudit, categories: INCOME_CATEGORIES }
  documents[`${ROOT}/modelConfig/expenses`] = { ...configAudit, categories: EXPENSE_CATEGORIES }
  documents[`${ROOT}/modelConfig/expenseTracking`] = {
    schemaVersion: 2,
    enabledSubcategories: [...trackedSubcategoryIds],
    updatedAt: ts('2024-07-01T08:00:00.000Z'),
    updatedBy: ALEX,
  }
  documents[`${ROOT}/modelConfig/whatIf`] = {
    schemaVersion: 2,
    discretionaryReductionPercent: 15,
    extraMonthlySavings: 150,
    discretionaryExpenseIds: ['restaurants', 'entertainment', 'hobbies', 'streaming', 'holidays'].map((key) => `demo-expense-${key}`),
    updatedAt: ts('2026-11-20T18:00:00.000Z'),
    updatedBy: ALEX,
  }
  const strategies = normalizeWhatIfConfig({
    activeScenarioId: 'demo-balanced',
    scenarios: [
      {
        id: 'demo-balanced', name: 'Balanced', allocation: { cash: 20, invest: 60, debt: 20 },
        investmentMix: { stockMarket: { allocation: 70 }, fixedIncome: { allocation: 20 }, realEstate: { allocation: 10 } },
        horizonYears: 20, cashTargetMonths: 12, inflationAnnualPercent: 2.5,
      },
      {
        id: 'demo-growth', name: 'Growth first', allocation: { cash: 10, invest: 80, debt: 10 },
        investmentMix: { stockMarket: { allocation: 85 }, crypto: { allocation: 5 }, other: { allocation: 10 } },
        horizonYears: 25, cashTargetMonths: 6, inflationAnnualPercent: 2.5,
      },
      {
        id: 'demo-debt-free', name: 'Mortgage-free sooner', allocation: { cash: 20, invest: 30, debt: 50 },
        investmentMix: { stockMarket: { allocation: 60 }, fixedIncome: { allocation: 40 } },
        horizonYears: 15, cashTargetMonths: 12, inflationAnnualPercent: 2,
      },
    ],
  })
  documents[`${ROOT}/modelConfig/whatIfStrategies`] = {
    schemaVersion: STRATEGY_SCHEMA_VERSION,
    activeScenarioId: strategies.activeScenarioId,
    scenarios: strategies.scenarios,
    updatedAt: ts('2026-11-20T18:00:00.000Z'),
    updatedBy: ALEX,
  }

  // --- Workspace, financial years, Tracker, achievements ---------------------------------------
  documents[ROOT] = {
    name: 'DEMO - Alex & Emma',
    type: 'shared',
    createdBy: ALEX,
    createdAt: ts(WORKSPACE_CREATED),
    updatedAt: ts('2026-12-15T09:30:00.000Z'),
    isPrimaryWorkspace: true,
    currency: 'EUR',
    memberIds: MEMBER_IDS,
    members: {
      [ALEX]: { displayName: 'Alex', role: 'owner', joinedAt: ts(WORKSPACE_CREATED) },
      [SAM]: { displayName: 'Emma', role: 'member', joinedAt: ts('2022-01-06T18:00:00.000Z') },
    },
    entitlement: { tier: 'pro', expiresAt: ts(PRO_UNTIL.toISOString()), lastProEndedAt: null, updatedAt: ts('2026-12-01T00:00:00.000Z') },
    milestoneTracking: { status: 'active', activatedAt: ts('2022-02-01T09:00:00.000Z') },
  }
  for (const [year, document] of Object.entries(financialYears)) {
    documents[`${ROOT}/financialYears/${year}`] = document
  }
  for (const [period, tracking] of Object.entries(trackingDocuments)) {
    documents[`${ROOT}/expenseTracking/${period}`] = {
      schemaVersion: 2,
      entries: tracking.entries.map((entry) => ({ ...entry, date: ts(entry.date) })),
      reconciliation: tracking.reconciliation,
      updatedAt: ts(`${period}-${pad(lastDayOf(Number(period.slice(0, 4)), Number(period.slice(5))))}T20:00:00.000Z`),
      updatedBy: period.endsWith('-02') ? SAM : ALEX,
    }
  }
  for (const [id, achievement] of Object.entries(buildAchievements(series, periodList))) {
    documents[`${ROOT}/achievements/${id}`] = achievement
  }

  return { workspaceId: DEMO_WORKSPACE_ID, documents, series }
}

// ---------------------------------------------------------------------------------------------

function nextPeriodStart(year, month) {
  return month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`
}

function assetDocument(definition, value, period, asOfDate, { portfolio = null } = {}) {
  const base = {
    id: definition.id,
    categoryId: definition.category,
    subcategoryId: definition.sub,
    itemName: definition.name,
    notes: '',
    currentValue: money(value),
    entryMode: 'detailed',
    ownership: definition.owner,
    detail: {},
    valueSource: 'manual',
  }
  if (definition.model) {
    const price = definition.id === HOME_ID ? 285000 : 104000
    const detail = {
      realEstate: {
        schemaVersion: 2,
        purchasePrice: price,
        purchaseDate: definition.id === HOME_ID ? '2023-03-10' : '2019-05-15',
        annualAppreciationRate: definition.id === HOME_ID ? 3 : 3.5,
      },
    }
    return {
      ...base,
      detail,
      valueSource: 'model',
      currentValue: calculateRealEstateValuation(detail.realEstate, asOfDate),
    }
  }
  if (definition.cash) {
    return { ...base, detail: { cash: { schemaVersion: 1, annualReturnPercent: definition.cash } } }
  }
  if (definition.portfolio) {
    const observedAt = Date.parse(`${asOfDate}T21:00:00.000Z`)
    return {
      ...base,
      valueSource: 'model',
      detail: {
        portfolio: portfolio || {
          source: 'google_sheets',
          spreadsheetId: SPREADSHEET_ID,
          spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}`,
          cache: { valuationObservedAt: observedAt },
        },
      },
      ...(definition.id === PORTFOLIO_ID ? { currentValue: money(value) } : {}),
    }
  }
  return base
}

const HOLDINGS = [
  { ticker: 'VWCE', country: 'Ireland', sector: 'Diversified', industry: 'Global equity ETF', currency: 'EUR', weight: 34, yield: 1.4, ret: 38.2 },
  { ticker: 'IWDA', country: 'Ireland', sector: 'Diversified', industry: 'Developed markets ETF', currency: 'EUR', weight: 16, yield: 1.5, ret: 33.5 },
  { ticker: 'EUNH', country: 'Ireland', sector: 'Fixed income', industry: 'Euro government bond ETF', currency: 'EUR', weight: 8, yield: 2.9, ret: 4.1 },
  { ticker: 'MSFT', country: 'United States', sector: 'Technology', industry: 'Software', currency: 'USD', weight: 7, yield: 0.8, ret: 61.4 },
  { ticker: 'AAPL', country: 'United States', sector: 'Technology', industry: 'Consumer electronics', currency: 'USD', weight: 6, yield: 0.5, ret: 47.9 },
  { ticker: 'JNJ', country: 'United States', sector: 'Healthcare', industry: 'Pharmaceuticals', currency: 'USD', weight: 5, yield: 3.2, ret: 9.8 },
  { ticker: 'KO', country: 'United States', sector: 'Consumer defensive', industry: 'Beverages', currency: 'USD', weight: 5, yield: 3.0, ret: 21.3 },
  { ticker: 'IBE', country: 'Spain', sector: 'Utilities', industry: 'Electric utilities', currency: 'EUR', weight: 6, yield: 4.1, ret: 26.7 },
  { ticker: 'ITX', country: 'Spain', sector: 'Consumer cyclical', industry: 'Apparel retail', currency: 'EUR', weight: 5, yield: 3.7, ret: 31.0 },
  { ticker: 'NESN', country: 'Switzerland', sector: 'Consumer defensive', industry: 'Packaged foods', currency: 'CHF', weight: 4, yield: 3.3, ret: -6.2 },
  { ticker: 'ASML', country: 'Netherlands', sector: 'Technology', industry: 'Semiconductor equipment', currency: 'EUR', weight: 4, yield: 0.9, ret: 52.6 },
]

/** Builds the cached Google Sheets portfolio through the canonical normalizer, never by hand. */
function portfolioDetail(value, dividendsByYear, dividendPayments) {
  const holdingHeaders = ['Ticker', 'Country', 'Sector', 'Industry', 'Currency', 'Shares', 'Avg FIFO cost share local', 'Price local', 'Day change', 'Return', 'Dividend yield local', 'Market value base', 'Portfolio percent', 'Annual dividend base', 'Income percent']
  const totalWeight = HOLDINGS.reduce((sum, { weight }) => sum + weight, 0)
  const annualDividends = HOLDINGS.map(({ weight, yield: dividendYield }) => (value * weight / totalWeight) * dividendYield / 100)
  const annualTotal = annualDividends.reduce((sum, amount) => sum + amount, 0)
  const rows = [
    holdingHeaders,
    ...HOLDINGS.map((holding, index) => {
      const marketValue = money((value * holding.weight) / totalWeight)
      const price = money(40 + ((index * 37) % 260))
      const shares = Math.round((marketValue / price) * 1000) / 1000
      const cost = money(price / (1 + holding.ret / 100))
      return [
        holding.ticker, holding.country, holding.sector, holding.industry, holding.currency,
        String(shares), String(cost), String(price), String(money(((index * 7) % 23) / 10 - 0.9)),
        String(holding.ret), String(holding.yield), String(marketValue),
        String(money((holding.weight / totalWeight) * 100)), String(money(annualDividends[index])),
        String(money((annualDividends[index] / annualTotal) * 100)),
      ]
    }),
  ]
  const dividendRows = [['Date', 'Ticker', 'Gross local', 'Currency', 'FX to base', 'Gross base']]
  for (const { year, month } of dividendPayments) {
    const yearAmount = dividendsByYear[year]
    for (const holding of HOLDINGS.filter(({ yield: y }) => y >= 1)) {
      const share = annualDividends[HOLDINGS.indexOf(holding)] / annualTotal
      const gross = money((yearAmount * share) / 4)
      if (gross <= 0) continue
      dividendRows.push([
        `${year}-${pad(month)}-10`, holding.ticker, String(gross), holding.currency, '1', String(gross),
      ])
    }
  }
  const netDividends = dividendsByYear[LAST_YEAR]
  const grossDividends = Math.max(money(annualTotal), netDividends)
  // One yearly deposit plus a withdrawal; Net contributions is their sum, as in the template.
  const yearlyDeposit = money((value * 0.8) / (LAST_YEAR - FIRST_YEAR + 1))
  const depositRows = [
    ['Date', 'Type', 'Amount (base currency)'],
    ...Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, index) => [
      `${FIRST_YEAR + index}-01-15`, 'Deposit', String(yearlyDeposit),
    ]),
    [`${LAST_YEAR}-03-01`, 'Withdrawal', '-500'],
  ]
  const netContributions = money(
    depositRows.slice(1).reduce((sum, [, , amount]) => sum + Number(amount), 0),
  )
  const summaryRows = [
    ['Base currency', 'EUR'],
    ['Portfolio name', 'Demo portfolio'],
    ['Net contributions', String(netContributions)],
    ['Total Portfolio Value', String(money(value))],
    ['Total dividends received', String(grossDividends)],
    ['Average % of taxes', String(money((1 - netDividends / grossDividends) * 100))],
    ['Net dividends received', String(netDividends)],
  ]
  const normalized = normalizeInvestmentPortfolio(rows, summaryRows, dividendRows, depositRows)
  const observedAt = Date.parse(`${DEMO_REFERENCE_DATE}T08:30:00.000Z`)
  return {
    schemaVersion: 5,
    source: 'google_sheets',
    spreadsheetId: SPREADSHEET_ID,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}`,
    summary: normalized.summary,
    cache: {
      schemaVersion: 5,
      holdings: normalized.holdings,
      dividends: normalized.dividends,
      deposits: normalized.deposits,
      warnings: normalized.warnings,
      warningCount: normalized.warnings.length,
      lastCheckedAt: observedAt,
      valuationObservedAt: observedAt,
      dataUpdatedAt: observedAt,
      refreshAfter: observedAt + 15 * 60 * 1000,
    },
    sync: { operationId: 'demo-seed', lastSuccessAt: observedAt, lastErrorAt: null, lastErrorMessage: null },
  }
}

function positionTotal(section) {
  return sumCategories(
    {
      categories: Object.fromEntries(
        Object.entries(section.categories).map(([id, category]) => [id, category]),
      ),
    },
    'total',
  )
}

function categoryTotal(section, categoryId) {
  return sumCategories({ categories: { [categoryId]: section.categories[categoryId] } }, 'total')
}

/** Investable wealth as the Progress milestones measure it: cash, investments and rentals, net of consumer debts. */
function investableWealth(month) {
  const rentals = sumCategories(
    { categories: { real_estate: { subcategories: { rental_property: month.assets.categories.real_estate.subcategories.rental_property } } } },
    'total',
  )
  const debts = sumCategories(
    {
      categories: Object.fromEntries(
        Object.entries(month.liabilities.categories).filter(([id]) => id !== 'mortgage'),
      ),
    },
    'total',
  )
  return money(categoryTotal(month.assets, 'cash') + categoryTotal(month.assets, 'investment') + rentals - debts)
}

function incomeTotal(section) {
  return sumCategories(section, 'total')
}

/**
 * Achievements are the first month a milestone's measure was reached. The measures are the ones
 * Progress shows (cash coverage of the trailing cost of life, net worth, debts at zero); the
 * milestone tests cross-check them against the client calculation.
 */
function buildAchievements(series, periodList) {
  const achievements = {}
  const achieved = (id, family, period, value) => {
    const [year, month] = period.split('-').map(Number)
    achievements[id] = {
      milestoneId: id,
      family,
      status: 'achieved',
      achievedAt: ts(`${year}-${pad(month)}-${pad(Math.min(lastDayOf(year, month), 28))}T09:00:00.000Z`),
      achievedValue: money(value),
    }
  }
  const trailingCost = (index) => {
    const window = periodList.slice(Math.max(0, index - 11), index + 1)
    return window.reduce((sum, { period }) => sum + series[period].expenses, 0) / window.length
  }
  const first = (predicate) => periodList.findIndex((entry, index) => predicate(series[entry.period], index))
  for (const definition of milestoneDefinitions) {
    let index = -1
    let value = 0
    if (definition.family === 'safety') {
      index = first(({ cash }, i) => i >= 11 && cash / trailingCost(i) >= definition.target)
      if (index >= 0) value = series[periodList[index].period].cash / trailingCost(index)
    } else if (definition.family === 'freedom') {
      index = first(({ investable }, i) => i >= 11 && investable / (trailingCost(i) * 12) >= definition.target)
      if (index >= 0) value = series[periodList[index].period].investable / (trailingCost(index) * 12)
    } else if (definition.family === 'netWorth') {
      index = first(({ netWorth }) => (definition.positive ? netWorth > 0 : netWorth >= definition.target))
      if (index >= 0) value = series[periodList[index].period].netWorth
    } else if (definition.id === 'debt_student_free') {
      index = first(({ studentLoan }) => studentLoan === 0)
    } else if (definition.id === 'debt_car_free') {
      index = first(({ carLoan }) => carLoan === 0)
    } else if (definition.id === 'debt_consumer_free') {
      index = first(({ creditCard }) => creditCard === 0)
    }
    if (index >= 0) achieved(definition.id, definition.family, periodList[index].period, value)
  }
  return achievements
}
