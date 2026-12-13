import { describe, expect, it } from 'vitest'
import {
  allocateMoneyByOwnership,
  moneyForOwnershipScope,
  ownershipIncludesMember,
  reassignOwnershipShare,
  createEqualMemberOwnership,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'

describe('ownership', () => {
  it('creates ownership for one member', () => {
    expect(createEqualMemberOwnership(['a'])).toEqual({
      mode: 'single',
      shares: [{ memberId: 'a', percentage: 100 }],
    })
  })

  it('creates equal ownership for two members', () => {
    expect(createEqualMemberOwnership(['a', 'b']).shares).toEqual([
      { memberId: 'a', percentage: 50 },
      { memberId: 'b', percentage: 50 },
    ])
  })

  it('creates equal ownership for three members that adds up to 100%', () => {
    const ownership = createEqualMemberOwnership(['a', 'b', 'c'])

    expect(ownership.shares).toEqual([
      { memberId: 'a', percentage: 33.333 },
      { memberId: 'b', percentage: 33.333 },
      { memberId: 'c', percentage: 33.334 },
    ])
    expect(ownership.shares.reduce((sum, share) => sum + share.percentage, 0)).toBe(100)
  })

  it('accepts valid custom ownership', () => {
    expect(
      isValidOwnershipAllocation(
        {
          mode: 'shared',
          shares: [
            { memberId: 'a', percentage: 25 },
            { memberId: 'b', percentage: 75 },
          ],
        },
        ['a', 'b'],
      ),
    ).toBe(true)
  })

  it.each([
    ['does not add up to 100%', [{ memberId: 'a', percentage: 90 }], ['a']],
    ['contains an unknown member', [{ memberId: 'unknown', percentage: 100 }], ['a']],
    ['contains a negative percentage', [{ memberId: 'a', percentage: -10 }], ['a']],
    ['contains a percentage over 100', [{ memberId: 'a', percentage: 110 }], ['a']],
    [
      'contains a duplicate member',
      [
        { memberId: 'a', percentage: 50 },
        { memberId: 'a', percentage: 50 },
      ],
      ['a'],
    ],
  ])('rejects ownership that %s', (_case, shares, memberIds) => {
    expect(isValidOwnershipAllocation({ mode: 'shared', shares }, memberIds)).toBe(false)
  })
})

describe('allocation', () => {
  it.each([
    [100, [50, 50], { a: 50, b: 50 }],
    [100, [33, 67], { a: 33, b: 67 }],
    [100, [33.333, 33.333, 33.334], { a: 33.33, b: 33.33, c: 33.34 }],
    [0, [50, 50], { a: 0, b: 0 }],
    [10.01, [50, 50], { a: 5.01, b: 5 }],
  ])('allocates %s using %j', (value, percentages, expected) => {
    const memberIds = ['a', 'b', 'c'].slice(0, percentages.length)
    const ownership = {
      mode: percentages.length > 1 ? 'shared' : 'single',
      shares: memberIds.map((memberId, index) => ({
        memberId,
        percentage: percentages[index],
      })),
    }

    const allocation = allocateMoneyByOwnership(value, ownership, memberIds)
    expect(allocation).toEqual(expected)
    expect(Object.values(allocation).reduce((sum, amount) => sum + amount, 0)).toBe(value)
  })

  it('uses the same remainder allocation for an individual member value', () => {
    const ownership = createEqualMemberOwnership(['a', 'b', 'c'])

    expect(moneyForOwnershipScope(100, ownership, 'c')).toBe(33.34)
    expect(moneyForOwnershipScope(100, ownership, 'unknown')).toBe(0)
  })
})

describe('allocation properties', () => {
  it('treats a negative amount as zero because the financial contract only admits non-negative money', () => {
    const ownership = {
      mode: 'shared',
      shares: [
        { memberId: 'a', percentage: 60 },
        { memberId: 'b', percentage: 40 },
      ],
    }
    expect(allocateMoneyByOwnership(-10, ownership)).toEqual({ a: 0, b: 0 })
  })

  const cases = [
    [25, 25, 25, 25],
    [20, 20, 20, 20, 20],
    [33.333, 33.333, 33.334],
    [50, 25, 25],
    [1, 1, 98],
    [60, 40],
  ]
  const build = (percentages) => ({
    mode: 'shared',
    shares: percentages.map((percentage, index) => ({ memberId: `m${index}`, percentage })),
  })

  it('conserves the total, never goes negative and is deterministic for 0 to 500 cents', () => {
    for (const percentages of cases) {
      const ownership = build(percentages)
      for (let cents = 0; cents <= 500; cents += 1) {
        const first = allocateMoneyByOwnership(cents / 100, ownership)
        const amounts = Object.values(first)
        expect(amounts.every((amount) => amount >= 0)).toBe(true)
        expect(Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100)).toBe(cents)
        expect(allocateMoneyByOwnership(cents / 100, ownership)).toEqual(first)
      }
    }
  })

  it('splits 0.02 between four equal members without a negative share', () => {
    expect(allocateMoneyByOwnership(0.02, build([25, 25, 25, 25]))).toEqual({
      m0: 0.01,
      m1: 0.01,
      m2: 0,
      m3: 0,
    })
  })

  it('conserves the total when the percentages do not add up to 100', () => {
    expect(allocateMoneyByOwnership(2000, build([30]))).toEqual({ m0: 2000 })
    expect(allocateMoneyByOwnership(10, build([30, 30]))).toEqual({ m0: 5, m1: 5 })
  })
})

describe('member ownership reassignment', () => {
  const shared = {
    mode: 'shared',
    shares: [
      { memberId: 'a', percentage: 60 },
      { memberId: 'b', percentage: 40 },
    ],
  }

  it('moves the whole share to the chosen member and keeps the total at 100', () => {
    expect(reassignOwnershipShare(shared, 'b', 'a')).toEqual({
      mode: 'single',
      shares: [{ memberId: 'a', percentage: 100 }],
    })
  })

  it('adds a new share when the target had none', () => {
    expect(
      reassignOwnershipShare(
        { mode: 'single', shares: [{ memberId: 'b', percentage: 100 }] },
        'b',
        'c',
      ),
    ).toEqual({
      mode: 'single',
      shares: [{ memberId: 'c', percentage: 100 }],
    })
  })

  it('leaves ownership untouched when the member is not part of it', () => {
    expect(reassignOwnershipShare(shared, 'x', 'a')).toEqual(shared)
    expect(ownershipIncludesMember(shared, 'x')).toBe(false)
    expect(ownershipIncludesMember(shared, 'b')).toBe(true)
  })

  it('keeps fractional shares exact to three decimals', () => {
    const result = reassignOwnershipShare(
      {
        mode: 'shared',
        shares: [
          { memberId: 'a', percentage: 33.333 },
          { memberId: 'b', percentage: 33.333 },
          { memberId: 'c', percentage: 33.334 },
        ],
      },
      'c',
      'a',
    )
    expect(result.shares.reduce((sum, share) => sum + share.percentage, 0)).toBeCloseTo(100, 6)
  })
})
