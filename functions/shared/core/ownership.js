/**
 * Allocates monetary values across workspace ownership shares and validates, clones, or scopes canonical ownership structures.
 */
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from './money.js'

/**
 * Allocates a non-negative amount across ownership shares in integer cents.
 *
 * Largest-remainder method: every share first receives the floor of its exact portion and the
 * leftover cents go to the largest fractional parts (ties go to the earlier share). The member
 * amounts therefore always sum exactly to the total, are never negative, and the result depends only
 * on the inputs. Percentages are weighed against their own sum, so a valid allocation (100 %) is
 * exact and an invalid one never loses or invents money; rejecting it is the validator's job.
 */
export function allocateMoneyByOwnership(value, ownership, memberIds = []) {
  const amountInCents = BigInt(Math.round(Math.max(0, roundMoneyOrZero(value)) * 100))
  const shares = (ownership?.shares || [])
    .map((share) => ({
      memberId: share.memberId,
      weight: BigInt(Math.round(Number(share.percentage) * 1000)),
    }))
    .filter((share) => share.weight > 0n)
  const values = Object.fromEntries(memberIds.filter(Boolean).map((memberId) => [memberId, 0]))
  const totalWeight = shares.reduce((sum, share) => sum + share.weight, 0n)
  if (!totalWeight) return values

  const portions = shares.map((share) => ({
    ...share,
    cents: (amountInCents * share.weight) / totalWeight,
    remainder: (amountInCents * share.weight) % totalWeight,
  }))
  let leftover = Number(amountInCents - portions.reduce((sum, share) => sum + share.cents, 0n))
  const byRemainder = portions
    .map((share, index) => ({ share, index }))
    .sort((left, right) =>
      left.share.remainder === right.share.remainder ?
        left.index - right.index :
        left.share.remainder > right.share.remainder ? -1 : 1,
    )
  for (const { share } of byRemainder) {
    if (leftover <= 0) break
    share.cents += 1n
    leftover -= 1
  }
  for (const share of portions) {
    values[share.memberId] = roundMoneyOrZero((values[share.memberId] || 0) + Number(share.cents) / 100)
  }
  return values
}

/** Creates a complete ownership allocation for one member. */
export function createSingleMemberOwnership(memberId) {
  return { mode: 'single', shares: memberId ? [{ memberId, percentage: 100 }] : [] }
}

/** Creates an equal allocation whose percentages sum exactly to 100 at three-decimal precision. */
export function createEqualMemberOwnership(memberIds) {
  const uniqueMemberIds = [...new Set(memberIds.filter(Boolean))]
  if (uniqueMemberIds.length <= 1) return createSingleMemberOwnership(uniqueMemberIds[0])
  const basePercentage = Math.floor(100000 / uniqueMemberIds.length) / 1000
  let assigned = 0
  return {
    mode: 'shared',
    shares: uniqueMemberIds.map((memberId, index) => {
      const percentage =
        index === uniqueMemberIds.length - 1 ?
          Math.round((100 - assigned) * 1000) / 1000 :
          basePercentage
      assigned += percentage
      return { memberId, percentage }
    }),
  }
}

/** Returns a detached, numerically normalized ownership value. */
export function cloneOwnershipAllocation(ownership) {
  const shares = (ownership?.shares || []).map((share) => ({
    memberId: share.memberId,
    percentage: Number(share.percentage),
  }))
  return { mode: ownership?.mode || (shares.length > 1 ? 'shared' : 'single'), shares }
}

/** Validates unique, allowed member shares that total 100 percent. */
export function isValidOwnershipAllocation(ownership, memberIds = []) {
  if (!ownership?.shares?.length) return false
  const allowedMembers = new Set(memberIds)
  const uniqueMembers = new Set()
  const total = ownership.shares.reduce((sum, share) => {
    const percentage = Number(share.percentage)
    if (
      !allowedMembers.has(share.memberId) ||
      uniqueMembers.has(share.memberId) ||
      !Number.isFinite(percentage) ||
      percentage < 0 ||
      percentage > 100
    ) return NaN
    uniqueMembers.add(share.memberId)
    return sum + percentage
  }, 0)
  return Number.isFinite(total) && Math.abs(total - 100) < 0.001
}

/** Applies ownership to one member, or returns the full amount for aggregate scope. */
export function moneyForOwnershipScope(value, ownership, memberId) {
  const amount = normalizeNonNegativeMoneyOrNull(value) || 0
  if (!memberId || memberId === 'all') return amount
  return allocateMoneyByOwnership(amount, ownership)[memberId] || 0
}

/** Reports whether an ownership allocation references the member at all (even with 0 %). */
export function ownershipIncludesMember(ownership, memberId) {
  return (ownership?.shares || []).some((share) => share.memberId === memberId)
}

/**
 * Moves the whole share of one member to another member (explicit reassignment, never automatic).
 * The target keeps its own share and receives the departing one; percentages stay at three decimals
 * and add up to exactly 100. Order is preserved and the mode follows the number of shares.
 */
export function reassignOwnershipShare(ownership, fromMemberId, toMemberId) {
  const shares = (ownership?.shares || []).map((share) => ({
    memberId: share.memberId,
    percentage: Number(share.percentage),
  }))
  const moved = shares.find((share) => share.memberId === fromMemberId)
  if (!moved || fromMemberId === toMemberId) return cloneOwnershipAllocation(ownership)

  const rest = shares.filter((share) => share.memberId !== fromMemberId)
  const target = rest.find((share) => share.memberId === toMemberId)
  if (target) target.percentage = Math.round((target.percentage + moved.percentage) * 1000) / 1000
  else rest.push({ memberId: toMemberId, percentage: moved.percentage })
  return { mode: rest.length > 1 ? 'shared' : 'single', shares: rest }
}
