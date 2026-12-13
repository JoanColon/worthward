/**
 * Owns atomic mutations of editable financial-model documents. It validates canonical shapes and relationships, updates Firestore transactionally, and keeps the current financial-year projection consistent.
 */
import { FieldPath, FieldValue } from 'firebase-admin/firestore'
import {
  breakdownBlockReason,
  categoryPreviewState,
  categoryStructureViolations,
  itemStructureViolation,
  samePreviewState,
} from '../../shared/core/breakdown.js'
import { expenseStructureViolation } from '../../shared/expenses/contract.js'
import { isExpenseTrackingEligible } from '../../shared/expenses/tracker-ux.js'
import {
  classifiedExpense,
  defaultExpenseNecessity,
  getExpenseCategory,
  getExpenseSubcategory,
  unclassifiedSubcategoryId,
} from '../../shared/expenses/categories.js'
import {
  EXPENSE_FREQUENCIES,
  EXPENSE_NECESSITIES,
  EXPENSE_RECURRENCES,
  EXPENSE_START_MONTH_FREQUENCIES,
  EXPENSE_VARIABILITIES,
  buildMonthlyExpenseSchedule,
} from '../../shared/expenses/calculations.js'
import { calculateIncomeBreakdown } from '../../shared/income/breakdown.js'
import { calculatePositionBreakdown } from '../../shared/positions/breakdown.js'
import { buildSimplePositionItem } from '../../shared/positions/simple-estimate.js'
import { buildSimpleIncomeItem } from '../../shared/income/simple-estimate.js'
import { linkedDividendCalculation, normalizeIncomeCalculationModel } from '../../shared/income/calculations.js'
import { createEqualMemberOwnership } from '../../shared/core/ownership.js'
import {
  calculateExpenseBreakdown,
  isEmptyUnclassified,
} from '../../shared/expenses/planning.js'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { calculatePositionsAt } from '../../shared/positions/position-calculations.js'
import { calculateAnniversaryRealEstateValuation } from '../../shared/assets/real-estate.js'
import { normalizeAnnualReturnPercent } from '../../shared/core/rates.js'
import { roundMoneyOrZero } from '../../shared/core/money.js'
import { calculateFrenchMortgagePaymentStep } from '../../shared/liabilities/mortgage.js'
import { dateInFinancialTimeZone, isCanonicalDate } from '../../shared/core/dates.js'
import { workspaceEntitlementIsPro } from '../../shared/billing/entitlements.js'
import {
  isDividendIncome,
  isMortgageControllableExpense,
  isMortgageEligibleProperty,
  isPortfolioAsset,
  isPropertyAsset,
  isRentalIncome,
  mortgageAutomationEffective,
  mortgageSuppliesPayment,
  portfolioSuppliesDividends,
} from '../../shared/financial-links/index.js'
import {
  financialItemHasAdvancedDetail,
  financialItemHasControllingModel,
  canonicalModelValueSource,
  resolveModelValueSource,
} from '../../shared/billing/model-management.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { readOpenMonthSources } from '../financial-years/service.js'
import { FINANCIAL_YEAR_SIZE_MESSAGE, domainError } from '../callable-errors.js'
import { financialYearGrowthExceedsLimit } from '../../shared/positions/year-size.js'

const ALL_SECTIONS = ['assets', 'liabilities', 'income', 'expenses']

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

// Category configuration of positions and income. The values are financial data, so they only change
// through this callable, in the same transaction as the open month.
const CATEGORY_OPERATIONS = ['setPositionCategories']
const POSITION_CATEGORY_IDS = {
  assets: ['real_estate', 'investment', 'cash', 'business', 'vehicle_valuable', 'other'],
  liabilities: ['mortgage', 'car_loan', 'student_loan', 'personal_loan', 'credit_card_debt', 'other_debt'],
  income: ['employment', 'business', 'rental', 'investments', 'pensions_benefits', 'other'],
}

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
    categories: data.categories,
    ...(data.planning !== undefined ? { planning: data.planning } : {}),
    ...(data.breakdown !== undefined ? { breakdown: data.breakdown } : {}),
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
    breakdown = null,
    categories = null,
  },
) {
  assertText(workspaceId, 'A workspace is required')
  assertMutableWorkspaceId(workspaceId)
  assertText(userId, 'Authentication is required')
  const definition = sectionDefinitions[section]
  if (!definition) throw new Error('A valid financial section is required')
  if (!['create', 'update', 'delete', 'deleteCategory', 'setValueSource', 'breakdownItem', 'setupExpenses', 'addExpenseCategory', 'breakdownExpense', 'archiveExpense', 'restoreExpense', 'configureExpenseTracking', 'saveExpenseCategoryConfiguration', ...CATEGORY_OPERATIONS].includes(operation)) {
    throw new Error('A valid model operation is required')
  }
  if (['setupExpenses', 'addExpenseCategory', 'breakdownExpense', 'archiveExpense', 'restoreExpense', 'configureExpenseTracking', 'saveExpenseCategoryConfiguration'].includes(operation)) {
    if (section !== 'expenses') throw new Error('An expense operation is required')
    return mutateExpensePlanning(firestore, { workspaceId, userId, operation, itemId, planning })
  }

  if (CATEGORY_OPERATIONS.includes(operation)) {
    assertCategoryOperationSection(section)
  }
  const today = dateInFinancialTimeZone()
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const workspaceReference = firestore.collection('workspaces').doc(workspaceId)
  const configReference = workspaceReference.collection('modelConfig').doc(section)
  const trackingConfigReference = workspaceReference.collection('modelConfig').doc('expenseTracking')
  const itemsReference = workspaceReference.collection(definition.collection)
  const financialYearReference = workspaceReference.collection('financialYears').doc(String(year))
  const requestedItem =
    operation === 'create' ?
      section === 'expenses' ?
        plannedExpense(validatedCanonicalItem(section, item)) :
        validatedCanonicalItem(section, item) :
      null
  const requestedMortgageId =
    section === 'assets' ?
      requestedItem?.mortgageLiabilityId || item?.mortgageLiabilityId :
      section === 'expenses' ?
        requestedItem?.liabilityId || item?.liabilityId :
        null
  const relationsRequested = relations != null
  if (relationsRequested) assertRelationsRequest(section, operation, relations)
  const relationProvided = (key) => relationsRequested && Object.hasOwn(relations, key)
  const mortgageAssetRelationProvided = section === 'liabilities' && relationProvided('mortgageAssetId')
  const mortgageExpenseRelationProvided =
    section === 'liabilities' && relationProvided('mortgageExpenseId')
  const managementOperation = operation === 'setValueSource'
  const itemReference = resolveItemReference(itemsReference, operation, itemId)

  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, configSnapshot, financialYearSnapshot] = await Promise.all([
      transaction.get(workspaceReference),
      transaction.get(configReference),
      transaction.get(financialYearReference),
    ])
    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)

    const config = {
      ...(configSnapshot.data() || {}),
      categories: { ...(configSnapshot.data()?.categories || {}) },
    }
    const liabilityLinkOperation =
      section === 'liabilities' &&
      (['update', 'delete', 'deleteCategory', 'setValueSource', 'breakdownItem'].includes(operation) ||
        (operation === 'create' && relationsRequested))
    const incomeAssetLinkRequested =
      section === 'income' &&
      ['create', 'update'].includes(operation) &&
      Boolean(item?.portfolioAssetId || item?.propertyAssetId)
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
      liabilityLinkOperation ?
        transaction.get(
            section === 'expenses' && ['delete', 'deleteCategory'].includes(operation) ?
              workspaceReference.collection('expenseTracking') :
              workspaceReference
                .collection('expenseTracking')
                .where(FieldPath.documentId(), '>=', `${year}-01`)
                .where(FieldPath.documentId(), '<=', `${year}-12`),
          ) :
        null,
      section === 'assets' &&
      (['delete', 'deleteCategory', 'breakdownItem'].includes(operation) ||
        (relationsRequested && ['create', 'update'].includes(operation))) ?
        transaction.get(linkedIncomeReference) :
        null,
      section === 'expenses' || requestedMortgageId ?
        transaction.get(linkedLiabilitiesReference) :
        null,
      liabilityLinkOperation || incomeAssetLinkRequested ?
        transaction.get(
            operation === 'delete' ?
              linkedAssetsReference.where('mortgageLiabilityId', '==', itemId) :
              linkedAssetsReference,
          ) :
        null,
      liabilityLinkOperation ?
        transaction.get(
            operation === 'delete' ?
              linkedExpensesReference.where('liabilityId', '==', itemId) :
              linkedExpensesReference,
          ) :
        null,
      liabilityLinkOperation ?
        transaction.get(expensesConfigReference) :
        null,
    ])
    const existingItems = documents(itemsSnapshot)
    const relatedLiabilities = documents(relatedLiabilitiesSnapshot)
    // A missing open month is created from the current model; every read happens before any write.
    const openMonthBase = await openFinancialMonth(transaction, workspaceReference, {
      financialYear: financialYearSnapshot.exists ? financialYearSnapshot.data() : null,
      year,
      month,
      today,
      workspaceEntitlement: workspace.entitlement,
    })
    const existingItem = itemId ? existingItems.find(({ id }) => id === itemId) : null
    let nextItems = existingItems
    let syncedExpenses = null
    let pendingItemData = null
    let response

    if (operation === 'create') {
      const categoryItems = existingItems.filter((candidate) => candidate.categoryId === requestedItem.categoryId)
      if (categoryItems.some((candidate) => candidate.entryMode === 'simple')) {
        throw new Error('Break down the category estimate before adding items')
      }
      if (requestedItem.entryMode === 'simple' && categoryItems.length) {
        throw new Error('A detailed category cannot become a simple estimate')
      }
      if (requestedItem.entryMode === 'simple' && breakdownBlockReason(requestedItem)) {
        throw new Error('A simple estimate cannot be linked or defined by its own model')
      }
      // Expenses create their residuals through their own planning operations.
      if (section !== 'expenses' && (requestedItem.isUnclassified || requestedItem.unclassifiedLevel)) {
        throw new Error('Use the explicit breakdown operation to create a residual')
      }
      assertAdvancedModelAccess(workspace, { item: requestedItem })
      assertCategoryEnabled(config, requestedItem.categoryId, section)
      assertOwnershipMembers(requestedItem.ownership, workspace.memberIds)
      assertUniquePortfolioIncomeLink(existingItems, requestedItem)
      assertLinkedMortgage(section, existingItems, requestedItem, null, relatedLiabilities)
      applyDefaultSyncOnLink(section, requestedItem, null)
      assertIncomeLinkTargets(section, requestedItem, null, documents(linkedAssetsSnapshot), workspace)
      synchronizeDividendCandidate(section, requestedItem, null, documents(linkedAssetsSnapshot))
      synchronizeExpenseCandidate(section, requestedItem, relatedLiabilities, null, workspace)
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
      // The sync decision follows the link before the item is validated: an unlinked item cannot
      // keep a previous `true`, whatever subset of fields the client sent.
      const merged = {
        ...previous,
        ...item,
        categoryId: previousCategoryId,
        subcategoryId: previous.subcategoryId,
      }
      applyDefaultSyncOnLink(section, merged, previous, item)
      const validated = validatedCanonicalItem(section, merged)
      const updated = section === 'expenses' ? plannedExpense(validated, previous) : validated
      if (
        updated.entryMode !== previous.entryMode ||
        Boolean(updated.isUnclassified) !== Boolean(previous.isUnclassified) ||
        (updated.unclassifiedLevel || null) !== (previous.unclassifiedLevel || null)
      ) {
        throw new Error(`Use the explicit breakdown operation to change the structure of ${definition.result}`)
      }
      if (updated.entryMode === 'simple' && breakdownBlockReason(updated)) {
        throw new Error('A simple estimate cannot be linked or defined by its own model')
      }
      assertAdvancedModelAccess(workspace, { previous, item: updated })
      if (
        section === 'liabilities' &&
        previous.categoryId === 'mortgage' &&
        resolveModelValueSource({
          hasModel: financialItemHasControllingModel('liabilities', previous),
          valueSource: previous.valueSource,
        }) === 'manual' &&
        Number(updated.balance) !== Number(previous.balance)
      ) {
        updated.valueAsOfDate = today
        updated.valueAsOfKind = 'observed'
      }
      assertOwnershipMembers(updated.ownership, workspace.memberIds)
      assertUniquePortfolioIncomeLink(existingItems, updated, itemReference.id)
      assertLinkedMortgage(section, existingItems, updated, itemReference.id, relatedLiabilities)
      assertIncomeLinkTargets(section, updated, previous, documents(linkedAssetsSnapshot), workspace)
      synchronizeDividendCandidate(section, updated, previous, documents(linkedAssetsSnapshot))
      synchronizeExpenseCandidate(section, updated, relatedLiabilities, previous, workspace)
      const itemData = withAuditFields({ ...previous, ...updated }, userId, false)
      delete itemData.id
      nextItems = existingItems.map((candidate) =>
        candidate.id === itemReference.id ? { id: itemReference.id, ...itemData } : candidate,
      )
      pendingItemData = itemData
      response = { [definition.result]: clientItem(itemReference.id, itemData) }
    }

    if (operation === 'breakdownItem') {
      const known = breakdownKnownItems(section, existingItem, breakdown, {
        config,
        existingItems,
        workspace,
        // References stored by other sections (the existing link table decides which matter).
        linkModel: {
          income: documents(linkedIncomeSnapshot),
          assets: documents(linkedAssetsSnapshot),
          expenses: documents(linkedExpensesSnapshot),
        },
      })
      const source = { ...existingItem, ...withAuditFields(known.source, userId, false) }
      delete source.id
      nextItems = existingItems.map((candidate) =>
        candidate.id === itemReference.id ? { id: itemReference.id, ...source } : candidate,
      )
      const created = known.items.map((data) => {
        const reference = itemsReference.doc()
        const itemData = withAuditFields(data, userId, true)
        transaction.set(reference, itemData)
        nextItems.push({ id: reference.id, ...itemData })
        return clientItem(reference.id, itemData)
      })
      const violation = categoryStructureViolations(
        nextItems.filter((candidate) => candidate.categoryId === existingItem.categoryId),
      )[0]
      if (violation) throw new Error(`Invalid ${definition.result} structure: ${violation}`)
      pendingItemData = source
      response = { items: [clientItem(itemReference.id, source), ...created], preview: known.preview.annual ?? known.preview }
    }

    // Counterpart references (bidirectional UI) change in the same transaction as the item and the
    // open month: the reference itself stays in one document, never duplicated.
    if (['create', 'update'].includes(operation) && pendingItemData) {
      const savedId = itemReference.id
      if (
        section === 'liabilities' &&
        pendingItemData.categoryId === 'mortgage' &&
        (operation === 'update' || relationsRequested)
      ) {
        syncMortgageAssetRelation(
          transaction,
          linkedAssetsSnapshot,
          savedId,
          userId,
          mortgageAssetRelationProvided,
          relations?.mortgageAssetId ?? null,
        )
        syncedExpenses = syncMortgageExpenseRelation(
          transaction,
          linkedExpensesSnapshot,
          pendingItemData,
          savedId,
          userId,
          {
            relationProvided: mortgageExpenseRelationProvided,
            selectedExpenseId: relationProvided('mortgageExpenseId') ?
              relations.mortgageExpenseId :
              undefined,
            workspace,
          },
        )
      }
      if (section === 'assets' && relationsRequested) {
        applyAssetIncomeRelations(transaction, linkedIncomeSnapshot, pendingItemData, savedId, userId, relations)
      }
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
          asOfDate: today,
          workspaceEntitlement: workspace.entitlement,
        })
        updated = { ...positions[section][0], valueSource: 'manual' }
        if (section === 'liabilities' && existingItem.detail?.mortgage?.schemaVersion === 2) {
          updated.valueAsOfDate = today
          updated.valueAsOfKind = 'model_snapshot'
        }
      }
      updated = validatedCanonicalItem(section, updated)
      const itemData = withAuditFields(updated, userId, false)
      delete itemData.id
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
      }
      assertAdvancedModelDeletionAccess(workspace, [existingItem])
      const deletedItem = existingItem
      nextItems = existingItems.filter((candidate) => candidate.id !== itemReference.id)
      transaction.delete(itemReference)
      unlinkAssetIncome(transaction, linkedIncomeSnapshot, new Set([itemReference.id]), userId)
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
      unlinkAssetIncome(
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
      // `set(..., { merge: true })` merges maps field by field and would keep the deleted category.
      const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: userId }
      if (configSnapshot.exists) transaction.update(configReference, { categories, ...audit })
      else transaction.set(configReference, { categories, ...audit })
      response = { categoryId }
    }

    if (CATEGORY_OPERATIONS.includes(operation)) {
      const nextCategories = categoryConfigurationFor(section, config.categories, categories)
      // A category enabled for the first time starts as a Simple total of zero, like Expenses.
      for (const id of Object.keys(categories)) {
        if (!nextCategories[id].enabled || config.categories[id]?.enabled) continue
        if (existingItems.some(({ categoryId }) => categoryId === id)) continue
        const ownership = createEqualMemberOwnership(workspace.memberIds)
        const simple =
          section === 'income' ?
            buildSimpleIncomeItem(id, { annualValue: 0, ownership }) :
            buildSimplePositionItem(section, id, { value: 0, ownership })
        const data = withAuditFields(validatedCanonicalItem(section, simple), userId, true)
        const reference = itemsReference.doc()
        transaction.set(reference, data)
        nextItems = [...nextItems, { id: reference.id, ...data }]
      }
      config.categories = nextCategories
      writeCategoryConfiguration(transaction, configReference, configSnapshot, nextCategories, userId)
      response = { categories: nextCategories }
    }

    if (section === 'assets' || section === 'liabilities') {
      const positions = calculatePositionsAt({
        [section]: nextItems,
        asOfDate: today,
        workspaceEntitlement: workspace.entitlement,
      })
      nextItems = positions[section]
      if (pendingItemData) {
        const effectiveItem = nextItems.find(({ id }) => id === itemReference.id)
        if (effectiveItem) {
          const effectiveItemData = { ...effectiveItem }
          delete effectiveItemData.id
          pendingItemData = effectiveItemData
          const effectiveClientItem = clientItem(itemReference.id, effectiveItemData)
          response =
            operation === 'breakdownItem' ?
              { ...response, items: [effectiveClientItem, ...response.items.slice(1)] } :
              { [definition.result]: effectiveClientItem }
        }
      }
    }
    if (pendingItemData) transaction.set(itemReference, pendingItemData)

    const trackingMonth = documents(trackingSnapshot).find(
      ({ id }) => id === `${year}-${month}`,
    )
    const open = applyModelToOpenMonth(openMonthBase, {
      year,
      month,
      today,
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
      ...(section === 'expenses' || syncedExpenses ? { trackingMonth } : {}),
      workspaceEntitlement: workspace.entitlement,
    })
    // A month the calendar close already froze is never rewritten by an ordinary mutation.
    if (open.status !== 'closed') writeOpenMonth(transaction, financialYearReference, open, openMonthBase, month)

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
    assertCanonicalStructure(item, 'asset')
    if (!isPlainObject(item.detail)) throw new Error('A canonical asset is required')
    if (item.mortgageLiabilityId != null) {
      assertCanonicalText(item.mortgageLiabilityId, 'A valid linked mortgage is required')
      if (!isMortgageEligibleProperty(item)) {
        throw new Error('Only a home or rental property can link a mortgage')
      }
    }
    if (item.detail.realEstate != null) {
      assertCanonicalRealEstate(item.detail.realEstate, item)
      item.valueSource = canonicalModelValueSource({
        hasModel: true,
        valueSource: item.valueSource,
      })
    }
    if (item.detail.cash != null) assertCanonicalCash(item.detail.cash, item)
    item.valueSource = canonicalModelValueSource({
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
    assertCanonicalStructure(item, 'liability')
    if (item.categoryId === 'mortgage' && item.detail != null) {
      if (!isPlainObject(item.detail) || Object.keys(item.detail).some((key) => key !== 'mortgage')) {
        throw new Error('A canonical mortgage detail is required')
      }
      assertCanonicalMortgage(item.detail.mortgage, item.balance)
    }
    item.valueSource = canonicalModelValueSource({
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
    assertCanonicalStructure(item, 'income')
    if (item.portfolioAssetId != null) {
      if (category !== 'investments' || item.subcategoryId !== 'dividends') {
        throw new Error('Only dividend income can link to an investment portfolio')
      }
      assertCanonicalText(item.portfolioAssetId, 'A valid linked portfolio is required')
    }
    if (item.propertyAssetId != null) {
      if (category !== 'rental') throw new Error('Only rental income can link to a property')
      assertCanonicalText(item.propertyAssetId, 'A valid linked property is required')
    }
    if (item.portfolioIncomeSync != null) {
      if (typeof item.portfolioIncomeSync !== 'boolean' || (item.portfolioIncomeSync && !item.portfolioAssetId)) {
        throw new Error('A valid dividend sync setting is required')
      }
    }
    const isDividendIncome = category === 'investments' && item.subcategoryId === 'dividends'
    const disposablePercentage = isDividendIncome ? item.disposablePercentage ?? 100 : 100
    assertPercentage(disposablePercentage, 'A valid available-income percentage is required')
    return cleanItem({ ...item, categoryId: category, disposablePercentage })
  }

  return canonicalExpense(item, category)
}

/** Entry mode and residual structure shared by every section. */
function assertCanonicalStructure(item, label) {
  const violation = itemStructureViolation(item)
  if (violation) throw new Error(`Invalid ${label} structure: ${violation}`)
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
    realEstate.schemaVersion === 2 &&
    asset.categoryId === 'real_estate' &&
    typeof realEstate.annualAppreciationRate === 'number' &&
    Number.isFinite(realEstate.annualAppreciationRate) &&
    realEstate.annualAppreciationRate >= -100 &&
    realEstate.annualAppreciationRate <= 100
  if (!commonValid) {
    throw new Error('A canonical real estate model is required')
  }
  assertNonNegativeMoney(realEstate.purchasePrice, 'A valid purchase price is required')
  if (!isCanonicalDate(realEstate.purchaseDate)) {
    throw new Error('A valid purchase date is required')
  }
  calculateAnniversaryRealEstateValuation(realEstate, dateInFinancialTimeZone())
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
  if (!EXPENSE_FREQUENCIES.includes(frequency)) {
    throw new Error('A valid expense estimate is required')
  }
  if (
    item.estimate?.startMonth != null &&
    (!EXPENSE_START_MONTH_FREQUENCIES.includes(frequency) || !MONTHS.includes(item.estimate.startMonth))
  ) {
    throw new Error('A valid expense payment month is required')
  }
  if (!EXPENSE_VARIABILITIES.includes(item.variability)) {
    throw new Error('Valid expense behavior is required')
  }
  if (!EXPENSE_RECURRENCES.includes(item.recurrence)) {
    throw new Error('Valid expense behavior is required')
  }
  if (item.necessity != null && !EXPENSE_NECESSITIES.includes(item.necessity)) {
    throw new Error('A valid expense necessity is required')
  }
  if (item.archived != null && item.archived !== true) {
    throw new Error('A valid expense archive state is required')
  }
  if (item.isUnclassified != null && item.isUnclassified !== true) {
    throw new Error('A valid unclassified state is required')
  }
  if (item.archived === true) {
    if (item.estimate.amount !== 0 || Object.values(item.monthlyAmounts || {}).some(Number)) {
      throw new Error('An archived expense must have a zero estimate')
    }
  }
  const structureViolation = expenseStructureViolation({ ...item, categoryId: category })
  if (structureViolation) throw new Error(`Invalid expense structure: ${structureViolation}`)
  if (item.liabilityId != null) {
    assertCanonicalText(item.liabilityId, 'A valid linked mortgage is required')
    if (item.subcategoryId !== 'mortgage_rent') {
      throw new Error('Only a mortgage expense can link a mortgage')
    }
  }
  if (item.mortgagePaymentSync != null) {
    if (typeof item.mortgagePaymentSync !== 'boolean' || (item.mortgagePaymentSync && !item.liabilityId)) {
      throw new Error('A valid mortgage payment sync setting is required')
    }
  }
  assertCanonicalMonthlyAmounts(item.monthlyAmounts)
  const normalized = { ...item, categoryId: category }
  return cleanItem(normalized)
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
  if (calculation.distribution != null) {
    if (!normalizeIncomeCalculationModel(calculation)) {
      throw new Error('A valid income distribution is required')
    }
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
    if (!isMortgageEligibleProperty(asset)) {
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
      previous?.liabilityId === candidate.liabilityId && previous?.mortgagePaymentSync !== false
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
  candidate.monthlyAmounts = Object.fromEntries(MONTHS.map((month) => [month, amount]))
  candidate.variability = 'fixed'
  candidate.recurrence = 'recurring'
}

/**
 * A new or changed link persists its sync decision explicitly, `false` unless the caller chose.
 * A link kept as it was keeps whatever it stored (an absent flag still reads as a legacy link).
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

/** A sync that was already on (or legacy, without the flag) needs no new activation checks. */
function dividendSyncKeptOn(candidate, previous) {
  return (
    previous?.portfolioAssetId === candidate.portfolioAssetId &&
    previous?.portfolioIncomeSync !== false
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
    if (!isPortfolioAsset(portfolio)) throw new Error('The linked portfolio does not exist')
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

/** Validates the shape of the counterpart relations a save may carry. */
function assertRelationsRequest(section, operation, relations) {
  const allowed = {
    liabilities: ['mortgageAssetId', 'mortgageExpenseId'],
    assets: ['dividendIncomeId', 'rentalIncomeIds'],
  }[section]
  const keys = isPlainObject(relations) ? Object.keys(relations) : []
  if (
    !allowed ||
    !['create', 'update'].includes(operation) ||
    !keys.length ||
    keys.some((key) => !allowed.includes(key)) ||
    ['mortgageAssetId', 'mortgageExpenseId', 'dividendIncomeId'].some(
      (key) => Object.hasOwn(relations, key) && !isOptionalCanonicalId(relations[key]),
    ) ||
    (Object.hasOwn(relations, 'rentalIncomeIds') &&
      (!Array.isArray(relations.rentalIncomeIds) ||
        relations.rentalIncomeIds.length > 50 ||
        new Set(relations.rentalIncomeIds).size !== relations.rentalIncomeIds.length ||
        relations.rentalIncomeIds.some((id) => !isOptionalCanonicalId(id) || id == null)))
  ) {
    throw new Error('A valid financial model relationship is required')
  }
}

/**
 * Sets the dividend income and rental incomes linked to an asset. The reference stays on each
 * income; a replaced or removed income keeps its amount and distribution but loses its link and
 * its automation.
 */
function applyAssetIncomeRelations(transaction, incomeSnapshot, asset, assetId, userId, relations) {
  const incomes = incomeSnapshot?.docs || []
  const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: userId }
  if (Object.hasOwn(relations, 'dividendIncomeId')) {
    if (!isPortfolioAsset(asset)) throw new Error('Only an investment portfolio can link dividend income')
    const selected = relations.dividendIncomeId ?
      incomes.find((document) => document.id === relations.dividendIncomeId) :
      null
    if (relations.dividendIncomeId && !selected) throw new Error('The linked dividend income does not exist')
    if (selected && !isDividendIncome(selected.data())) {
      throw new Error('Only dividend income can link to an investment portfolio')
    }
    if (selected && selected.data().portfolioAssetId && selected.data().portfolioAssetId !== assetId) {
      throw new Error('This dividend income is already linked to another portfolio')
    }
    for (const document of incomes) {
      if (document.data()?.portfolioAssetId !== assetId || document.id === selected?.id) continue
      transaction.update(document.ref, { portfolioAssetId: null, portfolioIncomeSync: false, ...audit })
    }
    if (selected && selected.data().portfolioAssetId !== assetId) {
      transaction.update(selected.ref, { portfolioAssetId: assetId, portfolioIncomeSync: false, ...audit })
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
        transaction.update(document.ref, { propertyAssetId: null, ...audit })
      } else if (!linkedHere && selectedIds.has(document.id)) {
        transaction.update(document.ref, { propertyAssetId: assetId, ...audit })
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
    if (expense.categoryId !== 'housing' || expense.subcategoryId !== 'mortgage_rent') {
      throw new Error('Only a mortgage expense can be linked to a mortgage')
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
 * Returns a document array with one item replaced.
 */
/**
 * Validates an explicit breakdown request against the persisted state and returns the transformed
 * source plus the new items. Nothing is written here: the caller commits everything atomically.
 */
function breakdownKnownItems(section, source, breakdown, { config, existingItems, workspace, linkModel }) {
  if (!['income', 'assets', 'liabilities'].includes(section)) {
    throw new Error('A breakdown is not available for this section')
  }
  if (!source) throw new Error('Item not found')
  assertCategoryEnabled(config, source.categoryId, section)
  // Only a Simple total or a residual is an aggregate estimate; any other item is a concrete one.
  if (source.entryMode !== 'simple' && !source.isUnclassified) {
    throw new Error('Breakdown requires a Simple total or an Unclassified estimate')
  }
  const blocked = breakdownBlockReason(source, { section, model: linkModel })
  if (blocked === 'linked') throw new Error('Unlink this item before breaking it down into multiple items.')
  if (blocked) throw new Error('This item is defined by its own model and cannot be broken down')
  const categoryItems = existingItems.filter((candidate) => candidate.categoryId === source.categoryId)
  if (!samePreviewState(breakdown?.expected, categoryPreviewState(categoryItems, config))) {
    throw new Error('stale-preview')
  }
  if (!Array.isArray(breakdown?.items) || !breakdown.items.length || breakdown.items.length > 100) {
    throw new Error('Add at least one known item')
  }
  const isIncome = section === 'income'
  const isDividend = (item) => item.categoryId === 'investments' && item.subcategoryId === 'dividends'
  const items = breakdown.items.map((entry) => {
    if (breakdownBlockReason(entry) === 'linked') throw new Error('Link new items after the breakdown')
    if (breakdownBlockReason(entry)) throw new Error('Model new items after the breakdown')
    const supplied = cleanItem(entry)
    delete supplied.isUnclassified
    delete supplied.unclassifiedLevel
    const candidate = { ...supplied, categoryId: source.categoryId, entryMode: 'detailed', ownership: source.ownership }
    if (isIncome) {
      // The available share of a dividend never changes silently through a breakdown.
      if (isDividend(candidate)) candidate.disposablePercentage = isDividend(source) ? source.disposablePercentage ?? 100 : 100
      delete candidate.portfolioIncomeSync
    } else {
      candidate.valueSource = 'manual'
      if (section === 'assets') candidate.detail = {}
      else delete candidate.detail
    }
    if (isIncome) Object.assign(candidate, { portfolioAssetId: null, propertyAssetId: null })
    const validated = validatedCanonicalItem(section, candidate)
    assertOwnershipMembers(validated.ownership, workspace.memberIds)
    assertAdvancedModelAccess(workspace, { item: validated })
    return validated
  })
  const preview = isIncome ? calculateIncomeBreakdown(source, items) : calculatePositionBreakdown(section, source, items)
  const remainder = isIncome ?
    { calculation: preview.remainingCalculation } :
    { [preview.valueField]: preview.remaining }
  // Simple → category Unclassified; an ordinary item → Remaining estimate; a residual keeps its level.
  const level = source.isUnclassified ? source.unclassifiedLevel :
    source.entryMode === 'simple' ? 'category' : 'subcategory'
  const updated = validatedCanonicalItem(section, {
    ...cleanItem(source),
    ...remainder,
    entryMode: 'detailed',
    isUnclassified: true,
    unclassifiedLevel: level,
  })
  return { source: updated, items, preview }
}

function replaceDocument(items, itemId, data) {
  const index = items.findIndex(({ id }) => id === itemId)
  if (index >= 0) items[index] = { id: itemId, ...data }
}

/**
 * Returns the document reference appropriate for create, update, or delete.
 */
function resolveItemReference(itemsReference, operation, itemId) {
  if (operation === 'deleteCategory' || CATEGORY_OPERATIONS.includes(operation)) return null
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
 * Removes the links that point at deleted assets (portfolio and property) from income, keeping the
 * income, its amount and its distribution.
 */
function unlinkAssetIncome(transaction, snapshot, assetIds, userId) {
  for (const document of snapshot?.docs || []) {
    const income = document.data() || {}
    const changes = {}
    if (assetIds.has(income.portfolioAssetId)) {
      changes.portfolioAssetId = null
      changes.portfolioIncomeSync = false
    }
    if (assetIds.has(income.propertyAssetId)) changes.propertyAssetId = null
    if (!Object.keys(changes).length) continue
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
    itemIds.has(document.data()?.portfolioAssetId) ||
      itemIds.has(document.data()?.propertyAssetId),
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
/**
 * New and edited planning expenses always carry a valid classification: the user's choice, the
 * previous valid one when none is sent, or the taxonomy default.
 */
function plannedExpense(expense, previous = null) {
  const classified = classifiedExpense(
    !EXPENSE_NECESSITIES.includes(expense.necessity) &&
      EXPENSE_NECESSITIES.includes(previous?.necessity) ?
      { ...expense, necessity: previous.necessity } :
      expense,
  )
  if (!EXPENSE_NECESSITIES.includes(classified.necessity)) {
    throw new Error('An expense classification is required')
  }
  return classified
}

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
function assertAdvancedModelAccess(workspace, { previous = null, item }) {
  if (workspaceEntitlementIsPro(workspace.entitlement)) return
  const hasAdvancedDetail = financialItemHasAdvancedDetail(item)
  if (!previous) {
    if (!hasAdvancedDetail) return
    throw new Error('Your plan does not allow this workspace operation')
  }
  const previousHasAdvancedDetail = financialItemHasAdvancedDetail(previous)
  if (!previousHasAdvancedDetail) {
    if (!hasAdvancedDetail) return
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
  if (preservesAdvancedDetail && permittedBasicEdit) return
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
  if (!isMortgageControllableExpense(expense)) {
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

/** Category configuration only exists for the sections with a category map in `modelConfig`. */
function assertCategoryOperationSection(section) {
  if (!POSITION_CATEGORY_IDS[section]) throw new Error('A valid financial section is required')
}

/**
 * Returns the category map after enabling or disabling categories. A category holds nothing else:
 * its value and ownership live in its item documents. Categories that the request does not mention
 * are preserved; a mentioned one is replaced by its validated canonical form.
 */
function categoryConfigurationFor(section, current = {}, requested) {
  const validIds = POSITION_CATEGORY_IDS[section]
  if (!isPlainObject(requested) || !Object.keys(requested).length) {
    throw new Error('At least one category is required')
  }
  const next = { ...current }
  for (const [id, category] of Object.entries(requested)) {
    if (!validIds.includes(id)) throw new Error('A valid category is required')
    next[id] = canonicalCategoryConfiguration(category)
  }
  return next
}

/** Validates one category configuration; unknown keys are rejected instead of persisted. */
function canonicalCategoryConfiguration(category) {
  if (
    !isPlainObject(category) ||
    typeof category.enabled !== 'boolean' ||
    Object.keys(category).some((key) => key !== 'enabled')
  ) {
    throw new Error('A valid category configuration is required')
  }
  return { enabled: category.enabled }
}

/** Replaces the whole category map (never a field-level merge) together with its audit fields. */
function writeCategoryConfiguration(transaction, reference, snapshot, categories, userId) {
  if (snapshot.exists) {
    transaction.update(reference, {
      schemaVersion: 1,
      setupCompleted: true,
      categories,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
    return
  }
  transaction.set(reference, {
    schemaVersion: 1,
    setupCompleted: true,
    categories,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: userId,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: userId,
  })
}

/**
 * Returns the financial year that already contains the open month, creating the month in memory
 * from the current model when it is missing. It only reads, so callers can still write afterwards.
 */
async function openFinancialMonth(
  transaction,
  workspaceReference,
  { financialYear, year, month, today, workspaceEntitlement },
) {
  if (financialYear?.months?.[month]) return financialYear
  const source = await readOpenMonthSources(transaction, workspaceReference, {
    sections: ALL_SECTIONS,
    period: `${year}-${month}`,
    today,
    workspaceEntitlement,
  })
  return applyModelToOpenMonth(financialYear, {
    year,
    month,
    today,
    sections: ALL_SECTIONS,
    ...source,
  }).financialYear
}

/** Persists the financial year produced by `applyModelToOpenMonth`. */
function writeOpenMonth(transaction, reference, open, previous, month) {
  // The one place where a model mutation persists the year: it refuses growth beyond the size budget.
  if (financialYearGrowthExceedsLimit(previous, open.financialYear, month)) {
    throw domainError('resource-exhausted', FINANCIAL_YEAR_SIZE_MESSAGE)
  }
  transaction.set(reference, {
    ...open.financialYear,
    status: 'active',
    ...(previous?.generatedAt ? {} : { generatedAt: FieldValue.serverTimestamp() }),
    updatedAt: FieldValue.serverTimestamp(),
  })
}

export { financialModelMutationInput, mutateFinancialModel, openFinancialMonth, writeOpenMonth }

/** Planning uses the same canonical model and projection boundary as ordinary edits. */
async function mutateExpensePlanning(firestore, { workspaceId, userId, operation, itemId, planning }) {
  const today = dateInFinancialTimeZone()
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const configRef = workspaceRef.collection('modelConfig').doc('expenses')
  const itemsRef = workspaceRef.collection('modelExpenses')
  const yearRef = workspaceRef.collection('financialYears').doc(String(year))
  const trackingConfigRef = workspaceRef.collection('modelConfig').doc('expenseTracking')
  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, configSnapshot, itemsSnapshot, yearSnapshot, trackingSnapshot, liabilitiesSnapshot, trackingConfigSnapshot] = await Promise.all([
      transaction.get(workspaceRef), transaction.get(configRef), transaction.get(itemsRef), transaction.get(yearRef),
      transaction.get(workspaceRef.collection('expenseTracking').where(FieldPath.documentId(), '>=', `${year}-01`).where(FieldPath.documentId(), '<=', `${year}-12`)),
      transaction.get(workspaceRef.collection('modelLiabilities')),
      transaction.get(trackingConfigRef),
    ])
    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)
    const config = { ...(configSnapshot.data() || {}), categories: { ...(configSnapshot.data()?.categories || {}) } }
    const items = documents(itemsSnapshot)
    const liabilities = documents(liabilitiesSnapshot)
    const openMonthBase = await openFinancialMonth(transaction, workspaceRef, {
      financialYear: yearSnapshot.exists ? yearSnapshot.data() : null,
      year,
      month,
      today,
      workspaceEntitlement: workspace.entitlement,
    })
    let nextItems = [...items]
    const writes = []
    let preview = null
    let configChanged = false
    let enabledSubcategories = trackingConfigSnapshot.data()?.enabledSubcategories || []
    let trackingConfigChanged = false
    if (operation === 'configureExpenseTracking') {
      if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
      const subcategory = getExpenseSubcategory(planning?.subcategoryId)
      if (!subcategory || typeof planning?.enabled !== 'boolean') throw new Error('A valid tracking selection is required')
      // Tracker only switches preferences; it never creates, enables or reshapes Planning.
      if (planning.enabled && !items.some((candidate) => candidate.subcategoryId === subcategory.id && isExpenseTrackingEligible(candidate, config))) {
        throw new Error('There is no eligible expense in Planning to track')
      }
      enabledSubcategories = planning.enabled ? [...new Set([...enabledSubcategories, subcategory.id])] : enabledSubcategories.filter((id) => id !== subcategory.id)
      trackingConfigChanged = true
    } else if (['setupExpenses', 'addExpenseCategory'].includes(operation)) {
      if (operation === 'setupExpenses' && (config.setupCompleted || items.length)) throw new Error('Expenses have already been configured')
      if (operation === 'addExpenseCategory' && !config.setupCompleted) throw new Error('Complete expense onboarding first')
      const categoryIds = planning?.categoryIds
      if (!Array.isArray(categoryIds) || !categoryIds.length || categoryIds.length > 11 || new Set(categoryIds).size !== categoryIds.length) {
        throw new Error('Select at least one expense category')
      }
      for (const categoryId of categoryIds) {
        const category = getExpenseCategory(categoryId)
        if (!category) throw new Error('A valid expense category is required')
        const activeItems = items.filter(
          (candidate) =>
            candidate.categoryId === category.id &&
            !candidate.archived &&
            !isEmptyUnclassified(candidate),
        )
        if (activeItems.length) throw new Error('This category already exists')
        const estimate = { amount: 0, frequency: 'monthly' }
        const expense = validatedCanonicalItem('expenses', {
          categoryId: category.id, subcategoryId: unclassifiedSubcategoryId(category.id),
          itemName: category.nameKey, notes: '', estimate, monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
          variability: 'variable', recurrence: 'recurring', necessity: defaultExpenseNecessity(category.id),
          ownership: createEqualMemberOwnership(workspace.memberIds), entryMode: 'simple', liabilityId: null,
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
    } else if (operation === 'saveExpenseCategoryConfiguration') {
      if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
      const category = getExpenseCategory(planning?.categoryId)
      if (!category) throw new Error('A valid expense category is required')
      assertCategoryEnabled(config, category.id, 'expenses')
      const categoryItems = items.filter((candidate) => candidate.categoryId === category.id)
      const state = categoryPreviewState(categoryItems, config)
      if (!samePreviewState(planning?.expected, state)) throw new Error('stale-preview')
      if (!Array.isArray(planning?.items) || !planning.items.length || planning.items.length > 100) {
        throw new Error('A configured category requires at least one expense')
      }

      const existingById = new Map(categoryItems.map((candidate) => [candidate.id, candidate]))
      const incomingExistingIds = planning.items.filter(({ id }) => id).map(({ id }) => id).sort()
      const expectedExistingIds = categoryItems.map(({ id }) => id).sort()
      if (JSON.stringify(incomingExistingIds) !== JSON.stringify(expectedExistingIds)) {
        throw new Error('Persisted expenses cannot be removed from the configuration draft')
      }
      const clientIds = planning.items.filter(({ clientId }) => clientId).map(({ clientId }) => clientId)
      if (new Set(clientIds).size !== clientIds.length) throw new Error('Draft expense IDs must be unique')

      const structuralSourceIds = new Set([
        ...(planning.categoryBreakdownSourceId ? [planning.categoryBreakdownSourceId] : []),
        ...(planning.subcategoryBreakdowns || []).map(({ sourceId }) => sourceId),
      ])
      const draftEntries = planning.items.map((entry) => {
        const existing = entry.id ? existingById.get(entry.id) : null
        if (entry.id && !existing) throw new Error('Expense not found')
        if (!entry.id && !entry.clientId) throw new Error('A draft expense ID is required')
        const supplied = Object.fromEntries(
          Object.entries(entry).filter(
            ([key]) =>
              !['id', 'clientId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'].includes(key),
          ),
        )
        const merged = {
          ...(existing ? cleanItem(existing) : {}),
          ...supplied,
          categoryId: category.id,
        }
        applyDefaultSyncOnLink('expenses', merged, existing, supplied)
        let expense = validatedCanonicalItem('expenses', merged)
        // New and edited expenses are classified; breakdown sources keep the original
        // classification and untouched history is not backfilled.
        if (!existing) expense = plannedExpense(expense)
        else if (
          !structuralSourceIds.has(entry.id) &&
          !EXPENSE_NECESSITIES.includes(expense.necessity) &&
          !samePreviewState(
            validatedCanonicalItem('expenses', { ...cleanItem(existing), categoryId: category.id }),
            expense,
          )
        ) {
          expense = plannedExpense(expense, existing)
        }
        assertOwnershipMembers(expense.ownership, workspace.memberIds)
        assertLinkedMortgage('expenses', items, expense, entry.id, liabilities)
        synchronizeExpenseCandidate('expenses', expense, liabilities, existing, workspace)
        return { id: entry.id || null, clientId: entry.clientId || null, existing, expense }
      })
      const unclassifiedId = unclassifiedSubcategoryId(category.id)
      if (draftEntries.some(({ existing, expense }) => !existing && expense.subcategoryId === unclassifiedId) &&
        categoryItems.some((candidate) => candidate.subcategoryId === unclassifiedId)) {
        throw new Error('Unclassified already exists; assign its budget instead of creating another item')
      }
      const byId = new Map(draftEntries.filter(({ id }) => id).map((entry) => [entry.id, entry]))
      const byClientId = new Map(
        draftEntries.filter(({ clientId }) => clientId).map((entry) => [entry.clientId, entry]),
      )

      if (planning.categoryBreakdownSourceId) {
        const source = byId.get(planning.categoryBreakdownSourceId)
        if (!source || source.existing?.entryMode !== 'simple' || breakdownBlockReason(source.existing)) {
          throw new Error('Breakdown requires an editable simple estimate')
        }
        const allocated = draftEntries
          .filter(
            (entry) =>
              entry !== source &&
              !entry.expense.archived &&
              entry.expense.unclassifiedLevel !== 'category' &&
              entry.expense.entryMode === 'detailed',
          )
          .map(({ expense }) => expense)
        if (!allocated.length) throw new Error('Add at least one subcategory')
        const result = calculateExpenseBreakdown(source.expense, allocated)
        source.expense = validatedCanonicalItem('expenses', {
          ...source.expense,
          entryMode: 'detailed',
          isUnclassified: true,
          unclassifiedLevel: 'category',
          subcategoryId: unclassifiedSubcategoryId(category.id),
          estimate: result.unclassifiedEstimate,
          monthlyAmounts: result.remaining,
        })
      }

      for (const breakdown of planning.subcategoryBreakdowns || []) {
        const source = byId.get(breakdown?.sourceId)
        // Only the Unclassified of a subcategory is consumed here; the one of the category
        // must stay in its own subcategory.
        if (
          source?.existing?.unclassifiedLevel !== 'subcategory' ||
          breakdownBlockReason(source.existing)
        ) {
          throw new Error('Subcategory breakdown requires an editable Unclassified expense')
        }
        const allocatedEntries = (breakdown.clientIds || []).map((clientId) => byClientId.get(clientId))
        if (!allocatedEntries.length || allocatedEntries.some((entry) => !entry)) {
          throw new Error('Add at least one item to the subcategory breakdown')
        }
        if (
          allocatedEntries.some(
            ({ expense }) => expense.subcategoryId !== source.expense.subcategoryId,
          )
        ) {
          throw new Error('Breakdown items must remain in their subcategory')
        }
        const result = calculateExpenseBreakdown(
          source.expense,
          allocatedEntries.map(({ expense }) => expense),
        )
        source.expense = validatedCanonicalItem('expenses', {
          ...source.expense,
          isUnclassified: true,
          unclassifiedLevel: 'subcategory',
          estimate: result.unclassifiedEstimate,
          monthlyAmounts: result.remaining,
        })
      }

      for (const { id, existing, expense } of draftEntries) {
        if (!existing) continue
        const existingUnclassifiedLevel = existing.isUnclassified ? existing.unclassifiedLevel : null
        if (
          expense.subcategoryId !== existing.subcategoryId &&
          id !== planning.categoryBreakdownSourceId
        ) {
          throw new Error('An existing expense cannot change subcategory')
        }
        if (Boolean(expense.archived) !== Boolean(existing.archived)) {
          throw new Error('Use the explicit archive operation to change expense lifecycle')
        }
        if (
          !structuralSourceIds.has(id) &&
          (expense.entryMode !== existing.entryMode ||
            Boolean(expense.isUnclassified) !== Boolean(existing.isUnclassified) ||
            (expense.unclassifiedLevel || null) !==
              existingUnclassifiedLevel)
        ) {
          throw new Error('Use an explicit breakdown to change expense structure')
        }
      }

      const activeDrafts = draftEntries.filter(
        ({ expense }) => !expense.archived && !isEmptyUnclassified(expense),
      )
      const [structureViolation] = categoryStructureViolations(activeDrafts.map(({ expense }) => expense))
      if (structureViolation) {
        throw new Error(
          structureViolation.startsWith('a simple') ?
            'A simple category cannot contain detailed expenses' :
            `Invalid expense structure: ${structureViolation}`,
        )
      }

      const committedCategoryItems = []
      for (const entry of draftEntries) {
        if (entry.existing) {
          const data = {
            ...entry.existing,
            ...withAuditFields(entry.expense, userId, false),
          }
          delete data.id
          const ref = itemsRef.doc(entry.id)
          writes.push({ ref, data })
          committedCategoryItems.push({ id: entry.id, ...data })
        } else {
          const ref = itemsRef.doc()
          const data = withAuditFields(entry.expense, userId, true)
          writes.push({ ref, data })
          committedCategoryItems.push({ id: ref.id, ...data })
        }
      }
      nextItems = [
        ...items.filter((candidate) => candidate.categoryId !== category.id),
        ...committedCategoryItems,
      ]
    } else {
      if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
      const source = items.find((candidate) => candidate.id === itemId)
      if (!source) throw new Error('Expense not found')
      if (source.liabilityId) throw new Error('Manage this expense from its linked mortgage')
      let updated = cleanItem(source)
      if (operation === 'breakdownExpense') {
        assertCategoryEnabled(config, source.categoryId, 'expenses')
        if (source.archived || (source.entryMode !== 'simple' && !source.isUnclassified)) throw new Error('Breakdown requires a category or Unclassified')
        const state = categoryPreviewState(items.filter((candidate) => candidate.categoryId === source.categoryId), config)
        if (!samePreviewState(planning?.expected, state)) throw new Error('stale-preview')
        if (!Array.isArray(planning?.items) || !planning.items.length || planning.items.length > 100) throw new Error('Add at least one known expense')
        const knownItems = planning.items.map((entry) => {
          // New items take their own classification or their subcategory default, never the source's.
          const validated = validatedCanonicalItem('expenses', { ...cleanItem(source), ...entry,
            categoryId: source.categoryId, entryMode: 'detailed', necessity: entry.necessity,
            archived: undefined, isUnclassified: undefined, unclassifiedLevel: undefined, liabilityId: null,
          })
          delete validated.archived
          delete validated.isUnclassified
          delete validated.unclassifiedLevel
          const candidate = plannedExpense(validated)
          assertOwnershipMembers(candidate.ownership, workspace.memberIds)
          return candidate
        })
        if (knownItems.some((expense) => expense.subcategoryId === unclassifiedSubcategoryId(source.categoryId))) {
          throw new Error('Known expenses cannot be created in Unclassified')
        }
        preview = calculateExpenseBreakdown(source, knownItems)
        // Keep the original estimate frequency and exact residual calendar, never redistribute it.
        updated = { ...updated, entryMode: 'detailed', isUnclassified: true,
          unclassifiedLevel: 'category',
          subcategoryId: unclassifiedSubcategoryId(source.categoryId),
          monthlyAmounts: preview.remaining,
          estimate: preview.unclassifiedEstimate,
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
    if (operation === 'configureExpenseTracking' && !writes.length && !configChanged) {
      transaction.set(trackingConfigRef, { schemaVersion: 2, enabledSubcategories, updatedAt: FieldValue.serverTimestamp(), updatedBy: userId })
      return { year, config, expenses: nextItems.map((expense) => clientItem(expense.id, expense)), enabledSubcategories }
    }
    const open = applyModelToOpenMonth(openMonthBase, {
      year, month, today, config: { expenses: config }, expenses: nextItems, liabilities,
      sections: ['expenses'],
      trackingMonth: documents(trackingSnapshot).find(({ id }) => id === `${year}-${month}`),
      workspaceEntitlement: workspace.entitlement,
    })
    writes.forEach(({ ref, data }) => transaction.set(ref, data))
    if (trackingConfigChanged) transaction.set(trackingConfigRef, { schemaVersion: 2, enabledSubcategories, updatedAt: FieldValue.serverTimestamp(), updatedBy: userId })
    if (configChanged) transaction.set(configRef, { ...config, updatedAt: FieldValue.serverTimestamp(), updatedBy: userId })
    if (open.status !== 'closed') writeOpenMonth(transaction, yearRef, open, openMonthBase, month)
    return { year, config, expenses: nextItems.map((expense) => clientItem(expense.id, expense)), preview, enabledSubcategories }
  })
}
