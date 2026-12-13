/**
 * The single operation that removes a member from a workspace: expulsion by the owner, voluntary
 * leave, and account deletion all use it. The member's whole ownership share in the current model
 * passes to the owner (other members' percentages and every amount stay as they are), the open month
 * is rebuilt with the canonical projection, and membership is revoked, all in one transaction.
 * Closed months and every Tracker month other than the open one are never touched.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { calculatePositionsAt } from '../../shared/positions/position-calculations.js'
import { ownershipIncludesMember, reassignOwnershipShare } from '../../shared/core/ownership.js'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { openFinancialMonth, writeOpenMonth } from '../financial-model/service.js'

const MODULES = ['assets', 'liabilities', 'income', 'expenses']
const COLLECTIONS = {
  assets: 'modelAssets',
  liabilities: 'modelLiabilities',
  income: 'modelIncome',
  expenses: 'modelExpenses',
}
// Only simple-valued positions carry their own category-level ownership.
const CATEGORY_OWNERSHIP_MODULES = ['assets', 'liabilities']
export const FORMER_MEMBER_PLACEHOLDER_NAME = 'Former member'

function memberError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/**
 * Removes `memberId` on behalf of `actorId`: the owner may remove any other member, and a member may
 * remove themselves. The owner can never be removed. `anonymize` drops the name kept for history.
 */
export async function removeWorkspaceMember(
  firestore,
  { workspaceId, actorId, memberId, anonymize = false },
) {
  assertMutableWorkspaceId(workspaceId)
  const today = dateInFinancialTimeZone()
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const workspaceReference = firestore.collection('workspaces').doc(workspaceId)
  const itemReferences = (module) => workspaceReference.collection(COLLECTIONS[module])
  const configReference = (module) => workspaceReference.collection('modelConfig').doc(module)
  const trackingReference = workspaceReference.collection('expenseTracking').doc(`${year}-${month}`)
  const yearReference = workspaceReference.collection('financialYears').doc(String(year))

  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, yearSnapshot, trackingSnapshot, ...rest] = await Promise.all([
      transaction.get(workspaceReference),
      transaction.get(yearReference),
      transaction.get(trackingReference),
      ...MODULES.map((module) => transaction.get(itemReferences(module))),
      ...MODULES.map((module) => transaction.get(configReference(module))),
    ])
    const workspace = workspaceSnapshot.data()
    if (!workspaceSnapshot.exists || workspace?.deletionPendingAt) {
      throw memberError('not-found', 'The workspace does not exist')
    }
    const ownerId = Object.keys(workspace.members || {}).find(
      (id) => workspace.members[id]?.role === 'owner',
    )
    if (!ownerId) throw memberError('failed-precondition', 'The workspace has no owner')
    const isMember = (id) => workspace.memberIds?.includes(id) === true
    if (!isMember(actorId) || (actorId !== memberId && actorId !== ownerId)) {
      throw memberError('permission-denied', 'Only the owner can remove other members')
    }
    if (!isMember(memberId)) throw memberError('not-found', 'The member does not belong to this workspace')
    if (memberId === ownerId) {
      throw memberError('failed-precondition', 'The owner cannot leave; delete the workspace instead')
    }

    const items = Object.fromEntries(
      MODULES.map((module, index) => [
        module,
        rest[index].docs.map((document) => ({ id: document.id, ...document.data() })),
      ]),
    )
    const config = Object.fromEntries(
      MODULES.map((module, index) => [module, rest[MODULES.length + index].data() || {}]),
    )
    const trackingMonth = trackingSnapshot.exists ? trackingSnapshot.data() : { entries: [] }
    const openMonthBase = await openFinancialMonth(transaction, workspaceReference, {
      financialYear: yearSnapshot.exists ? yearSnapshot.data() : null,
      year,
      month,
      today,
      workspaceEntitlement: workspace.entitlement,
    })

    // ---- reads are over: compute the new model in memory --------------------------------------
    const toOwner = (ownership) => reassignOwnershipShare(ownership, memberId, ownerId)
    const writes = []
    const nextItems = {}
    for (const module of MODULES) {
      nextItems[module] = items[module].map((item) => {
        if (!ownershipIncludesMember(item.ownership, memberId)) return item
        const ownership = toOwner(item.ownership)
        writes.push([
          itemReferences(module).doc(item.id),
          { ownership, updatedAt: FieldValue.serverTimestamp(), updatedBy: actorId },
        ])
        return { ...item, ownership }
      })
    }
    const nextConfig = { ...config }
    for (const module of CATEGORY_OWNERSHIP_MODULES) {
      const categories = Object.fromEntries(
        Object.entries(config[module].categories || {}).map(([id, category]) => [
          id,
          ownershipIncludesMember(category?.ownership, memberId) ?
            { ...category, ownership: toOwner(category.ownership) } :
            category,
        ]),
      )
      if (JSON.stringify(categories) === JSON.stringify(config[module].categories || {})) continue
      nextConfig[module] = { ...config[module], categories }
      writes.push([
        configReference(module),
        { categories, updatedAt: FieldValue.serverTimestamp(), updatedBy: actorId },
      ])
    }
    const entries = (trackingMonth.entries || []).map((entry) =>
      ownershipIncludesMember(entry.ownership, memberId) ?
        { ...entry, ownership: toOwner(entry.ownership) } :
        entry,
    )
    const nextTracking = { ...trackingMonth, entries }
    if (JSON.stringify(entries) !== JSON.stringify(trackingMonth.entries || [])) {
      writes.push([trackingReference, { entries, updatedAt: FieldValue.serverTimestamp() }])
    }

    const positions = calculatePositionsAt({
      assets: nextItems.assets,
      liabilities: nextItems.liabilities,
      asOfDate: today,
      workspaceEntitlement: workspace.entitlement,
    })
    const open = applyModelToOpenMonth(openMonthBase, {
      year,
      month,
      today,
      config: nextConfig,
      assets: positions.assets,
      liabilities: positions.liabilities,
      income: nextItems.income,
      expenses: nextItems.expenses,
      sections: MODULES,
      trackingMonth: nextTracking,
      workspaceEntitlement: workspace.entitlement,
    })

    // ---- writes: model, open month and membership together --------------------------------------
    for (const [reference, data] of writes) transaction.update(reference, data)
    if (open.status !== 'closed') writeOpenMonth(transaction, yearReference, open, openMonthBase, month)

    const members = { ...workspace.members }
    const displayName = anonymize ? FORMER_MEMBER_PLACEHOLDER_NAME : members[memberId]?.displayName || ''
    delete members[memberId]
    const memberIds = workspace.memberIds.filter((id) => id !== memberId)
    transaction.update(workspaceReference, {
      memberIds,
      members,
      // Kept only so closed months stay readable; it grants and means nothing else.
      formerMembers: {
        ...workspace.formerMembers,
        [memberId]: { displayName, leftAt: FieldValue.serverTimestamp() },
      },
      type: memberIds.length > 1 ? 'shared' : 'personal',
      updatedAt: FieldValue.serverTimestamp(),
    })
    return { status: 'removed', workspaceId, memberId }
  })
}
