/**
 * Relations between model documents (mortgage with property and expense, investment income with the
 * asset that pays it, rental income with property): their validation, synchronization and unlinking.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { linkedDividendCalculation } from '../../shared/income/calculations.js'
import { workspaceEntitlementIsPro } from '../../shared/billing/entitlements.js'
import {
  canLinkInvestmentIncome,
  dividendSyncConflict,
  isMortgageControllableExpense,
  isPropertyAsset,
  isRentalIncome,
  mortgageAutomationEffective,
  mortgageSuppliesPayment,
  portfolioSuppliesDividends,
} from '../../shared/financial-links/index.js'
import {
  isLoanCollateralAsset,
  isLoanPaymentExpense,
  supportsLoanModel,
} from '../../shared/liabilities/categories.js'
import { CALENDAR_MONTH_IDS } from '../../shared/core/calendar-months.js'
import { documents, replaceDocument } from './documents.js'
import { isOptionalCanonicalId } from './canonical.js'
import { isPlainObject } from '../../shared/core/validation.js'

/**
 * Records a link change of another document, so the same transaction can update that item in the
 * open month (`patches` of `applyModelToOpenMonth`).
 */
function recordLinkPatch(patches, section, id, fields) {
  patches[section] ||= {}
  patches[section][id] = { ...patches[section][id], ...fields }
}

/**
 * An asset can pay several incomes, but a synced dividend is the only dividend of its portfolio.
 */
function assertPortfolioDividendsNotDuplicated(items, candidate, candidateId = null) {
  if (!candidate?.portfolioAssetId) return
  if (
    items.some(
      (item) =>
        item.id !== candidateId &&
        item.portfolioAssetId === candidate.portfolioAssetId &&
        dividendSyncConflict(candidate, item),
    )
  ) {
    throw new Error('A portfolio with synced dividends can only have one dividend income')
  }
}

/**
 * Validates linked mortgage and throws a descriptive error when its contract is not satisfied.
 */
function assertLinkedMortgage(section, items, candidate, candidateId, liabilities) {
  const linkField = section === 'assets' ? 'mortgageLiabilityId' : 'liabilityId'
  if (!['assets', 'expenses'].includes(section) || !candidate?.[linkField]) return

  const mortgage = liabilities.find(({ id }) => id === candidate[linkField])
  if (!mortgage || !supportsLoanModel(mortgage.categoryId)) {
    throw new Error('The linked loan does not exist')
  }
  const compatible = section === 'assets' ?
    isLoanCollateralAsset(candidate, mortgage.categoryId) :
    isLoanPaymentExpense(candidate, mortgage.categoryId)
  if (!compatible) throw new Error('This item cannot be linked to this type of loan')
  if (items.some((item) => item.id !== candidateId && item[linkField] === candidate[linkField])) {
    throw new Error(
      section === 'assets' ?
        'This mortgage is already linked to another property' :
        'This mortgage is already linked to another expense',
    )
  }
}

/**
 * Synchronizes mortgage asset relation with related persisted data.
 */
function syncMortgageAssetRelation(
  transaction,
  snapshot,
  mortgage,
  mortgageId,
  userId,
  relationProvided,
  selectedAssetId,
  patches,
) {
  if (!relationProvided) return
  const linked = (snapshot?.docs || []).filter(
    (document) => document.data()?.mortgageLiabilityId === mortgageId,
  )
  if (linked.length > 1) throw new Error('This mortgage is linked to multiple properties')

  const selected = selectedAssetId ?
    (snapshot?.docs || []).find((document) => document.id === selectedAssetId) || null :
    null
  if (selectedAssetId && !selected) throw new Error('The linked property does not exist')
  if (selected) {
    const asset = selected.data()
    if (!isLoanCollateralAsset(asset, mortgage.categoryId)) {
      throw new Error('This asset cannot be linked to this type of loan')
    }
    if (asset.mortgageLiabilityId && asset.mortgageLiabilityId !== mortgageId) {
      throw new Error('This property is already linked to another mortgage')
    }
  }

  for (const previous of linked) {
    if (previous.id === selected?.id) continue
    recordLinkPatch(patches, 'assets', previous.id, { mortgageLiabilityId: null })
    transaction.update(previous.ref, {
      mortgageLiabilityId: null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
  if (selected && selected.data()?.mortgageLiabilityId !== mortgageId) {
    recordLinkPatch(patches, 'assets', selected.id, { mortgageLiabilityId: mortgageId })
    transaction.update(selected.ref, {
      mortgageLiabilityId: mortgageId,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
}

/**
 * Applies the mortgage model to an expense only while the expense asks for it and the model can
 * provide a payment. A link alone never rewrites amounts, schedule or classification.
 */
function synchronizeExpenseCandidate(section, candidate, liabilities, previous, workspace) {
  if (section !== 'expenses' || !candidate?.liabilityId) return
  assertMortgageExpenseEligibility(candidate)
  const mortgage = liabilities.find(({ id }) => id === candidate.liabilityId)
  // A paused model (lost Pro) keeps the link and its sync choice but never rewrites the amount.
  const automated = mortgageAutomationEffective(candidate, mortgage, workspace?.entitlement)
  if (candidate.mortgagePaymentSync === true) {
    // Saving a sync that was already on needs nothing; turning it on needs a source and Pro.
    const keptOn =
      previous?.liabilityId === candidate.liabilityId && previous?.mortgagePaymentSync === true
    if (!keptOn) {
      if (!mortgageSuppliesPayment(mortgage)) {
        throw new Error('Mortgage payment sync requires an active mortgage model')
      }
      if (!workspaceEntitlementIsPro(workspace?.entitlement)) {
        throw new Error('Your plan does not allow this workspace operation')
      }
    }
  }
  if (automated) applyMortgagePayment(candidate, mortgage)
}

/** The mortgage model's payment as the expense: fixed, recurring and equal every month. */
function applyMortgagePayment(candidate, mortgage) {
  const amount = mortgage.detail.mortgage.monthlyPayment
  candidate.estimate = { amount, frequency: 'monthly' }
  candidate.monthlyAmounts = Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, amount]))
  candidate.variability = 'fixed'
  candidate.recurrence = 'recurring'
}

/**
 * A new or changed link persists its sync decision explicitly, `false` unless the caller chose.
 * A link kept as it was keeps its stored decision.
 */
function applyDefaultSyncOnLink(section, candidate, previous, rawItem = candidate) {
  const links = {
    income: [
      ['portfolioAssetId', 'portfolioIncomeSync'],
      ['propertyAssetId', null],
    ],
    expenses: [['liabilityId', 'mortgagePaymentSync']],
  }[section]
  for (const [field, syncField] of links || []) {
    if (!syncField) continue
    if (!candidate[field]) {
      // Unlinking switches automation off; an item that was never linked gains no field.
      if (previous?.[field] || candidate[syncField] !== undefined) candidate[syncField] = false
      continue
    }
    const changed = (previous?.[field] ?? null) !== candidate[field]
    if (changed && !Object.hasOwn(rawItem || {}, syncField)) candidate[syncField] = false
  }
}

/** A sync that was already on needs no new activation checks. */
function dividendSyncKeptOn(candidate, previous) {
  return (
    previous?.portfolioAssetId === candidate.portfolioAssetId &&
    previous?.portfolioIncomeSync === true
  )
}

/**
 * Activating the dividend sync takes the annual amount from the portfolio's own summary, never from
 * the form; the distribution and reinvestment of the income are kept. Later changes of the Sheet
 * are applied by the portfolio synchronization.
 */
function synchronizeDividendCandidate(section, candidate, previous, assets) {
  if (section !== 'income' || candidate.portfolioIncomeSync !== true || !candidate.portfolioAssetId) {
    return
  }
  if (dividendSyncKeptOn(candidate, previous)) return
  const portfolio = assets.find(({ id }) => id === candidate.portfolioAssetId)
  const annual = portfolio?.detail?.portfolio?.summary?.annualDividendIncome
  if (!Number.isFinite(annual) || annual < 0) return
  candidate.calculation = linkedDividendCalculation(candidate, annual)
}

/**
 * Validates the targets of an income link: they exist in this workspace and fit the income type.
 * Linking never changes the amount, schedule or ownership of either item.
 */
function assertIncomeLinkTargets(section, candidate, previous, assets, workspace) {
  if (section !== 'income') return
  if (candidate.portfolioAssetId) {
    const portfolio = assets.find(({ id }) => id === candidate.portfolioAssetId)
    if (!portfolio) throw new Error('The linked investment does not exist')
    if (!canLinkInvestmentIncome(candidate, portfolio)) {
      throw new Error('This income cannot be linked to this type of asset')
    }
    if (candidate.portfolioIncomeSync === true) {
      if (!dividendSyncKeptOn(candidate, previous)) {
        if (!portfolioSuppliesDividends(portfolio)) {
          throw new Error('Dividend sync requires a portfolio with an active Google Sheet')
        }
        if (!workspaceEntitlementIsPro(workspace?.entitlement)) {
          throw new Error('Your plan does not allow this workspace operation')
        }
      }
    }
  }
  if (candidate.propertyAssetId) {
    const property = assets.find(({ id }) => id === candidate.propertyAssetId)
    if (!isPropertyAsset(property)) throw new Error('The linked property does not exist')
  }
}

/** A list of up to 50 distinct item ids. */
function isCanonicalIdList(ids) {
  return (
    Array.isArray(ids) &&
    ids.length <= 50 &&
    new Set(ids).size === ids.length &&
    ids.every((id) => id != null && isOptionalCanonicalId(id))
  )
}

/** Validates the shape of the counterpart relations a save may carry. */
function assertRelationsRequest(section, operation, relations) {
  const allowed = {
    liabilities: ['mortgageAssetId', 'mortgageExpenseId'],
    assets: ['investmentIncomeIds', 'rentalIncomeIds'],
  }[section]
  const keys = isPlainObject(relations) ? Object.keys(relations) : []
  if (
    !allowed ||
    !['create', 'update'].includes(operation) ||
    !keys.length ||
    keys.some((key) => !allowed.includes(key)) ||
    ['mortgageAssetId', 'mortgageExpenseId'].some(
      (key) => Object.hasOwn(relations, key) && !isOptionalCanonicalId(relations[key]),
    ) ||
    ['investmentIncomeIds', 'rentalIncomeIds'].some(
      (key) => Object.hasOwn(relations, key) && !isCanonicalIdList(relations[key]),
    )
  ) {
    throw new Error('A valid financial model relationship is required')
  }
}

/**
 * Sets the investment incomes and rental incomes linked to an asset. The reference stays on each
 * income; a replaced or removed income keeps its amount and distribution but loses its link and
 * its automation.
 */
function applyAssetIncomeRelations(
  transaction,
  incomeSnapshot,
  asset,
  assetId,
  userId,
  relations,
  patches,
) {
  const incomes = incomeSnapshot?.docs || []
  const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: userId }
  const relink = (document, fields) => {
    recordLinkPatch(patches, 'income', document.id, fields)
    transaction.update(document.ref, { ...fields, ...audit })
  }
  if (Object.hasOwn(relations, 'investmentIncomeIds')) {
    const selected = relations.investmentIncomeIds.map((id) => {
      const document = incomes.find((candidate) => candidate.id === id)
      if (!document) throw new Error('The linked investment income does not exist')
      const income = document.data()
      if (income.entryMode === 'simple' || !canLinkInvestmentIncome(income, asset)) {
        throw new Error('This income cannot be linked to this type of asset')
      }
      if (income.portfolioAssetId && income.portfolioAssetId !== assetId) {
        throw new Error('This income is already linked to another asset')
      }
      return { id, ...income, portfolioAssetId: assetId }
    })
    for (const income of selected) assertPortfolioDividendsNotDuplicated(selected, income, income.id)
    const selectedIds = new Set(relations.investmentIncomeIds)
    for (const document of incomes) {
      const linkedHere = document.data()?.portfolioAssetId === assetId
      if (linkedHere && !selectedIds.has(document.id)) {
        relink(document, { portfolioAssetId: null, portfolioIncomeSync: false })
      } else if (!linkedHere && selectedIds.has(document.id)) {
        relink(document, { portfolioAssetId: assetId, portfolioIncomeSync: false })
      }
    }
  }
  if (Object.hasOwn(relations, 'rentalIncomeIds')) {
    if (!isPropertyAsset(asset)) throw new Error('Only a property can link rental income')
    const selectedIds = new Set(relations.rentalIncomeIds)
    for (const id of selectedIds) {
      const document = incomes.find((candidate) => candidate.id === id)
      if (!document) throw new Error('The linked rental income does not exist')
      if (!isRentalIncome(document.data())) throw new Error('Only rental income can link to a property')
      const owner = document.data().propertyAssetId
      if (owner && owner !== assetId) throw new Error('This rental income is already linked to another property')
    }
    for (const document of incomes) {
      const linkedHere = document.data()?.propertyAssetId === assetId
      if (linkedHere && !selectedIds.has(document.id)) {
        relink(document, { propertyAssetId: null })
      } else if (!linkedHere && selectedIds.has(document.id)) {
        relink(document, { propertyAssetId: assetId })
      }
    }
  }
}

/**
 * Synchronizes the payment expense of a mortgage. The reference stays on the expense. A new link
 * keeps the expense amount (sync `false`): activating the automation is the expense's own decision.
 * A link that already exists keeps its sync choice and is rewritten only while it is effective.
 */
function syncMortgageExpenseRelation(
  transaction,
  snapshot,
  mortgage,
  mortgageId,
  userId,
  { relationProvided, selectedExpenseId, workspace },
) {
  const linked = (snapshot?.docs || []).filter(
    (document) => document.data()?.liabilityId === mortgageId,
  )
  if (linked.length > 1) throw new Error('This mortgage is linked to multiple expenses')

  const selected = selectedExpenseId !== undefined && relationProvided ?
    (selectedExpenseId ?
      (snapshot?.docs || []).find((document) => document.id === selectedExpenseId) || null :
      null) :
    linked[0] || null
  if (selectedExpenseId && !selected) throw new Error('The linked mortgage expense does not exist')
  if (selected) {
    const expense = selected.data()
    assertMortgageExpenseEligibility(expense)
    if (!isLoanPaymentExpense(expense, mortgage.categoryId)) {
      throw new Error('This expense cannot be the payment of this type of loan')
    }
    if (expense.liabilityId && expense.liabilityId !== mortgageId) {
      throw new Error('This expense is already linked to another mortgage')
    }
  }
  if (!selected && !linked.length) return null

  const nextExpenses = documents(snapshot)
  const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: userId }
  let changed = false
  for (const previous of linked) {
    if (previous.id === selected?.id) continue
    const updated = { ...previous.data(), liabilityId: null, mortgagePaymentSync: false, ...audit }
    transaction.set(previous.ref, updated)
    replaceDocument(nextExpenses, previous.id, updated)
    changed = true
  }
  if (!selected) return changed ? nextExpenses : null

  const current = selected.data()
  const newlyLinked = current.liabilityId !== mortgageId
  const candidate = { ...current, liabilityId: mortgageId }
  if (newlyLinked) candidate.mortgagePaymentSync = false
  const automated = mortgageAutomationEffective(candidate, mortgage, workspace?.entitlement)
  if (!newlyLinked && !automated && !changed) return null
  if (automated) applyMortgagePayment(candidate, mortgage)
  const updated = { ...candidate, ...audit }
  transaction.set(selected.ref, updated)
  replaceDocument(nextExpenses, selected.id, updated)
  return nextExpenses
}

/**
 * Removes the links that point at deleted assets (portfolio and property) from income, keeping the
 * income, its amount and its distribution.
 */
function unlinkAssetIncome(transaction, snapshot, assetIds, userId, patches) {
  for (const document of snapshot?.docs || []) {
    const income = document.data() || {}
    const changes = {}
    if (assetIds.has(income.portfolioAssetId)) {
      changes.portfolioAssetId = null
      changes.portfolioIncomeSync = false
    }
    if (assetIds.has(income.propertyAssetId)) changes.propertyAssetId = null
    if (!Object.keys(changes).length) continue
    recordLinkPatch(patches, 'income', document.id, changes)
    transaction.update(document.ref, {
      ...changes,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
}

/**
 * Removes links for mortgage relations while preserving related documents.
 */
function unlinkMortgageRelations(
  transaction,
  assetsSnapshot,
  expensesSnapshot,
  mortgageIds,
  userId,
  patches,
) {
  for (const document of assetsSnapshot?.docs || []) {
    if (!mortgageIds.has(document.data()?.mortgageLiabilityId)) continue
    recordLinkPatch(patches, 'assets', document.id, { mortgageLiabilityId: null })
    transaction.update(document.ref, {
      mortgageLiabilityId: null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
  const nextExpenses = documents(expensesSnapshot)
  let expensesChanged = false
  for (const document of expensesSnapshot?.docs || []) {
    if (!mortgageIds.has(document.data()?.liabilityId)) continue
    const updated = {
      ...document.data(),
      liabilityId: null,
      mortgagePaymentSync: false,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    }
    transaction.set(document.ref, updated)
    replaceDocument(nextExpenses, document.id, updated)
    expensesChanged = true
  }
  return expensesChanged ? nextExpenses : null
}

function assertMortgageExpenseEligibility(expense) {
  if (!isMortgageControllableExpense(expense)) {
    throw new Error('A mortgage-controlled expense must be an active detailed item')
  }
}

export { applyAssetIncomeRelations, applyDefaultSyncOnLink, assertIncomeLinkTargets, assertLinkedMortgage, assertRelationsRequest, assertPortfolioDividendsNotDuplicated, synchronizeDividendCandidate, synchronizeExpenseCandidate, syncMortgageAssetRelation, syncMortgageExpenseRelation, unlinkAssetIncome, unlinkMortgageRelations }
