/**
 * Owns atomic mutations of editable financial-model documents. It validates canonical shapes and relationships, updates Firestore transactionally, and keeps the current financial-year projection consistent.
 */
import { FieldPath, FieldValue } from 'firebase-admin/firestore'
import { getExpenseCategory, getExpenseSubcategory } from '../../shared/expenses/categories.js'
import { buildMonthlyExpenseSchedule } from '../../shared/expenses/calculations.js'
import { createEqualMemberOwnership } from '../../shared/core/ownership.js'
import { calculateExpenseBreakdown, expensePlanningPreviewState, sameExpensePreview } from '../../shared/expenses/planning.js'
import { updateFinancialYearProjection } from '../financial-years/projection.js'
import { calculatePositionsAt } from '../financial-years/position-calculations.js'
import { calculateAnniversaryRealEstateValuation } from '../../shared/assets/real-estate.js'
import { normalizeAnnualReturnPercent } from '../../shared/core/rates.js'
import { roundMoneyOrZero } from '../../shared/core/money.js'
import { calculateFrenchMortgagePaymentStep } from '../../shared/liabilities/mortgage.js'
import { isCanonicalDate } from '../../shared/core/dates.js'
import { workspaceEntitlementIsPro } from '../../shared/billing/entitlements.js'
import {
  financialItemHasAdvancedDetail,
  financialItemHasControllingModel,
  resolveModelValueSource,
} from '../../shared/billing/model-management.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { currentMonth, currentYear, positionStartMonth } from '../financial-years/service.js'

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

const sectionDefinitions = {
  assets: { collection: 'modelAssets', result: 'asset' },
  liabilities: { collection: 'modelLiabilities', result: 'liability' },
  income: { collection: 'modelIncome', result: 'income' },
  expenses: { collection: 'modelExpenses', result: 'expense' },
}

const MAX_TRANSACTION_WRITES = 500

/**
 * Normalizes callable request data into the explicit input accepted by the atomic mutation service.
 */
function financialModelMutationInput(data = {}, userId) {
  return {
    workspaceId: String(data.workspaceId || '').trim(),
    userId,
    section: data.section,
    operation: data.operation,
    itemId: data.itemId,
    item: data.item,
    categoryId: data.categoryId,
    relations: data.relations,
    valueSource: data.valueSource,
    resumeMode: data.resumeMode,
    ...(data.planning !== undefined ? { planning: data.planning } : {}),
  }
}

/**
 * Validates and applies one model mutation plus all related projection and relationship writes in a Firestore transaction.
 */
async function mutateFinancialModel(
  firestore,
  {
    workspaceId,
    userId,
    section,
    operation,
    itemId = null,
    item = null,
    categoryId = null,
    relations = null,
    valueSource = null,
    resumeMode = null,
    planning = null,
  },
) {
  assertText(workspaceId, 'A workspace is required')
  assertMutableWorkspaceId(workspaceId)
  assertText(userId, 'Authentication is required')
  const definition = sectionDefinitions[section]
  if (!definition) throw new Error('A valid financial section is required')
  if (!['create', 'update', 'delete', 'deleteCategory', 'setValueSource', 'setupExpenses', 'addExpenseCategory', 'breakdownExpense', 'archiveExpense', 'restoreExpense'].includes(operation)) {
    throw new Error('A valid model operation is required')
  }
  if (['setupExpenses', 'addExpenseCategory', 'breakdownExpense', 'archiveExpense', 'restoreExpense'].includes(operation)) {
    if (section !== 'expenses') throw new Error('An expense operation is required')
    return mutateExpensePlanning(firestore, { workspaceId, userId, operation, itemId, planning })
  }

  const year = currentYear()
  const month = currentMonth()
  const workspaceReference = firestore.collection('workspaces').doc(workspaceId)
  const configReference = workspaceReference.collection('modelConfig').doc(section)
  const trackingConfigReference = workspaceReference.collection('modelConfig').doc('expenseTracking')
  const itemsReference = workspaceReference.collection(definition.collection)
  const financialYearReference = workspaceReference.collection('financialYears').doc(String(year))
  const requestedItem = operation === 'create' ? validatedCanonicalItem(section, item) : null
  const requestedMortgageId =
    section === 'assets' ?
      requestedItem?.mortgageLiabilityId || item?.mortgageLiabilityId :
      section === 'expenses' ?
        requestedItem?.liabilityId || item?.liabilityId :
        null
  const mortgageRelationRequest =
    section === 'liabilities' &&
    operation === 'update' &&
    isPlainObject(relations)
  const managementOperation = operation === 'setValueSource'
  const mortgageAssetRelationProvided =
    mortgageRelationRequest && Object.hasOwn(relations, 'mortgageAssetId')
  const mortgageExpenseRelationProvided =
    mortgageRelationRequest && Object.hasOwn(relations, 'mortgageExpenseId')
  if (relations != null) {
    const relationKeys = Object.keys(relations)
    if (
      !mortgageRelationRequest ||
      !relationKeys.length ||
      relationKeys.some((key) => !['mortgageAssetId', 'mortgageExpenseId'].includes(key)) ||
      relationKeys.some((key) => !isOptionalCanonicalId(relations[key]))
    ) {
      throw new Error('A valid financial model relationship is required')
    }
  }
  const itemReference = resolveItemReference(itemsReference, operation, itemId)

  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, configSnapshot, financialYearSnapshot] = await Promise.all([
      transaction.get(workspaceReference),
      transaction.get(configReference),
      transaction.get(financialYearReference),
    ])
    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)
    if (!financialYearSnapshot.exists || !financialYearSnapshot.data()?.months) {
      throw new Error('The current financial year must exist before changing the financial model')
    }

    const config = {
      ...(configSnapshot.data() || {}),
      categories: { ...(configSnapshot.data()?.categories || {}) },
    }
    const linkedIncomeReference = workspaceReference.collection('modelIncome')
    const linkedAssetsReference = workspaceReference.collection('modelAssets')
    const linkedLiabilitiesReference = workspaceReference.collection('modelLiabilities')
    const linkedExpensesReference = workspaceReference.collection('modelExpenses')
    const expensesConfigReference = workspaceReference.collection('modelConfig').doc('expenses')
    const [
      itemsSnapshot,
      trackingSnapshot,
      linkedIncomeSnapshot,
      relatedLiabilitiesSnapshot,
      linkedAssetsSnapshot,
      linkedExpensesSnapshot,
      expensesConfigSnapshot,
    ] = await Promise.all([
      transaction.get(itemsReference),
      section === 'expenses' ||
      (section === 'liabilities' &&
        ['update', 'delete', 'deleteCategory', 'setValueSource'].includes(operation)) ?
        transaction.get(
            section === 'expenses' && ['delete', 'deleteCategory'].includes(operation) ?
              workspaceReference.collection('expenseTracking') :
              workspaceReference
                .collection('expenseTracking')
                .where(FieldPath.documentId(), '>=', `${year}-01`)
                .where(FieldPath.documentId(), '<=', `${year}-12`),
          ) :
        null,
      section === 'assets' && operation === 'delete' ?
        transaction.get(linkedIncomeReference.where('portfolioAssetId', '==', itemId)) :
        section === 'assets' && operation === 'deleteCategory' ?
          transaction.get(linkedIncomeReference) :
          null,
      section === 'expenses' || requestedMortgageId ?
        transaction.get(linkedLiabilitiesReference) :
        null,
      section === 'liabilities' &&
      ['update', 'delete', 'deleteCategory', 'setValueSource'].includes(operation) ?
        transaction.get(
            operation === 'delete' ?
              linkedAssetsReference.where('mortgageLiabilityId', '==', itemId) :
              linkedAssetsReference,
          ) :
        null,
      section === 'liabilities' &&
      ['update', 'delete', 'deleteCategory', 'setValueSource'].includes(operation) ?
        transaction.get(
            operation === 'delete' ?
              linkedExpensesReference.where('liabilityId', '==', itemId) :
              linkedExpensesReference,
          ) :
        null,
      section === 'liabilities' &&
      ['update', 'delete', 'deleteCategory', 'setValueSource'].includes(operation) ?
        transaction.get(expensesConfigReference) :
        null,
    ])
    const existingItems = documents(itemsSnapshot)
    const relatedLiabilities = documents(relatedLiabilitiesSnapshot)
    const existingItem = itemId ? existingItems.find(({ id }) => id === itemId) : null
    let nextItems = existingItems
    let syncedExpenses = null
    let pendingItemData = null
    let response

    if (operation === 'create') {
      if (section === 'expenses' && existingItems.some((candidate) => candidate.categoryId === requestedItem.categoryId && candidate.entryMode === 'simple')) {
        throw new Error('Break down the category estimate before adding items')
      }
      if (section === 'expenses' && requestedItem.entryMode === 'simple' && existingItems.some((candidate) => candidate.categoryId === requestedItem.categoryId)) {
        throw new Error('A detailed category cannot become a simple estimate')
      }
      assertAdvancedModelAccess(workspace, { item: requestedItem, relations })
      assertCategoryEnabled(config, requestedItem.categoryId, section)
      assertOwnershipMembers(requestedItem.ownership, workspace.memberIds)
      assertUniquePortfolioIncomeLink(existingItems, requestedItem)
      assertMortgageManagedRelationship(section, null, requestedItem)
      assertLinkedMortgage(section, existingItems, requestedItem, null, relatedLiabilities)
      synchronizeExpenseCandidate(section, requestedItem, relatedLiabilities)
      const itemData = withAuditFields(requestedItem, userId, true)
      nextItems = [...existingItems, { id: itemReference.id, ...itemData }]
      pendingItemData = itemData
      response = { [definition.result]: clientItem(itemReference.id, itemData) }
    }

    if (operation === 'update') {
      if (!existingItem) throw new Error(`${capitalize(definition.result)} not found`)
      const previous = existingItem
      if (
        section === 'liabilities' &&
        previous.detail?.mortgage?.schemaVersion === 2 &&
        item?.balance !== previous.balance &&
        !item?.detail?.mortgage?.balanceAnchor
      ) {
        throw new Error('A modeled mortgage balance must be changed from its mortgage model')
      }
      const previousCategoryId = previous.categoryId
      if (!config.categories?.[previousCategoryId]) {
        throw new Error(`${capitalize(definition.result)} category not found`)
      }
      const updated = validatedCanonicalItem(section, {
        ...previous,
        ...item,
        categoryId: previousCategoryId,
        subcategoryId: previous.subcategoryId,
      })
      if (section === 'expenses' && (updated.entryMode !== previous.entryMode || Boolean(updated.isRemainingEstimate) !== Boolean(previous.isRemainingEstimate))) {
        throw new Error('Use the explicit breakdown operation to change an expense structure')
      }
      assertAdvancedModelAccess(workspace, { previous, item: updated, relations })
      if (
        section === 'liabilities' &&
        previous.categoryId === 'mortgage' &&
        resolveModelValueSource({
          hasModel: financialItemHasControllingModel('liabilities', previous),
          valueSource: previous.valueSource,
        }) === 'manual' &&
        Number(updated.balance) !== Number(previous.balance)
      ) {
        updated.valueAsOfDate = madridToday()
        updated.valueAsOfKind = 'observed'
      }
      if (
        (mortgageAssetRelationProvided || mortgageExpenseRelationProvided) &&
        updated.categoryId !== 'mortgage'
      ) {
        throw new Error('Only a mortgage can manage mortgage relationships')
      }
      assertOwnershipMembers(updated.ownership, workspace.memberIds)
      assertUniquePortfolioIncomeLink(existingItems, updated, itemReference.id)
      assertMortgageManagedRelationship(section, previous, updated)
      assertLinkedMortgage(section, existingItems, updated, itemReference.id, relatedLiabilities)
      synchronizeExpenseCandidate(section, updated, relatedLiabilities)
      const itemData = withAuditFields({ ...previous, ...updated }, userId, false)
      nextItems = existingItems.map((candidate) =>
        candidate.id === itemReference.id ? { id: itemReference.id, ...itemData } : candidate,
      )
      pendingItemData = itemData
      if (section === 'liabilities' && updated.categoryId === 'mortgage') {
        syncMortgageAssetRelation(
          transaction,
          linkedAssetsSnapshot,
          itemReference.id,
          userId,
          mortgageAssetRelationProvided,
          relations?.mortgageAssetId ?? null,
        )
        syncedExpenses = syncMortgageExpenseRelation(
          transaction,
          linkedExpensesSnapshot,
          updated,
          itemReference.id,
          userId,
          mortgageExpenseRelationProvided,
          relations?.mortgageExpenseId ?? null,
          resolveModelValueSource({
            hasModel: Boolean(updated.detail?.mortgage?.schemaVersion === 2),
            valueSource: updated.valueSource,
          }) === 'model',
        )
      }
      response = { [definition.result]: clientItem(itemReference.id, itemData) }
    }

    if (managementOperation) {
      if (!existingItem) throw new Error(`${capitalize(definition.result)} not found`)
      if (!['assets', 'liabilities'].includes(section)) {
        throw new Error('Only a financial position can change its value source')
      }
      if (!financialItemHasControllingModel(section, existingItem)) {
        throw new Error('This financial position has no controlling model')
      }
      if (!['manual', 'model'].includes(valueSource)) {
        throw new Error('A valid value source is required')
      }
      if (valueSource === 'model' && !workspaceEntitlementIsPro(workspace.entitlement)) {
        throw new Error('Worthward Pro is required to resume this model')
      }
      if (
        valueSource === 'model' &&
        section === 'assets' &&
        existingItem.detail?.portfolio?.spreadsheetUrl
      ) {
        throw new Error('Resume a portfolio through a successful synchronization')
      }

      let updated = { ...existingItem, valueSource }
      if (
        valueSource === 'model' &&
        section === 'liabilities' &&
        existingItem.detail?.mortgage?.schemaVersion === 2
      ) {
        if (!['latest', 'original'].includes(resumeMode)) {
          throw new Error('Choose how to resume the mortgage model')
        }
        if (resumeMode === 'latest') {
          const observationDate = latestMortgageBalanceDate(updated)
          updated = {
            ...updated,
            detail: {
              ...updated.detail,
              mortgage: {
                ...updated.detail.mortgage,
                balanceAnchor: { amount: Number(updated.balance), date: observationDate },
              },
            },
          }
        }
      }
      if (valueSource === 'manual') {
        const positions = calculatePositionsAt({
          [section]: [existingItem],
          asOfDate: madridToday(),
          workspaceEntitlement: workspace.entitlement,
        })
        updated = { ...positions[section][0], valueSource: 'manual' }
        if (section === 'liabilities' && existingItem.detail?.mortgage?.schemaVersion === 2) {
          updated.valueAsOfDate = madridToday()
          updated.valueAsOfKind = 'model_snapshot'
        }
      }
      updated = validatedCanonicalItem(section, updated)
      const itemData = withAuditFields(updated, userId, false)
      nextItems = existingItems.map((candidate) =>
        candidate.id === itemReference.id ? { id: itemReference.id, ...itemData } : candidate,
      )
      pendingItemData = itemData
      if (section === 'liabilities') syncedExpenses = documents(linkedExpensesSnapshot)
      response = { [definition.result]: clientItem(itemReference.id, itemData) }
    }

    if (operation === 'delete') {
      if (!existingItem) throw new Error(`${capitalize(definition.result)} not found`)
      if (section === 'expenses') {
        assertExpenseItemsUnreferenced([existingItem], trackingSnapshot)
        if (existingItem.liabilityId) throw new Error('A linked expense cannot be deleted')
      }
      assertAdvancedModelDeletionAccess(workspace, [existingItem])
      const deletedItem = existingItem
      nextItems = existingItems.filter((candidate) => candidate.id !== itemReference.id)
      transaction.delete(itemReference)
      unlinkPortfolioIncome(transaction, linkedIncomeSnapshot, new Set([itemReference.id]), userId)
      const unlinkedExpenses = unlinkMortgageRelations(
        transaction,
        linkedAssetsSnapshot,
        linkedExpensesSnapshot,
        new Set([itemReference.id]),
        userId,
      )
      if (section === 'liabilities' && unlinkedExpenses) syncedExpenses = unlinkedExpenses
      response = { categoryId: deletedItem.categoryId }
    }

    if (operation === 'deleteCategory') {
      assertText(categoryId, `A ${definition.result} category is required`)
      const categoryItems = existingItems.filter(
        (candidate) => candidate.categoryId === categoryId,
      )
      const categoryItemIds = new Set(categoryItems.map(({ id }) => id))
      if (section === 'expenses') {
        assertExpenseItemsUnreferenced(categoryItems, trackingSnapshot)
        if (categoryItems.some(({ liabilityId }) => liabilityId)) {
          throw new Error('A category with linked expenses cannot be deleted')
        }
      }
      assertAdvancedModelDeletionAccess(workspace, categoryItems)
      assertDeleteCategoryWriteLimit(
        section,
        categoryItems,
        linkedIncomeSnapshot,
        categoryItemIds,
        linkedAssetsSnapshot,
        linkedExpensesSnapshot,
      )
      nextItems = existingItems.filter(
        (candidate) => candidate.categoryId !== categoryId,
      )
      categoryItems.forEach((candidate) => transaction.delete(itemsReference.doc(candidate.id)))
      unlinkPortfolioIncome(
        transaction,
        linkedIncomeSnapshot,
        categoryItemIds,
        userId,
      )
      const unlinkedExpenses = unlinkMortgageRelations(
        transaction,
        linkedAssetsSnapshot,
        linkedExpensesSnapshot,
        categoryItemIds,
        userId,
      )
      if (section === 'liabilities' && unlinkedExpenses) syncedExpenses = unlinkedExpenses
      if (section === 'expenses') {
        removeTrackingPreferences(
          transaction,
          trackingConfigReference,
          [...new Set(categoryItems.map(({ subcategoryId }) => subcategoryId))],
          userId,
        )
      }
      const categories = { ...(config.categories || {}) }
      delete categories[categoryId]
      config.categories = categories
      transaction.set(
        configReference,
        {
          categories,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: userId,
        },
        { merge: true },
      )
      response = { categoryId }
    }

    if (section === 'assets' || section === 'liabilities') {
      const positions = calculatePositionsAt({
        [section]: nextItems,
        asOfDate: madridToday(),
        workspaceEntitlement: workspace.entitlement,
      })
      nextItems = positions[section]
      if (pendingItemData) {
        const effectiveItem = nextItems.find(({ id }) => id === itemReference.id)
        if (effectiveItem) {
          const effectiveItemData = { ...effectiveItem }
          delete effectiveItemData.id
          pendingItemData = effectiveItemData
          response = {
            [definition.result]: clientItem(itemReference.id, effectiveItemData),
          }
        }
      }
    }
    if (pendingItemData) transaction.set(itemReference, pendingItemData)

    const latest = financialYearSnapshot.data()
    const projectionInput = {
      year,
      config: {
        [section]: config,
        ...(syncedExpenses ? { expenses: expensesConfigSnapshot.data() || {} } : {}),
      },
      [section]: nextItems,
      ...(syncedExpenses ? { expenses: syncedExpenses } : {}),
      ...(section === 'expenses' && relatedLiabilities.length ?
        { liabilities: relatedLiabilities } :
        {}),
      sections: syncedExpenses ? [section, 'expenses'] : [section],
      positionObservedMonth: month,
      workspaceEntitlement: workspace.entitlement,
    }
    if (section === 'assets' || section === 'liabilities') {
      projectionInput.positionFromMonths = {
        [section]: positionStartMonth(latest, section, month),
      }
    }
    if (section === 'expenses' || syncedExpenses) {
      projectionInput.expenseFromMonth = month
      projectionInput.trackingMonths = Object.fromEntries(
        documents(trackingSnapshot).map((tracking) => [tracking.id, tracking]),
      )
    }
    const financialYear = updateFinancialYearProjection(latest, projectionInput)
    transaction.set(financialYearReference, {
      ...financialYear,
      status: 'active',
      generatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })

    return { ...response, year }
  })
}

/**
 * Builds and validates the canonical persisted shape for an item in the requested financial section.
 */
function validatedCanonicalItem(section, item = {}) {
  const category = item.categoryId
  assertText(category, `A valid ${section} category is required`)
  if (category !== category.trim()) throw new Error(`A valid ${section} category is required`)
  assertCanonicalOwnership(item.ownership)

  if (section === 'assets') {
    assertCanonicalText(item.subcategoryId, 'A valid asset subcategory is required')
    assertCanonicalText(item.itemName, 'An asset name is required')
    assertCanonicalTextField(item.notes, 'Canonical asset notes are required')
    assertNonNegativeMoney(item.currentValue, 'A non-negative numeric value is required')
    if (!isPlainObject(item.detail)) throw new Error('A canonical asset is required')
    if (item.mortgageLiabilityId != null) {
      assertCanonicalText(item.mortgageLiabilityId, 'A valid linked mortgage is required')
      if (
        item.categoryId !== 'real_estate' ||
        !['primary_home', 'rental_property'].includes(item.subcategoryId)
      ) {
        throw new Error('Only a home or rental property can link a mortgage')
      }
    }
    if (item.detail.realEstate != null) {
      assertCanonicalRealEstate(item.detail.realEstate, item)
      if (item.detail.realEstate.schemaVersion === 2) {
        item.valueSource = resolveModelValueSource({
          hasModel: true,
          valueSource: item.valueSource,
        })
      }
    }
    if (item.detail.cash != null) assertCanonicalCash(item.detail.cash, item)
    item.valueSource = resolveModelValueSource({
      hasModel: financialItemHasControllingModel('assets', item),
      valueSource: item.valueSource,
    })
    if (
      item.valueSource !== 'manual' &&
      !(item.valueSource === 'model' && financialItemHasControllingModel('assets', item))
    ) {
      throw new Error('A canonical asset is required')
    }
    return cleanItem({
      ...item,
      categoryId: category,
    })
  }

  if (section === 'liabilities') {
    assertCanonicalText(item.subcategoryId, 'A valid liability subcategory is required')
    assertCanonicalText(item.itemName, 'A liability name is required')
    assertCanonicalTextField(item.notes, 'Canonical liability notes are required')
    assertNonNegativeMoney(item.balance, 'A non-negative balance is required')
    if (item.categoryId === 'mortgage' && item.detail != null) {
      if (!isPlainObject(item.detail) || Object.keys(item.detail).some((key) => key !== 'mortgage')) {
        throw new Error('A canonical mortgage detail is required')
      }
      assertCanonicalMortgage(item.detail.mortgage, item.balance)
    }
    item.valueSource = resolveModelValueSource({
      hasModel: financialItemHasControllingModel('liabilities', item),
      valueSource: item.valueSource,
    })
    if (item.valueAsOfDate != null && !isCanonicalDate(item.valueAsOfDate)) {
      throw new Error('A valid liability value date is required')
    }
    if (
      item.valueAsOfKind != null &&
      !['observed', 'model_snapshot'].includes(item.valueAsOfKind)
    ) {
      throw new Error('A valid liability value kind is required')
    }
    if ((item.valueAsOfDate == null) !== (item.valueAsOfKind == null)) {
      throw new Error('Liability value metadata must be complete')
    }
    return cleanItem({ ...item, categoryId: category })
  }

  if (section === 'income') {
    assertCanonicalText(item.subcategoryId, 'A valid income subcategory is required')
    assertCanonicalText(item.itemName, 'An income item name is required')
    assertCanonicalTextField(item.notes, 'Canonical income notes are required')
    assertCanonicalIncomeCalculation(item.calculation)
    if (item.entryMode != null && !['simple', 'detailed'].includes(item.entryMode)) {
      throw new Error('A valid income entry mode is required')
    }
    if (item.portfolioAssetId != null) {
      if (category !== 'investments' || item.subcategoryId !== 'dividends') {
        throw new Error('Only dividend income can link to an investment portfolio')
      }
      assertCanonicalText(item.portfolioAssetId, 'A valid linked portfolio is required')
    }
    const isDividendIncome = category === 'investments' && item.subcategoryId === 'dividends'
    const disposablePercentage = isDividendIncome ? item.disposablePercentage ?? 100 : 100
    assertPercentage(disposablePercentage, 'A valid available-income percentage is required')
    return cleanItem({ ...item, categoryId: category, disposablePercentage })
  }

  return canonicalExpense(item, category)
}

/**
 * Validates canonical mortgage and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalMortgage(mortgage, currentBalance) {
  if (!isPlainObject(mortgage) || mortgage.schemaVersion !== 2) {
    throw new Error('A canonical mortgage model is required')
  }
  assertNonNegativeMoney(mortgage.originalPrincipal, 'A valid original principal is required')
  assertNonNegativeMoney(mortgage.monthlyPayment, 'A valid monthly payment is required')
  if (mortgage.monthlyPayment <= 0) throw new Error('A valid monthly payment is required')
  if (
    typeof mortgage.annualInterestRate !== 'number' ||
    !Number.isFinite(mortgage.annualInterestRate) ||
    mortgage.annualInterestRate < 0 ||
    mortgage.annualInterestRate > 100
  ) {
    throw new Error('A valid annual interest rate is required')
  }
  if (
    !Number.isInteger(mortgage.termMonths) ||
    mortgage.termMonths <= 0 ||
    mortgage.termMonths > 1_200
  ) {
    throw new Error('A valid mortgage term is required')
  }
  if (!isCanonicalDate(mortgage.startDate)) {
    throw new Error('A valid mortgage start date is required')
  }
  if (mortgage.amortizationType !== 'french' || mortgage.fixedRate !== true) {
    throw new Error('Only fixed-rate French amortization is supported')
  }
  if (!isPlainObject(mortgage.balanceAnchor)) {
    throw new Error('A valid mortgage balance anchor is required')
  }
  assertNonNegativeMoney(
    mortgage.balanceAnchor.amount,
    'A valid mortgage balance anchor is required',
  )
  if (
    !isCanonicalDate(mortgage.balanceAnchor.date) ||
    mortgage.balanceAnchor.date < mortgage.startDate ||
    mortgage.balanceAnchor.amount > mortgage.originalPrincipal
  ) {
    throw new Error('A valid mortgage balance anchor is required')
  }
  if (currentBalance > mortgage.originalPrincipal) {
    throw new Error('The current balance cannot exceed the original principal')
  }
  if (currentBalance > 0) {
    try {
      calculateFrenchMortgagePaymentStep({
        balance: currentBalance,
        annualInterestRate: mortgage.annualInterestRate,
        monthlyPayment: mortgage.monthlyPayment,
      })
    } catch (error) {
      if (
        error instanceof RangeError &&
        error.message === 'The monthly payment does not cover the accrued interest'
      ) {
        throw new Error('The monthly payment must cover the accrued interest', { cause: error })
      }
      throw error
    }
  }
}

/**
 * Validates canonical real estate and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalRealEstate(realEstate, asset) {
  const commonValid =
    isPlainObject(realEstate) &&
    [1, 2].includes(realEstate.schemaVersion) &&
    asset.categoryId === 'real_estate' &&
    typeof realEstate.annualAppreciationRate === 'number' &&
    Number.isFinite(realEstate.annualAppreciationRate) &&
    realEstate.annualAppreciationRate >= -100 &&
    realEstate.annualAppreciationRate <= 100
  if (!commonValid) {
    throw new Error('A canonical real estate model is required')
  }
  if (realEstate.schemaVersion === 2) {
    assertNonNegativeMoney(realEstate.purchasePrice, 'A valid purchase price is required')
    if (!isCanonicalDate(realEstate.purchaseDate)) {
      throw new Error('A valid purchase date is required')
    }
    calculateAnniversaryRealEstateValuation(realEstate, madridToday())
  }
}

/** Validates the optional prospective return model attached to a Cash asset. */
function assertCanonicalCash(cash, asset) {
  if (
    !isPlainObject(cash) ||
    cash.schemaVersion !== 1 ||
    asset.categoryId !== 'cash' ||
    typeof cash.annualReturnPercent !== 'number' ||
    normalizeAnnualReturnPercent(cash.annualReturnPercent) == null
  ) {
    throw new Error('A canonical Cash model is required')
  }
}

/**
 * Returns today’s canonical date in the Europe/Madrid time zone.
 */
function madridToday() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Europe/Madrid',
    })
      .formatToParts(new Date())
      .map(({ type, value }) => [type, value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/**
 * Returns canonical expense derived from the supplied input.
 */
function canonicalExpense(item, category) {
  const subcategory = getExpenseSubcategory(item.subcategoryId)
  if (!subcategory || subcategory.categoryId !== category) throw new Error('A valid expense subcategory is required')
  assertCanonicalText(item.categoryId, 'A valid expense category is required')
  assertCanonicalText(item.subcategoryId, 'A valid expense subcategory is required')
  assertCanonicalText(item.itemName, 'An item name is required')
  assertCanonicalTextField(item.notes, 'Canonical expense notes are required')
  assertNonNegativeMoney(item.estimate?.amount, 'A valid expense estimate is required')
  const frequency = item.estimate?.frequency
  if (!['monthly', 'every_two_months', 'quarterly', 'yearly', 'irregular'].includes(frequency)) {
    throw new Error('A valid expense estimate is required')
  }
  const frequenciesWithStartMonth = ['every_two_months', 'quarterly', 'yearly']
  if (
    item.estimate?.startMonth != null &&
    (!frequenciesWithStartMonth.includes(frequency) || !MONTHS.includes(item.estimate.startMonth))
  ) {
    throw new Error('A valid expense payment month is required')
  }
  if (!['fixed', 'variable'].includes(item.variability)) {
    throw new Error('Valid expense behavior is required')
  }
  if (!['recurring', 'occasional'].includes(item.recurrence)) {
    throw new Error('Valid expense behavior is required')
  }
  if (item.necessity != null && !['essential', 'lifestyle'].includes(item.necessity)) {
    throw new Error('A valid expense necessity is required')
  }
  if (!['simple', 'detailed'].includes(item.entryMode)) {
    throw new Error('A valid expense entry mode is required')
  }
  if (!['known', 'unknown'].includes(item.estimateStatus)) {
    throw new Error('A valid expense estimate status is required')
  }
  if (item.archived != null && item.archived !== true) {
    throw new Error('A valid expense archive state is required')
  }
  if (item.isRemainingEstimate != null && item.isRemainingEstimate !== true) {
    throw new Error('A valid remaining estimate state is required')
  }
  if (item.archived === true) {
    if (item.estimate.amount !== 0 || Object.values(item.monthlyAmounts || {}).some(Number)) {
      throw new Error('An archived expense must have a zero estimate')
    }
  }
  if (item.isRemainingEstimate === true && item.entryMode !== 'detailed') {
    throw new Error('A remaining estimate must be detailed')
  }
  if (item.isRemainingEstimate === true && item.subcategoryId !== (category === 'other' ? 'other' : `${category}_other`)) {
    throw new Error('A remaining estimate must belong to Other')
  }
  if (item.estimateStatus === 'unknown' && (item.estimate.amount !== 0 || Object.values(item.monthlyAmounts || {}).some(Number))) {
    throw new Error('An unknown estimate must have zero amounts')
  }
  if (item.liabilityId != null) {
    assertCanonicalText(item.liabilityId, 'A valid linked mortgage is required')
    if (item.subcategoryId !== 'mortgage_rent') {
      throw new Error('Only a mortgage expense can link a mortgage')
    }
  }
  assertCanonicalMonthlyAmounts(item.monthlyAmounts)
  return cleanItem({
    ...item,
    categoryId: category,
  })
}

/**
 * Validates canonical income calculation and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalIncomeCalculation(calculation) {
  if (calculation?.mode === 'annual_salary') {
    assertNonNegativeMoney(calculation.annualAmount, 'A valid income calculation is required')
    if (!Number.isInteger(calculation.paymentsPerYear) || calculation.paymentsPerYear <= 0) {
      throw new Error('A valid income calculation is required')
    }
    return
  }
  if (calculation?.mode === 'monthly_schedule') {
    assertNonNegativeMoney(calculation.monthlyAmount, 'A valid income calculation is required')
    if (!isPlainObject(calculation.extrasByMonth)) {
      throw new Error('A valid income calculation is required')
    }
    for (const [month, value] of Object.entries(calculation.extrasByMonth)) {
      if (!MONTHS.includes(month)) throw new Error('A valid income calculation is required')
      assertNonNegativeMoney(value, 'A valid income calculation is required')
    }
    return
  }
  assertNonNegativeMoney(calculation?.amount, 'A valid income calculation is required')
  if (calculation.mode === 'one_time') {
    if (!MONTHS.includes(calculation.month)) throw new Error('A valid income calculation is required')
    return
  }
  if (
    calculation.mode !== 'recurring' ||
    !['monthly', 'quarterly', 'yearly'].includes(calculation.frequency)
  ) {
    throw new Error('A valid income calculation is required')
  }
}

/**
 * Validates unique portfolio income link and throws a descriptive error when its contract is not satisfied.
 */
function assertUniquePortfolioIncomeLink(items, candidate, candidateId = null) {
  if (!candidate?.portfolioAssetId) return
  if (
    items.some(
      (item) => item.id !== candidateId && item.portfolioAssetId === candidate.portfolioAssetId,
    )
  ) {
    throw new Error('This portfolio is already linked to another dividend income source')
  }
}

/**
 * Validates linked mortgage and throws a descriptive error when its contract is not satisfied.
 */
function assertLinkedMortgage(section, items, candidate, candidateId, liabilities) {
  const linkField = section === 'assets' ? 'mortgageLiabilityId' : 'liabilityId'
  if (!['assets', 'expenses'].includes(section) || !candidate?.[linkField]) return

  const mortgage = liabilities.find(({ id }) => id === candidate[linkField])
  if (!mortgage || mortgage.categoryId !== 'mortgage') {
    throw new Error('The linked mortgage does not exist')
  }
  if (items.some((item) => item.id !== candidateId && item[linkField] === candidate[linkField])) {
    throw new Error(
      section === 'assets' ?
        'This mortgage is already linked to another property' :
        'This mortgage is already linked to another expense',
    )
  }
}

/**
 * Validates mortgage managed relationship and throws a descriptive error when its contract is not satisfied.
 */
function assertMortgageManagedRelationship(section, previous, candidate) {
  const linkField = section === 'assets' ? 'mortgageLiabilityId' : 'liabilityId'
  if (!['assets', 'expenses'].includes(section)) return
  if (!previous && candidate?.[linkField] != null) {
    throw new Error('Mortgage relationships must be managed from the mortgage model')
  }
  // Missing and explicit null both represent an unlinked optional relationship.
  if (previous && (previous[linkField] ?? null) !== (candidate?.[linkField] ?? null)) {
    throw new Error('Mortgage relationships must be managed from the mortgage model')
  }
}

/**
 * Synchronizes mortgage asset relation with related persisted data.
 */
function syncMortgageAssetRelation(
  transaction,
  snapshot,
  mortgageId,
  userId,
  relationProvided,
  selectedAssetId,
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
    if (
      asset.categoryId !== 'real_estate' ||
      !['primary_home', 'rental_property'].includes(asset.subcategoryId)
    ) {
      throw new Error('Only a home or rental property can be linked to a mortgage')
    }
    if (asset.mortgageLiabilityId && asset.mortgageLiabilityId !== mortgageId) {
      throw new Error('This property is already linked to another mortgage')
    }
  }

  for (const previous of linked) {
    if (previous.id === selected?.id) continue
    transaction.update(previous.ref, {
      mortgageLiabilityId: null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
  if (selected && selected.data()?.mortgageLiabilityId !== mortgageId) {
    transaction.update(selected.ref, {
      mortgageLiabilityId: mortgageId,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
}

/**
 * Synchronizes expense candidate with its current source of truth.
 */
function synchronizeExpenseCandidate(section, candidate, liabilities) {
  if (section !== 'expenses' || !candidate?.liabilityId) return
  assertMortgageExpenseEligibility(candidate)
  const mortgage = liabilities.find(({ id }) => id === candidate.liabilityId)
  if (
    resolveModelValueSource({
      hasModel: Boolean(mortgage?.detail?.mortgage?.schemaVersion === 2),
      valueSource: mortgage?.valueSource,
    }) !== 'model'
  ) {
    return
  }
  const payment = mortgage?.detail?.mortgage?.monthlyPayment
  if (!Number.isFinite(payment)) return
  const amount = payment
  candidate.estimate = { amount, frequency: 'monthly' }
  candidate.monthlyAmounts = Object.fromEntries(MONTHS.map((month) => [month, amount]))
  candidate.variability = 'fixed'
  candidate.recurrence = 'recurring'
}

/**
 * Synchronizes mortgage expense relation with related persisted data.
 */
function syncMortgageExpenseRelation(
  transaction,
  snapshot,
  mortgage,
  mortgageId,
  userId,
  relationProvided,
  selectedExpenseId,
  modelControlsExpense = true,
) {
  const linked = (snapshot?.docs || []).filter(
    (document) => document.data()?.liabilityId === mortgageId,
  )
  if (linked.length > 1) throw new Error('This mortgage is linked to multiple expenses')

  const selected = relationProvided ?
    (snapshot?.docs || []).find((document) => document.id === selectedExpenseId) || null :
    linked[0] || null
  if (selectedExpenseId && !selected) throw new Error('The linked mortgage expense does not exist')
  if (selected) {
    const expense = selected.data()
    assertMortgageExpenseEligibility(expense)
    if (expense.categoryId !== 'housing' || expense.subcategoryId !== 'mortgage_rent') {
      throw new Error('Only a mortgage expense can be linked to a mortgage')
    }
    if (expense.liabilityId && expense.liabilityId !== mortgageId) {
      throw new Error('This expense is already linked to another mortgage')
    }
    if (!mortgage.detail?.mortgage) {
      throw new Error('Set up the mortgage model before linking an expense')
    }
  }
  if (!selected && !linked.length) return null

  const nextExpenses = documents(snapshot)
  for (const previous of linked) {
    if (previous.id === selected?.id) continue
    const updated = {
      ...previous.data(),
      liabilityId: null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    }
    transaction.set(previous.ref, updated)
    replaceDocument(nextExpenses, previous.id, updated)
  }

  if (!selected) return nextExpenses

  if (!modelControlsExpense) return nextExpenses
  const amount = mortgage.detail.mortgage.monthlyPayment
  const monthlyAmounts = Object.fromEntries(MONTHS.map((month) => [month, amount]))
  const updated = {
    ...selected.data(),
    liabilityId: mortgageId,
    estimate: { amount, frequency: 'monthly' },
    monthlyAmounts,
    variability: 'fixed',
    recurrence: 'recurring',
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: userId,
  }
  transaction.set(selected.ref, updated)
  replaceDocument(nextExpenses, selected.id, updated)

  return nextExpenses
}

/**
 * Returns a document array with one item replaced.
 */
function replaceDocument(items, itemId, data) {
  const index = items.findIndex(({ id }) => id === itemId)
  if (index >= 0) items[index] = { id: itemId, ...data }
}

/**
 * Returns the document reference appropriate for create, update, or delete.
 */
function resolveItemReference(itemsReference, operation, itemId) {
  if (operation === 'deleteCategory') return null
  if (operation === 'create') {
    return itemsReference.doc()
  }
  assertText(itemId, 'A model item is required')
  return itemsReference.doc(itemId)
}

/**
 * Adds creation or update audit metadata to a model item.
 */
function withAuditFields(item, userId, creating) {
  return {
    ...item,
    ...(creating ? { createdAt: FieldValue.serverTimestamp(), createdBy: userId } : {}),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: userId,
  }
}

/**
 * Removes tracking preferences from the relevant persisted structures.
 */
function removeTrackingPreferences(transaction, reference, subcategoryIds, userId) {
  if (!subcategoryIds.length) return
  transaction.set(
    reference,
    {
      enabledSubcategories: FieldValue.arrayRemove(...subcategoryIds),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    },
    { merge: true },
  )
}

/**
 * Removes links for portfolio income while preserving related documents.
 */
function unlinkPortfolioIncome(transaction, snapshot, assetIds, userId) {
  for (const document of snapshot?.docs || []) {
    if (!assetIds.has(document.data()?.portfolioAssetId)) continue
    transaction.update(document.ref, {
      portfolioAssetId: null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
  }
}

/**
 * Removes links for mortgage relations while preserving related documents.
 */
function unlinkMortgageRelations(transaction, assetsSnapshot, expensesSnapshot, mortgageIds, userId) {
  for (const document of assetsSnapshot?.docs || []) {
    if (!mortgageIds.has(document.data()?.mortgageLiabilityId)) continue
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
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    }
    transaction.set(document.ref, updated)
    replaceDocument(nextExpenses, document.id, updated)
    expensesChanged = true
  }
  return expensesChanged ? nextExpenses : null
}

/**
 * Validates delete category write limit and throws a descriptive error when its contract is not satisfied.
 */
function assertDeleteCategoryWriteLimit(
  section,
  categoryItems,
  linkedIncomeSnapshot,
  itemIds,
  linkedAssetsSnapshot,
  linkedExpensesSnapshot,
) {
  const linkedIncomeWrites = (linkedIncomeSnapshot?.docs || []).filter((document) =>
    itemIds.has(document.data()?.portfolioAssetId),
  ).length
  const trackingConfigWrites = section === 'expenses' && categoryItems.length ? 1 : 0
  const linkedMortgageWrites =
    section === 'liabilities' ?
      (linkedAssetsSnapshot?.docs || []).filter((document) =>
          itemIds.has(document.data()?.mortgageLiabilityId),
        ).length +
        (linkedExpensesSnapshot?.docs || []).filter((document) =>
          itemIds.has(document.data()?.liabilityId),
        ).length :
      0
  const totalWrites =
    categoryItems.length + linkedIncomeWrites + linkedMortgageWrites + trackingConfigWrites + 2

  if (totalWrites > MAX_TRANSACTION_WRITES) {
    throw new Error('This category has too many related items to delete at once')
  }
}

/**
 * Builds the client-visible representation of a persisted item.
 */
function clientItem(id, item) {
  return { ...item, id, createdAt: null, updatedAt: null }
}

/**
 * Removes non-persistable fields from item.
 */
function cleanItem(item) {
  const clean = { ...item }
  delete clean.id
  delete clean.createdAt
  delete clean.createdBy
  delete clean.updatedAt
  delete clean.updatedBy
  return clean
}

/**
 * Validates canonical ownership and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalOwnership(ownership) {
  const shares = ownership?.shares || []
  const uniqueMembers = new Set(shares.map((share) => share.memberId))
  const total = shares.reduce((sum, share) => sum + share.percentage, 0)
  if (
    !shares.length ||
    uniqueMembers.size !== shares.length ||
    shares.some(
      (share) =>
        typeof share.memberId !== 'string' ||
        !share.memberId ||
        share.memberId !== share.memberId.trim() ||
        !Number.isFinite(share.percentage) ||
        share.percentage < 0 ||
        share.percentage > 100,
    ) ||
    Math.abs(total - 100) >= 0.001
  ) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
  const expectedMode = shares.length > 1 ? 'shared' : 'single'
  if (ownership.mode !== expectedMode) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}

/**
 * Validates ownership members and throws a descriptive error when its contract is not satisfied.
 */
function assertOwnershipMembers(ownership, memberIds = []) {
  const allowed = new Set(memberIds)
  if (ownership.shares.some((share) => !allowed.has(share.memberId))) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}

/**
 * Validates canonical monthly amounts and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalMonthlyAmounts(amounts) {
  if (!isPlainObject(amounts)) throw new Error('Canonical monthly expense amounts are required')
  for (const month of MONTHS) {
    assertNonNegativeMoney(amounts[month], 'Canonical monthly expense amounts are required')
  }
}

/**
 * Validates workspace access and throws a descriptive error when its contract is not satisfied.
 */
function assertWorkspaceAccess(snapshot, userId) {
  const workspace = snapshot.data()
  if (!snapshot.exists || workspace?.deletionPendingAt || !workspace?.memberIds?.includes(userId)) {
    throw new Error('Workspace membership is required')
  }
  return workspace
}

/** Keeps premium model authorization inside the transaction that applies the mutation. */
function assertAdvancedModelAccess(workspace, { previous = null, item, relations }) {
  if (workspaceEntitlementIsPro(workspace.entitlement)) return
  const hasAdvancedDetail = financialItemHasAdvancedDetail(item)
  if (!previous) {
    if (!hasAdvancedDetail && relations == null) return
    throw new Error('Your plan does not allow this workspace operation')
  }
  const previousHasAdvancedDetail = financialItemHasAdvancedDetail(previous)
  if (!previousHasAdvancedDetail) {
    if (!hasAdvancedDetail && relations == null) return
    throw new Error('Your plan does not allow this workspace operation')
  }
  const previousSection = previous?.categoryId === 'mortgage' ? 'liabilities' : 'assets'
  const previousHasModel = financialItemHasControllingModel(previousSection, previous)
  const preservesAdvancedDetail = previous && sameJson(previous.detail, item?.detail)
  const previousSource = resolveModelValueSource({
    hasModel: previousHasModel,
    valueSource: previous?.valueSource,
  })
  const sourceUnchanged = item?.valueSource === previousSource
  let controlledValueUnchanged
  if (previousSection === 'liabilities') {
    controlledValueUnchanged = Number(item?.balance) === Number(previous?.balance)
  } else {
    controlledValueUnchanged = Number(item?.currentValue) === Number(previous?.currentValue)
  }
  const permittedBasicEdit =
    !previousHasModel ||
    (previousSource === 'manual' && item?.valueSource === 'manual') ||
    (sourceUnchanged && controlledValueUnchanged)
  if (relations == null && preservesAdvancedDetail && permittedBasicEdit) return
  throw new Error('Your plan does not allow this workspace operation')
}

function assertAdvancedModelDeletionAccess(workspace, items) {
  if (workspaceEntitlementIsPro(workspace.entitlement)) return
  if (items.some(financialItemHasAdvancedDetail)) {
    throw new Error('Your plan does not allow deleting preserved Pro model data')
  }
}

function latestMortgageBalanceDate(item) {
  if (isCanonicalDate(item?.valueAsOfDate)) return item.valueAsOfDate
  const anchor = item?.detail?.mortgage?.balanceAnchor
  if (isCanonicalDate(anchor?.date) && Number(item?.balance) === Number(anchor?.amount)) {
    return anchor.date
  }
  throw new Error('Update the manual mortgage balance before resuming its model')
}

function sameJson(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

/**
 * Validates category enabled and throws a descriptive error when its contract is not satisfied.
 */
function assertCategoryEnabled(config, categoryId, section) {
  if (!config.categories?.[categoryId]?.enabled) {
    throw new Error(`${capitalize(section.slice(0, -1))} category is not enabled`)
  }
}

/**
 * Converts a Firestore snapshot into plain documents that include their IDs.
 */
function documents(snapshot) {
  return (snapshot?.docs || []).map((document) => ({ id: document.id, ...document.data() }))
}

function assertExpenseItemsUnreferenced(items, trackingSnapshot) {
  const itemIds = new Set(items.map(({ id }) => id))
  const referenced = documents(trackingSnapshot).some((month) =>
    (month.entries || []).some(({ itemId }) => itemIds.has(itemId)) ||
    Object.keys(month.reconciliation || {}).some((itemId) => itemIds.has(itemId)),
  )
  if (referenced) throw new Error('Archive this expense because it has tracking history')
}

function assertMortgageExpenseEligibility(expense) {
  if (expense.entryMode !== 'detailed' || expense.archived === true || expense.isRemainingEstimate === true) {
    throw new Error('A mortgage-controlled expense must be an active detailed item')
  }
}

/**
 * Validates non negative money and throws a descriptive error when its contract is not satisfied.
 */
function assertNonNegativeMoney(value, message) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    roundMoneyOrZero(value) !== value
  ) {
    throw new Error(message)
  }
}

/**
 * Validates percentage and throws a descriptive error when its contract is not satisfied.
 */
function assertPercentage(value, message) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(message)
  }
}

/**
 * Validates canonical text and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalText(value, message) {
  assertText(value, message)
  if (typeof value !== 'string' || value !== value.trim()) throw new Error(message)
}

/**
 * Validates canonical text field and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalTextField(value, message) {
  if (typeof value !== 'string' || value !== value.trim()) throw new Error(message)
}

/**
 * Reports whether a relationship ID is absent or canonical.
 */
function isOptionalCanonicalId(value) {
  return (
    value == null ||
    (typeof value === 'string' && Boolean(value.trim()) && value === value.trim())
  )
}

/**
 * Reports whether a value is a non-array object.
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Returns text with its first character capitalized for human-readable validation messages.
 */
function capitalize(value) {
  return `${value[0]?.toUpperCase() || ''}${value.slice(1)}`
}

/**
 * Validates text and throws a descriptive error when its contract is not satisfied.
 */
function assertText(value, message) {
  if (!String(value || '').trim()) throw new Error(message)
}

export { financialModelMutationInput, mutateFinancialModel }

/** Planning uses the same canonical model and projection boundary as ordinary edits. */
async function mutateExpensePlanning(firestore, { workspaceId, userId, operation, itemId, planning }) {
  const year = currentYear()
  const month = currentMonth()
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const configRef = workspaceRef.collection('modelConfig').doc('expenses')
  const itemsRef = workspaceRef.collection('modelExpenses')
  const yearRef = workspaceRef.collection('financialYears').doc(String(year))
  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, configSnapshot, itemsSnapshot, yearSnapshot, trackingSnapshot, liabilitiesSnapshot] = await Promise.all([
      transaction.get(workspaceRef), transaction.get(configRef), transaction.get(itemsRef), transaction.get(yearRef),
      transaction.get(workspaceRef.collection('expenseTracking').where(FieldPath.documentId(), '>=', `${year}-01`).where(FieldPath.documentId(), '<=', `${year}-12`)),
      transaction.get(workspaceRef.collection('modelLiabilities')),
    ])
    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)
    if (!yearSnapshot.exists || !yearSnapshot.data()?.months) throw new Error('The current financial year must exist before changing the financial model')
    const config = { ...(configSnapshot.data() || {}), categories: { ...(configSnapshot.data()?.categories || {}) } }
    const items = documents(itemsSnapshot)
    const liabilities = documents(liabilitiesSnapshot)
    let nextItems = [...items]
    const writes = []
    let preview = null
    let configChanged = false
    if (['setupExpenses', 'addExpenseCategory'].includes(operation)) {
      if (operation === 'setupExpenses' && (config.setupCompleted || items.length)) throw new Error('Expenses have already been configured')
      if (operation === 'addExpenseCategory' && !config.setupCompleted) throw new Error('Complete expense onboarding first')
      const estimates = planning?.estimates
      if (!Array.isArray(estimates) || !estimates.length || estimates.length > 11 || new Set(estimates.map((entry) => entry.categoryId)).size !== estimates.length) {
        throw new Error('Add at least one monthly estimate; zero is valid')
      }
      for (const entry of estimates) {
        const category = getExpenseCategory(entry.categoryId)
        if (!category || entry.amount === '' || entry.amount == null) throw new Error('A category and monthly estimate are required')
        assertNonNegativeMoney(entry.amount, 'A valid monthly estimate is required')
        if (items.some((candidate) => candidate.categoryId === category.id) || config.categories[category.id]?.enabled) throw new Error('This category already exists')
        const estimate = { amount: entry.amount, frequency: 'monthly' }
        const expense = validatedCanonicalItem('expenses', {
          categoryId: category.id, subcategoryId: category.id === 'other' ? 'other' : `${category.id}_other`,
          itemName: entry.itemName, notes: '', estimate, monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
          variability: 'variable', recurrence: 'recurring', necessity: null,
          ownership: createEqualMemberOwnership(workspace.memberIds), entryMode: 'simple', estimateStatus: 'known', liabilityId: null,
        })
        const ref = itemsRef.doc()
        const data = withAuditFields(expense, userId, true)
        nextItems.push({ id: ref.id, ...data })
        writes.push({ ref, data })
        config.categories[category.id] = { enabled: true }
      }
      config.setupCompleted = true
      config.schemaVersion = 1
      configChanged = true
    } else {
      if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
      const source = items.find((candidate) => candidate.id === itemId)
      if (!source) throw new Error('Expense not found')
      if (source.liabilityId) throw new Error('Manage this expense from its linked mortgage')
      let updated = cleanItem(source)
      if (operation === 'breakdownExpense') {
        assertCategoryEnabled(config, source.categoryId, 'expenses')
        if (source.archived || (source.entryMode !== 'simple' && !source.isRemainingEstimate)) throw new Error('Breakdown requires a category or remaining estimate')
        const state = expensePlanningPreviewState(items.filter((candidate) => candidate.categoryId === source.categoryId), config)
        if (!sameExpensePreview(planning?.expected, state)) throw new Error('stale-preview')
        if (!Array.isArray(planning?.items) || !planning.items.length || planning.items.length > 100) throw new Error('Add at least one known expense')
        const knownItems = planning.items.map((entry) => {
          const candidate = validatedCanonicalItem('expenses', { ...cleanItem(source), ...entry,
            categoryId: source.categoryId, entryMode: 'detailed', estimateStatus: 'known',
            archived: undefined, isRemainingEstimate: undefined, liabilityId: null,
          })
          delete candidate.archived
          delete candidate.isRemainingEstimate
          assertOwnershipMembers(candidate.ownership, workspace.memberIds)
          return candidate
        })
        preview = calculateExpenseBreakdown(source, knownItems)
        // Keep the original estimate frequency and exact residual calendar, never redistribute it.
        updated = { ...updated, entryMode: 'detailed', isRemainingEstimate: true,
          subcategoryId: source.categoryId === 'other' ? 'other' : `${source.categoryId}_other`,
          monthlyAmounts: preview.remaining,
          estimate: preview.remainingEstimate,
        }
        for (const expense of knownItems) {
          const ref = itemsRef.doc()
          const data = withAuditFields(expense, userId, true)
          nextItems.push({ id: ref.id, ...data })
          writes.push({ ref, data })
        }
      } else {
        if (operation === 'restoreExpense' && !source.archived) throw new Error('This expense is not archived')
        updated.estimate = { ...source.estimate, amount: 0 }
        updated.monthlyAmounts = Object.fromEntries(MONTHS.map((name) => [name, 0]))
        if (operation === 'archiveExpense') updated.archived = true
        else delete updated.archived
      }
      updated = validatedCanonicalItem('expenses', updated)
      const data = { ...source, ...withAuditFields(updated, userId, false) }
      delete data.id
      if (!updated.archived) delete data.archived
      nextItems = nextItems.map((candidate) => candidate.id === itemId ? { id: itemId, ...data } : candidate)
      writes.push({ ref: itemsRef.doc(itemId), data })
    }
    const financialYear = updateFinancialYearProjection(yearSnapshot.data(), {
      year, config: { expenses: config }, expenses: nextItems, liabilities,
      sections: ['expenses'], expenseFromMonth: month,
      trackingMonths: Object.fromEntries(documents(trackingSnapshot).map((tracking) => [tracking.id, tracking])),
      workspaceEntitlement: workspace.entitlement,
    })
    writes.forEach(({ ref, data }) => transaction.set(ref, data))
    if (configChanged) transaction.set(configRef, { ...config, updatedAt: FieldValue.serverTimestamp(), updatedBy: userId })
    transaction.set(yearRef, { ...financialYear, status: 'active', generatedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
    return { year, config, expenses: nextItems.map((expense) => clientItem(expense.id, expense)), preview }
  })
}
