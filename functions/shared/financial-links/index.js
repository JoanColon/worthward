/**
 * Canonical contract of the four financial links between Assets, Liabilities, Income and Expenses.
 *
 * A link is a persisted reference with no economic effect of its own. Whether an amount is
 * controlled by another item is a separate, explicit decision (`portfolioIncomeSync`,
 * `mortgagePaymentSync`). Every reference lives in exactly one document; the other end resolves it
 * by reading that field, so the two ends can never disagree.
 *
 * | Link                | Reference (document that stores it)  | Cardinality |
 * |---------------------|--------------------------------------|-------------|
 * | investment_income   | Income.portfolioAssetId              | 1:N         |
 * | property_rental     | Income.propertyAssetId               | 1:N         |
 * | property_mortgage   | Asset.mortgageLiabilityId            | 1:1         |
 * | mortgage_payment    | Expense.liabilityId                  | 1:1         |
 *
 * `investment_income` ties any investment income (dividends, interest, bond income, distributions) to
 * the asset that pays it: an investment, or a Cash account for interest (`canLinkInvestmentIncome`).
 * The field keeps the name it had when only dividends used it. Only dividends can be automated, and
 * the Sheet supplies the total of the portfolio, so a synced dividend is the only dividend income of
 * its portfolio (`dividendSyncConflict`).
 *
 * The last two apply to every loan category (see `supportsLoanModel`), not only to mortgages: the
 * taxonomy declares which asset and which expense fit each one. Type, field and role names keep
 * their original "mortgage" wording because they are part of the persisted contract.
 */

import { workspaceEntitlementIsPro } from '../billing/entitlements.js'
import {
  isLoanCollateralAsset,
  isLoanPaymentExpense,
  supportsLoanCollateral,
  supportsLoanModel,
} from '../liabilities/categories.js'
import {
  MODEL_MANAGEMENT_STATES,
  resolveModelManagement,
} from '../billing/model-management.js'

export const FINANCIAL_LINK_TYPES = Object.freeze({
  INVESTMENT_INCOME: 'investment_income',
  PROPERTY_RENTAL: 'property_rental',
  PROPERTY_MORTGAGE: 'property_mortgage',
  MORTGAGE_PAYMENT: 'mortgage_payment',
})

/** Roles an item can play; each role belongs to one section. */
const FINANCIAL_LINK_ROLES = Object.freeze({
  INCOME_ASSET: 'incomeAsset',
  INVESTMENT_INCOME: 'investmentIncome',
  PROPERTY: 'property',
  COLLATERAL: 'collateral',
  RENTAL: 'rental',
  MORTGAGE: 'mortgage',
  MORTGAGE_PAYMENT: 'mortgagePayment',
})

export const FINANCIAL_LINK_STATES = Object.freeze({
  INDEPENDENT: 'independent',
  LINKED: 'linked',
  AUTOMATED: 'automated',
})

/**
 * One definition per link. `owner` is the side that stores the reference (`field`); `counterpart`
 * is the other side. `syncField` is the optional automation flag stored next to the reference.
 */
export const FINANCIAL_LINKS = Object.freeze({
  [FINANCIAL_LINK_TYPES.INVESTMENT_INCOME]: {
    owner: { section: 'income', role: FINANCIAL_LINK_ROLES.INVESTMENT_INCOME, field: 'portfolioAssetId' },
    counterpart: { section: 'assets', role: FINANCIAL_LINK_ROLES.INCOME_ASSET, relationKey: 'investmentIncomeIds' },
    syncField: 'portfolioIncomeSync',
    ownerLimit: 1,
    counterpartLimit: Infinity,
  },
  [FINANCIAL_LINK_TYPES.PROPERTY_RENTAL]: {
    owner: { section: 'income', role: FINANCIAL_LINK_ROLES.RENTAL, field: 'propertyAssetId' },
    counterpart: { section: 'assets', role: FINANCIAL_LINK_ROLES.PROPERTY, relationKey: 'rentalIncomeIds' },
    syncField: null,
    ownerLimit: 1,
    counterpartLimit: Infinity,
  },
  [FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE]: {
    owner: { section: 'assets', role: FINANCIAL_LINK_ROLES.COLLATERAL, field: 'mortgageLiabilityId' },
    counterpart: { section: 'liabilities', role: FINANCIAL_LINK_ROLES.MORTGAGE, relationKey: 'mortgageAssetId' },
    syncField: null,
    ownerLimit: 1,
    counterpartLimit: 1,
  },
  [FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT]: {
    owner: { section: 'expenses', role: FINANCIAL_LINK_ROLES.MORTGAGE_PAYMENT, field: 'liabilityId' },
    counterpart: { section: 'liabilities', role: FINANCIAL_LINK_ROLES.MORTGAGE, relationKey: 'mortgageExpenseId' },
    syncField: 'mortgagePaymentSync',
    ownerLimit: 1,
    counterpartLimit: 1,
  },
})

/** Reports whether an Asset is an investment portfolio (any investment position). */
export function isPortfolioAsset(asset) {
  return asset?.categoryId === 'investment'
}

/** Reports whether an Asset is real estate. */
export function isPropertyAsset(asset) {
  return asset?.categoryId === 'real_estate'
}

/** Reports whether a Liability is a loan, mortgages included. */
function isLoanLiability(liability) {
  return supportsLoanModel(liability?.categoryId)
}

/** Reports whether an Income item is dividend income. */
export function isDividendIncome(income) {
  return income?.categoryId === 'investments' && income?.subcategoryId === 'dividends'
}

/** Reports whether an Income item is paid by an investment or a Cash account (dividends included). */
export function isInvestmentIncome(income) {
  return income?.categoryId === 'investments'
}

/** Reports whether an Asset can pay investment income. */
function isIncomeAsset(asset) {
  return isPortfolioAsset(asset) || asset?.categoryId === 'cash'
}

/** Whether this income can come from this asset: a Cash account only pays interest. */
export function canLinkInvestmentIncome(income, asset) {
  if (!isInvestmentIncome(income)) return false
  return isPortfolioAsset(asset) || (asset?.categoryId === 'cash' && income.subcategoryId === 'interest')
}

/**
 * Whether two dividend incomes cannot share a portfolio: a synced one receives the total of its
 * Sheet, so any other dividend of the same portfolio would be counted twice.
 */
export function dividendSyncConflict(income, other) {
  return (
    isDividendIncome(income) &&
    isDividendIncome(other) &&
    (income.portfolioIncomeSync === true || other.portfolioIncomeSync === true)
  )
}

/** Reports whether an Income item is rental income. */
export function isRentalIncome(income) {
  return income?.categoryId === 'rental'
}

/**
 * Whether a persisted expense can follow a mortgage: an active, detailed item. Archived, simple and
 * unclassified expenses may keep a stored link but are never offered or automated.
 */
export function isMortgageControllableExpense(expense) {
  return expense?.entryMode === 'detailed' && expense?.archived !== true && expense?.isUnclassified !== true
}

const ROLE_GUARDS = Object.freeze({
  [FINANCIAL_LINK_ROLES.INCOME_ASSET]: isIncomeAsset,
  [FINANCIAL_LINK_ROLES.INVESTMENT_INCOME]: isInvestmentIncome,
  [FINANCIAL_LINK_ROLES.PROPERTY]: isPropertyAsset,
  [FINANCIAL_LINK_ROLES.COLLATERAL]: (asset) => isLoanCollateralAsset(asset),
  [FINANCIAL_LINK_ROLES.RENTAL]: isRentalIncome,
  [FINANCIAL_LINK_ROLES.MORTGAGE]: isLoanLiability,
  [FINANCIAL_LINK_ROLES.MORTGAGE_PAYMENT]: (expense) => isLoanPaymentExpense(expense),
})

/** Returns the link roles an item can play. A property also qualifies as a mortgage property. */
function financialLinkRoles(item) {
  return Object.entries(ROLE_GUARDS)
    .filter(([, guard]) => guard(item))
    .map(([role]) => role)
}

/** A portfolio supplies dividends automatically only through a Google Sheet it controls. */
export function portfolioSuppliesDividends(portfolio) {
  return Boolean(portfolio?.detail?.portfolio?.spreadsheetUrl) && portfolio?.valueSource === 'model'
}

/** A mortgage supplies its payment only through an active, modeled mortgage. */
export function mortgageSuppliesPayment(mortgage) {
  return (
    mortgage?.detail?.mortgage?.schemaVersion === 2 &&
    mortgage?.valueSource === 'model' &&
    Number.isFinite(mortgage?.detail?.mortgage?.monthlyPayment)
  )
}

/** Whether the item asks for automation. A stored link always carries its explicit decision. */
export function syncRequested(item, syncField) {
  return item?.[syncField] === true
}

/**
 * The link fields a `financialYears` snapshot of this item records: every reference the item owns
 * in its role (`null` when there is none) and, next to it, its configured sync decision.
 */
export function snapshotLinkFields(section, item) {
  const fields = {}
  for (const { owner, syncField } of Object.values(FINANCIAL_LINKS)) {
    if (owner.section !== section || !ROLE_GUARDS[owner.role](item)) continue
    // Real estate, dividends and the mortgage payment always record their reference. The assets and
    // expenses of other loans and the other investment income record it once the item carries the
    // field, so months saved before those links existed remain complete.
    const alwaysRecorded =
      owner.field === 'mortgageLiabilityId' ? isPropertyAsset(item) :
      owner.field === 'liabilityId' ? isLoanPaymentExpense(item, 'mortgage') :
      owner.field === 'portfolioAssetId' ? isDividendIncome(item) :
      true
    if (!alwaysRecorded && item[owner.field] === undefined) continue
    fields[owner.field] = item[owner.field] ?? null
    if (syncField) fields[syncField] = syncRequested(item, syncField)
  }
  return fields
}

/** Independent, Linked (manual amount) or Linked & automated (amount controlled by the source). */
export function dividendIncomeLinkState(income, portfolio) {
  if (!income?.portfolioAssetId) return FINANCIAL_LINK_STATES.INDEPENDENT
  return syncRequested(income, 'portfolioIncomeSync') && portfolioSuppliesDividends(portfolio) ?
    FINANCIAL_LINK_STATES.AUTOMATED :
    FINANCIAL_LINK_STATES.LINKED
}

/** Independent, Linked (manual amount) or Linked & automated (amount controlled by the model). */
export function mortgagePaymentLinkState(expense, mortgage) {
  if (!expense?.liabilityId) return FINANCIAL_LINK_STATES.INDEPENDENT
  return syncRequested(expense, 'mortgagePaymentSync') && mortgageSuppliesPayment(mortgage) ?
    FINANCIAL_LINK_STATES.AUTOMATED :
    FINANCIAL_LINK_STATES.LINKED
}

/** True when this expense amount is currently controlled by its mortgage model. */
export function mortgageControlsExpense(expense, mortgage) {
  return mortgagePaymentLinkState(expense, mortgage) === FINANCIAL_LINK_STATES.AUTOMATED
}

/** True when this dividend amount is currently controlled by its portfolio. */
function portfolioControlsIncome(income, portfolio) {
  return dividendIncomeLinkState(income, portfolio) === FINANCIAL_LINK_STATES.AUTOMATED
}

/**
 * Resolves every link of one item from both ends, using only the loaded documents.
 * Returns `[{ type, role, section, item, state }]`, where `role` is the counterpart's role.
 */
export function resolveItemLinks(section, item, { assets = [], liabilities = [], income = [], expenses = [] } = {}) {
  if (!item) return []
  const links = []
  const byId = (items, id) => items.find((candidate) => candidate.id === id) || null
  const roles = financialLinkRoles(item)

  if (section === 'income' && roles.includes(FINANCIAL_LINK_ROLES.INVESTMENT_INCOME) && item.portfolioAssetId) {
    const portfolio = byId(assets, item.portfolioAssetId)
    if (portfolio) {
      links.push({
        type: FINANCIAL_LINK_TYPES.INVESTMENT_INCOME,
        role: FINANCIAL_LINK_ROLES.INCOME_ASSET,
        section: 'assets',
        item: portfolio,
        state: dividendIncomeLinkState(item, portfolio),
      })
    }
  }
  if (section === 'assets' && roles.includes(FINANCIAL_LINK_ROLES.INCOME_ASSET)) {
    for (const paid of income.filter(({ portfolioAssetId }) => portfolioAssetId === item.id)) {
      links.push({
        type: FINANCIAL_LINK_TYPES.INVESTMENT_INCOME,
        role: FINANCIAL_LINK_ROLES.INVESTMENT_INCOME,
        section: 'income',
        item: paid,
        state: dividendIncomeLinkState(paid, item),
      })
    }
  }
  if (section === 'income' && roles.includes(FINANCIAL_LINK_ROLES.RENTAL) && item.propertyAssetId) {
    const property = byId(assets, item.propertyAssetId)
    if (property) {
      links.push({
        type: FINANCIAL_LINK_TYPES.PROPERTY_RENTAL,
        role: FINANCIAL_LINK_ROLES.PROPERTY,
        section: 'assets',
        item: property,
        state: FINANCIAL_LINK_STATES.LINKED,
      })
    }
  }
  if (section === 'assets' && roles.includes(FINANCIAL_LINK_ROLES.PROPERTY)) {
    for (const rental of income.filter(({ propertyAssetId }) => propertyAssetId === item.id)) {
      links.push({
        type: FINANCIAL_LINK_TYPES.PROPERTY_RENTAL,
        role: FINANCIAL_LINK_ROLES.RENTAL,
        section: 'income',
        item: rental,
        state: FINANCIAL_LINK_STATES.LINKED,
      })
    }
  }
  if (section === 'assets' && roles.includes(FINANCIAL_LINK_ROLES.COLLATERAL) && item.mortgageLiabilityId) {
    const mortgage = byId(liabilities, item.mortgageLiabilityId)
    if (mortgage) {
      links.push({
        type: FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE,
        role: FINANCIAL_LINK_ROLES.MORTGAGE,
        section: 'liabilities',
        item: mortgage,
        state: FINANCIAL_LINK_STATES.LINKED,
      })
    }
  }
  if (section === 'liabilities' && roles.includes(FINANCIAL_LINK_ROLES.MORTGAGE)) {
    for (const property of assets.filter(({ mortgageLiabilityId }) => mortgageLiabilityId === item.id)) {
      links.push({
        type: FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE,
        role: FINANCIAL_LINK_ROLES.PROPERTY,
        section: 'assets',
        item: property,
        state: FINANCIAL_LINK_STATES.LINKED,
      })
    }
    for (const payment of expenses.filter(({ liabilityId }) => liabilityId === item.id)) {
      links.push({
        type: FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT,
        role: FINANCIAL_LINK_ROLES.MORTGAGE_PAYMENT,
        section: 'expenses',
        item: payment,
        state: mortgagePaymentLinkState(payment, item),
      })
    }
  }
  if (section === 'expenses' && roles.includes(FINANCIAL_LINK_ROLES.MORTGAGE_PAYMENT) && item.liabilityId) {
    const mortgage = byId(liabilities, item.liabilityId)
    if (mortgage) {
      links.push({
        type: FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT,
        role: FINANCIAL_LINK_ROLES.MORTGAGE,
        section: 'liabilities',
        item: mortgage,
        state: mortgagePaymentLinkState(item, mortgage),
      })
    }
  }
  return links
}

/**
 * Whether `item` takes part in any financial link: it stores a reference itself, or a document of
 * another section stores a reference to it. Driven by the link table above, and independent of
 * whether the counterpart is eligible today, so no stored reference is ever overlooked.
 */
export function hasFinancialLinks(section, item, model = {}) {
  if (!item) return false
  return Object.values(FINANCIAL_LINKS).some(({ owner, counterpart }) => {
    if (owner.section === section && item[owner.field]) return true
    return (
      counterpart.section === section &&
      (model[owner.section] || []).some((other) => other[owner.field] === item.id)
    )
  })
}

/**
 * Items that can be linked to `item` for one link type, honoring cardinality: documents already
 * linked elsewhere (on a 1:1 end) and archived or ineligible items are excluded. Documents already
 * linked to `item` itself are kept so a selector can show the current choice.
 */
export function linkCandidates(type, section, item, model = {}) {
  const definition = FINANCIAL_LINKS[type]
  if (!definition) return []
  const { assets = [], liabilities = [], income = [], expenses = [] } = model
  const itemId = item?.id || null
  const owns = section === definition.owner.section

  if (type === FINANCIAL_LINK_TYPES.INVESTMENT_INCOME) {
    const compatible = (paid, asset) =>
      canLinkInvestmentIncome(paid, asset) &&
      !income.some(
        (other) =>
          other.id !== paid.id &&
          other.portfolioAssetId === asset.id &&
          dividendSyncConflict({ ...paid, portfolioIncomeSync: false }, other),
      )
    if (owns) return assets.filter((asset) => compatible({ ...item, id: itemId }, asset))
    return income.filter(
      (paid) =>
        // A Simple total stands for the whole category and cannot be linked.
        paid.entryMode !== 'simple' &&
        (!paid.portfolioAssetId || paid.portfolioAssetId === itemId) &&
        (paid.portfolioAssetId === itemId || compatible(paid, { ...item, id: itemId })),
    )
  }
  if (type === FINANCIAL_LINK_TYPES.PROPERTY_RENTAL) {
    if (owns) return assets.filter(isPropertyAsset)
    return income.filter(
      (rental) =>
        isRentalIncome(rental) && (!rental.propertyAssetId || rental.propertyAssetId === itemId),
    )
  }
  if (type === FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE) {
    if (owns) {
      return liabilities.filter(
        (mortgage) =>
          isLoanLiability(mortgage) &&
          isLoanCollateralAsset(item, mortgage.categoryId) &&
          !assets.some((other) => other.id !== itemId && other.mortgageLiabilityId === mortgage.id),
      )
    }
    return assets.filter(
      (property) =>
        isLoanCollateralAsset(property, item?.categoryId) &&
        (!property.mortgageLiabilityId || property.mortgageLiabilityId === itemId),
    )
  }
  if (type === FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT) {
    if (owns) {
      return liabilities.filter(
        (mortgage) =>
          isLoanLiability(mortgage) &&
          isLoanPaymentExpense(item, mortgage.categoryId) &&
          !expenses.some((other) => other.id !== itemId && other.liabilityId === mortgage.id),
      )
    }
    return expenses.filter(
      (expense) =>
        isLoanPaymentExpense(expense, item?.categoryId) &&
        isMortgageControllableExpense(expense) &&
        (!expense.liabilityId || expense.liabilityId === itemId),
    )
  }
  return []
}

/**
 * Link types a form of this item manages, in display order.
 */
export function financialLinkTypesForItem(section, item) {
  if (section === 'assets') {
    if (isIncomeAsset(item)) return [FINANCIAL_LINK_TYPES.INVESTMENT_INCOME]
    if (isPropertyAsset(item)) {
      return [FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE, FINANCIAL_LINK_TYPES.PROPERTY_RENTAL]
    }
    if (isLoanCollateralAsset(item)) return [FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE]
    return []
  }
  if (section === 'liabilities') {
    if (!isLoanLiability(item)) return []
    // Only the loans that finance an asset offer that link.
    return supportsLoanCollateral(item.categoryId) ?
      [FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE, FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT] :
      [FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT]
  }
  if (section === 'income') {
    if (isRentalIncome(item)) return [FINANCIAL_LINK_TYPES.PROPERTY_RENTAL]
    if (isInvestmentIncome(item)) return [FINANCIAL_LINK_TYPES.INVESTMENT_INCOME]
    return []
  }
  if (section === 'expenses') {
    return isLoanPaymentExpense(item) ? [FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT] : []
  }
  return []
}

/** The section of the counterpart item for a link seen from `section`. */
export function counterpartSection(type, section) {
  const definition = FINANCIAL_LINKS[type]
  return section === definition.owner.section ? definition.counterpart.section : definition.owner.section
}

/** How many counterparts one item can hold for a link type, seen from `section`. */
export function financialLinkLimit(type, section) {
  const definition = FINANCIAL_LINKS[type]
  return section === definition.owner.section ? definition.ownerLimit : definition.counterpartLimit
}

/**
 * Translates the selected counterpart ids of each link type into the item save payload.
 * `fields` are the item's own references (written with the item); `relations` are changes to the
 * references of other documents, sent only when they differ from the persisted links.
 */
export function financialLinkChanges(section, types, selected, persisted) {
  const fields = {}
  const relations = {}
  for (const type of types) {
    const definition = FINANCIAL_LINKS[type]
    const ids = selected[type] || []
    if (section === definition.owner.section) {
      fields[definition.owner.field] = ids[0] ?? null
      continue
    }
    const before = persisted[type] || []
    const same = ids.length === before.length && ids.every((id) => before.includes(id))
    if (same) continue
    relations[definition.counterpart.relationKey] =
      definition.counterpartLimit === 1 ? ids[0] ?? null : [...ids]
  }
  return { fields, relations }
}

/**
 * How the counterpart of a link is named, seen from `item` in `section`: a mortgage pairs with a
 * property and a mortgage payment, any other loan with a vehicle and a loan payment. An investment
 * pairs with any investment income, a Cash account only with interest.
 */
export function counterpartRole(type, section, item = null) {
  const definition = FINANCIAL_LINKS[type]
  const owns = section === definition.owner.section
  if (type === FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE) {
    if (owns) return !item || isPropertyAsset(item) ? 'mortgage' : 'loan'
    return !item || item.categoryId === 'mortgage' ? 'property' : 'vehicle'
  }
  if (type === FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT) {
    if (owns) return !item || isLoanPaymentExpense(item, 'mortgage') ? 'mortgage' : 'loan'
    return !item || item.categoryId === 'mortgage' ? 'mortgagePayment' : 'loanPayment'
  }
  if (type === FINANCIAL_LINK_TYPES.INVESTMENT_INCOME) {
    if (owns) return item?.subcategoryId === 'interest' ? 'incomeAsset' : 'portfolio'
    return item?.categoryId === 'cash' ? 'interest' : 'investmentIncome'
  }
  return owns ? definition.counterpart.role : definition.owner.role
}

/** Whether the amount of this item can follow the counterpart of the link: only dividends can. */
export function linkSupportsSync(type, item) {
  return type !== FINANCIAL_LINK_TYPES.INVESTMENT_INCOME || isDividendIncome(item)
}

/**
 * Whether the entitlement lets the source's model act. `null` means the caller has no entitlement
 * context (pure projections), which never gates. The relationship itself never depends on it.
 */
function modelActsUnderEntitlement(source, workspaceEntitlement) {
  if (workspaceEntitlement == null) return true
  return (
    resolveModelManagement({
      hasModel: true,
      valueSource: source?.valueSource,
      workspaceEntitlement,
    }) === MODEL_MANAGEMENT_STATES.ACTIVE
  )
}

/**
 * Relationship + configured sync + available source + entitlement: the only state in which a
 * mortgage may overwrite or schedule the linked payment. A paused model (lost Pro) keeps the link
 * and the sync choice but leaves the expense exactly as stored.
 */
export function mortgageAutomationEffective(expense, mortgage, workspaceEntitlement) {
  return (
    mortgageControlsExpense(expense, mortgage) && modelActsUnderEntitlement(mortgage, workspaceEntitlement)
  )
}

/** Same layering for dividend income: link + configured sync + Sheet + entitlement. */
export function dividendAutomationEffective(income, portfolio, workspaceEntitlement) {
  return (
    portfolioControlsIncome(income, portfolio) && modelActsUnderEntitlement(portfolio, workspaceEntitlement)
  )
}

/**
 * Whether the user can turn dividend sync on: the portfolio must supply dividends (active Sheet
 * with a model source) and the workspace must be Pro. Mirrors the server, so the UI never offers
 * an action the server would reject. Turning sync off is always available.
 */
export function dividendSyncAvailability(portfolio, workspaceEntitlement) {
  return syncAvailability(portfolioSuppliesDividends(portfolio), workspaceEntitlement)
}

/** Same contract for a mortgage payment: an active mortgage model and Pro. */
export function mortgagePaymentSyncAvailability(mortgage, workspaceEntitlement) {
  return syncAvailability(mortgageSuppliesPayment(mortgage), workspaceEntitlement)
}

function syncAvailability(supplies, workspaceEntitlement) {
  if (!supplies) return { available: false, reason: 'no_source' }
  if (!workspaceEntitlementIsPro(workspaceEntitlement)) return { available: false, reason: 'no_pro' }
  return { available: true, reason: null }
}

/** Whether the source of a sync-capable link type can supply the amount right now. */
export function syncSourceSupplies(type, source) {
  return type === FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT ?
    mortgageSuppliesPayment(source) :
    portfolioSuppliesDividends(source)
}

/** Availability of the sync of one link type (see the two helpers above). */
export function linkSyncAvailability(type, source, workspaceEntitlement) {
  return type === FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT ?
    mortgagePaymentSyncAvailability(source, workspaceEntitlement) :
    dividendSyncAvailability(source, workspaceEntitlement)
}
