/**
 * Owns atomic mutations of editable financial-model documents. It validates canonical shapes and relationships, updates Firestore transactionally, and keeps the current financial-year projection consistent.
 */
import { supportsLoanModel } from '../../shared/liabilities/categories.js'
import { FieldValue } from 'firebase-admin/firestore'
import {
  asResidual,
  breakdownBlockReason,
  categoryPreviewState,
  categoryStructureViolations,
  samePreviewState,
} from '../../shared/core/breakdown.js'
import { calculateIncomeBreakdown } from '../../shared/income/breakdown.js'
import { calculatePositionBreakdown } from '../../shared/positions/breakdown.js'
import {
  buildSimplePositionItem,
  positionCategoryIds,
} from '../../shared/positions/simple-estimate.js'
import { incomeCategoryIds } from '../../shared/income/categories.js'
import { buildSimpleIncomeItem } from '../../shared/income/simple-estimate.js'
import { createEqualMemberOwnership } from '../../shared/core/ownership.js'
import { itemsAwaitValues } from '../../shared/core/module-status.js'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { calculatePositionsAt } from '../../shared/positions/position-calculations.js'
import { dateInFinancialTimeZone, isCanonicalDate } from '../../shared/core/dates.js'
import { workspaceEntitlementIsPro } from '../../shared/billing/entitlements.js'
import {
  financialItemHasControllingModel,
  resolveModelValueSource,
} from '../../shared/billing/model-management.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import {
  assertOwnershipMembers,
  cleanItem,
  plannedExpense,
  validatedCanonicalItem,
} from './canonical.js'
import { assertText, isPlainObject } from '../../shared/core/validation.js'
import {
  applyAssetIncomeRelations,
  applyDefaultSyncOnLink,
  assertIncomeLinkTargets,
  assertLinkedMortgage,
  assertRelationsRequest,
  assertUniquePortfolioIncomeLink,
  synchronizeDividendCandidate,
  synchronizeExpenseCandidate,
  syncMortgageAssetRelation,
  syncMortgageExpenseRelation,
  unlinkAssetIncome,
  unlinkMortgageRelations,
} from './relations.js'
import { clientItem, documents, withAuditFields } from './documents.js'
import {
  assertAdvancedModelAccess,
  assertAdvancedModelDeletionAccess,
  assertModelItemLimit,
  countOtherModelItems,
  assertCategoryEnabled,
  assertWorkspaceAccess,
  capitalize,
} from './access.js'
import { openFinancialMonth, writeOpenMonth } from './open-month.js'
import { mutateExpensePlanning } from './expense-planning.js'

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
  assets: positionCategoryIds('assets'),
  liabilities: positionCategoryIds('liabilities'),
  income: incomeCategoryIds,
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
    subcategoryId: data.subcategoryId,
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
    subcategoryId = null,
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
  if (!['create', 'update', 'delete', 'deleteCategory', 'deleteSubcategory', 'setValueSource', 'breakdownItem', 'setupExpenses', 'addExpenseCategory', 'breakdownExpense', 'archiveExpense', 'restoreExpense', 'configureExpenseTracking', 'saveExpenseCategoryConfiguration', ...CATEGORY_OPERATIONS].includes(operation)) {
    throw new Error('A valid model operation is required')
  }
  if (['setupExpenses', 'addExpenseCategory', 'breakdownExpense', 'archiveExpense', 'restoreExpense', 'configureExpenseTracking', 'saveExpenseCategoryConfiguration'].includes(operation)) {
    if (section !== 'expenses') throw new Error('An expense operation is required')
    return mutateExpensePlanning(firestore, { workspaceId, userId, operation, itemId, planning })
  }

  if (CATEGORY_OPERATIONS.includes(operation)) {
    assertCategoryOperationSection(section)
  }
  if (operation === 'deleteSubcategory' && section !== 'expenses') {
    throw new Error('Only expense subcategories can be deleted')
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
  // Only the server template creates placeholders; an item the user creates is information.
  delete requestedItem?.valuePending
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
    // Deleting expenses must find any record ever made for them; everything else only needs the
    // records of the open month.
    const removesExpenses = section === 'expenses' && ['delete', 'deleteCategory', 'deleteSubcategory'].includes(operation)
    const trackingReference = workspaceReference.collection('expenseTracking')
    const [
      itemsSnapshot,
      trackingSnapshot,
      linkedIncomeSnapshot,
      relatedLiabilitiesSnapshot,
      linkedAssetsSnapshot,
      linkedExpensesSnapshot,
      expensesConfigSnapshot,
      otherModelItems,
    ] = await Promise.all([
      transaction.get(itemsReference),
      section === 'expenses' || liabilityLinkOperation ?
        transaction.get(removesExpenses ? trackingReference : trackingReference.doc(`${year}-${month}`)) :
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
      ['create', 'breakdownItem', ...CATEGORY_OPERATIONS].includes(operation) ?
        countOtherModelItems(transaction, workspaceReference, workspace, definition.collection) :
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
    // Links stored on documents of other sections that this mutation changes.
    const linkPatches = {}

    if (operation === 'create') {
      // Archived items never decide the active structure of the category.
      const categoryItems = existingItems.filter(
        (candidate) => candidate.categoryId === requestedItem.categoryId && !candidate.archived,
      )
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
      const subcategoryId = updatedSubcategoryId(section, previous, item)
      // The sync decision follows the link before the item is validated: an unlinked item cannot
      // keep a previous `true`, whatever subset of fields the client sent.
      const merged = {
        ...previous,
        ...item,
        categoryId: previousCategoryId,
        subcategoryId,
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
        supportsLoanModel(previous.categoryId) &&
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
      // Saving an item provides its value, including an explicit zero.
      delete itemData.valuePending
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
      delete source.valuePending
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
        supportsLoanModel(pendingItemData.categoryId) &&
        (operation === 'update' || relationsRequested)
      ) {
        syncMortgageAssetRelation(
          transaction,
          linkedAssetsSnapshot,
          pendingItemData,
          savedId,
          userId,
          mortgageAssetRelationProvided,
          relations?.mortgageAssetId ?? null,
          linkPatches,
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
        applyAssetIncomeRelations(
          transaction,
          linkedIncomeSnapshot,
          pendingItemData,
          savedId,
          userId,
          relations,
          linkPatches,
        )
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
      unlinkAssetIncome(
        transaction,
        linkedIncomeSnapshot,
        new Set([itemReference.id]),
        userId,
        linkPatches,
      )
      const unlinkedExpenses = unlinkMortgageRelations(
        transaction,
        linkedAssetsSnapshot,
        linkedExpensesSnapshot,
        new Set([itemReference.id]),
        userId,
        linkPatches,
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
        linkPatches,
      )
      const unlinkedExpenses = unlinkMortgageRelations(
        transaction,
        linkedAssetsSnapshot,
        linkedExpensesSnapshot,
        categoryItemIds,
        userId,
        linkPatches,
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

    if (operation === 'deleteSubcategory') {
      assertText(categoryId, 'An expense category is required')
      assertText(subcategoryId, 'An expense subcategory is required')
      // Active and archived items of the subcategory go together; any tracking history blocks all.
      const subcategoryItems = existingItems.filter(
        (candidate) => candidate.categoryId === categoryId && candidate.subcategoryId === subcategoryId,
      )
      if (!subcategoryItems.length) throw new Error('Expense subcategory not found')
      assertExpenseItemsUnreferenced(subcategoryItems, trackingSnapshot)
      assertAdvancedModelDeletionAccess(workspace, subcategoryItems)
      assertDeleteCategoryWriteLimit(
        section,
        subcategoryItems,
        linkedIncomeSnapshot,
        new Set(subcategoryItems.map(({ id }) => id)),
        linkedAssetsSnapshot,
        linkedExpensesSnapshot,
      )
      const removedIds = new Set(subcategoryItems.map(({ id }) => id))
      nextItems = existingItems.filter((candidate) => !removedIds.has(candidate.id))
      subcategoryItems.forEach((candidate) => transaction.delete(itemsReference.doc(candidate.id)))
      removeTrackingPreferences(transaction, trackingConfigReference, [subcategoryId], userId)
      response = { categoryId, subcategoryId }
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
        // While the whole section is still a template, a new empty category is one too.
        if (itemsAwaitValues(existingItems)) data.valuePending = true
        const reference = itemsReference.doc()
        transaction.set(reference, data)
        nextItems = [...nextItems, { id: reference.id, ...data }]
      }
      config.categories = nextCategories
      config.setupCompleted = true
      writeCategoryConfiguration(transaction, configReference, configSnapshot, nextCategories, userId)
      response = { categories: nextCategories }
    }

    // Throwing aborts the transaction, so nothing staged above is written.
    assertModelItemLimit(otherModelItems, existingItems.length, nextItems.length)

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

    const trackingMonth = removesExpenses ?
      documents(trackingSnapshot).find(({ id }) => id === `${year}-${month}`) :
      trackingSnapshot?.data()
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
      patches: linkPatches,
    })
    // A month the calendar close already froze is never rewritten by an ordinary mutation.
    if (open.status !== 'closed') writeOpenMonth(transaction, financialYearReference, open, openMonthBase, month)

    return { ...response, year }
  })
}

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
    delete supplied.valuePending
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
  // A Simple total becomes the Unclassified of its category; a residual keeps its level.
  const updated = validatedCanonicalItem(section, asResidual({
    ...cleanItem(source),
    ...remainder,
  }, source.isUnclassified ? source.unclassifiedLevel : 'category'))
  return { source: updated, items, preview }
}

/**
 * Subcategory an update persists. Only a detailed Asset can be reclassified, inside its category
 * (the taxonomy is checked by the canonical validation); every other update keeps the stored one.
 */
function updatedSubcategoryId(section, previous, item) {
  if (section !== 'assets') return previous.subcategoryId
  if (item?.categoryId != null && item.categoryId !== previous.categoryId) {
    throw new Error('An asset cannot change its category')
  }
  if (item?.subcategoryId == null || item.subcategoryId === previous.subcategoryId) {
    return previous.subcategoryId
  }
  if (previous.entryMode !== 'detailed' || previous.isUnclassified === true) {
    throw new Error('Only a detailed asset can change its subcategory')
  }
  return item.subcategoryId
}

/**
 * Returns the document reference appropriate for create, update, or delete.
 */
function resolveItemReference(itemsReference, operation, itemId) {
  if (operation === 'deleteCategory' || operation === 'deleteSubcategory' || CATEGORY_OPERATIONS.includes(operation)) return null
  if (operation === 'create') {
    return itemsReference.doc()
  }
  assertText(itemId, 'A model item is required')
  return itemsReference.doc(itemId)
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

function latestMortgageBalanceDate(item) {
  if (isCanonicalDate(item?.valueAsOfDate)) return item.valueAsOfDate
  const anchor = item?.detail?.mortgage?.balanceAnchor
  if (isCanonicalDate(anchor?.date) && Number(item?.balance) === Number(anchor?.amount)) {
    return anchor.date
  }
  throw new Error('Update the manual mortgage balance before resuming its model')
}

function assertExpenseItemsUnreferenced(items, trackingSnapshot) {
  const itemIds = new Set(items.map(({ id }) => id))
  const referenced = documents(trackingSnapshot).some((month) =>
    (month.entries || []).some(({ itemId }) => itemIds.has(itemId)) ||
    Object.keys(month.reconciliation || {}).some((itemId) => itemIds.has(itemId)),
  )
  if (referenced) throw new Error('Archive this expense because it has tracking history')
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

export { financialModelMutationInput, mutateFinancialModel, writeCategoryConfiguration }
export { openFinancialMonth, writeOpenMonth } from './open-month.js'
