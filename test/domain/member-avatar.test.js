import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import messages from '@/i18n/en-US'
import {
  AVATAR_COLORS,
  DEFAULT_AVATAR_COLOR,
  deriveAvatarInitials,
  normalizeAvatarInitials,
  resolveMemberAvatar,
  sanitizeAvatarInitials,
} from '../../functions/shared/workspaces/member-avatar.js'

const tokens = Object.fromEntries(
  [
    ...readFileSync('src/css/foundation/_tokens.scss', 'utf8').matchAll(
      /^\s*--([\w-]+):\s*([^;]+);/gm,
    ),
  ].map(([, name, value]) => [name, value]),
)

function tokenColor(name) {
  const value = tokens[name]
  const reference = value?.match(/^var\(--([\w-]+)\)$/)
  return reference ? tokenColor(reference[1]) : value
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('member avatar', () => {
  it.each(AVATAR_COLORS)('%s has a label and an AA background/text pair', (color) => {
    const background = tokenColor(`avatar-${color}-background`)
    const text = tokenColor(`avatar-${color}-text`)
    expect(background).toMatch(/^#[0-9a-f]{6}$/i)
    expect(text).toMatch(/^#[0-9a-f]{6}$/i)
    expect((luminance(background) + 0.05) / (luminance(text) + 0.05)).toBeGreaterThanOrEqual(4.5)
    expect(messages.setup.members.avatar.colors[color]).toBeTruthy()
  })

  it.each([
    ['Joan', 'J'],
    ['joan colón jordà', 'JC'],
    ['joan@example.com', 'J'],
    ['(Àlex)  mas', 'ÀM'],
    ['', ''],
    [undefined, ''],
  ])('derives the initials of %s', (name, expected) => {
    expect(deriveAvatarInitials(name)).toBe(expected)
  })

  it('normalizes one or two letters or digits and rejects anything else', () => {
    expect(normalizeAvatarInitials(' jc ')).toBe('JC')
    expect(normalizeAvatarInitials('ñ1')).toBe('Ñ1')
    for (const value of ['', '  ', 'ABC', 'A B', '<b', '😀', null, 12, {}]) {
      expect(normalizeAvatarInitials(value)).toBeNull()
    }
  })

  it('cleans the initials while typing', () => {
    expect(sanitizeAvatarInitials('j-cx')).toBe('JC')
    expect(sanitizeAvatarInitials('😀')).toBe('')
    expect(sanitizeAvatarInitials(null)).toBe('')
  })

  it('resolves each field on its own and falls back to the defaults', () => {
    expect(resolveMemberAvatar({ displayName: 'Joan', avatarColor: 'teal' })).toEqual({
      avatarInitials: 'J',
      avatarColor: 'teal',
    })
    expect(
      resolveMemberAvatar({ displayName: 'Joan', avatarInitials: 'JX', avatarColor: 'neon' }),
    ).toEqual({ avatarInitials: 'JX', avatarColor: DEFAULT_AVATAR_COLOR })
    expect(resolveMemberAvatar(undefined)).toEqual({
      avatarInitials: '',
      avatarColor: DEFAULT_AVATAR_COLOR,
    })
  })
})
