/**
 * Member avatar contract shared by the SPA and `updateWorkspaceSettings`. The persisted value is the
 * colour ID; its background and text colours are the `--avatar-<id>-*` tokens of the design system.
 */
export const DEFAULT_AVATAR_COLOR = 'slate'
export const AVATAR_COLORS = [
  DEFAULT_AVATAR_COLOR,
  'blue',
  'sky',
  'teal',
  'green',
  'olive',
  'amber',
  'orange',
  'coral',
  'pink',
  'purple',
  'indigo',
]
export const AVATAR_INITIALS_MAX_LENGTH = 2

const AVATAR_INITIALS_PATTERN = /^[\p{L}\p{N}]{1,2}$/u

export function isAvatarColor(value) {
  return AVATAR_COLORS.includes(value)
}

/** Canonical uppercase initials, or `null` when they are not one or two letters or digits. */
export function normalizeAvatarInitials(value) {
  if (typeof value !== 'string') return null
  const initials = value.trim().normalize('NFC').toUpperCase()
  return AVATAR_INITIALS_PATTERN.test(initials) ? initials : null
}

/** Keeps only what can be part of the initials while the user types. */
export function sanitizeAvatarInitials(value) {
  const characters = String(value ?? '')
    .normalize('NFC')
    .toUpperCase()
    .match(/[\p{L}\p{N}]/gu)
  return (characters || []).slice(0, AVATAR_INITIALS_MAX_LENGTH).join('')
}

/** First letter or digit of the first two words of a display name; empty when it has none. */
export function deriveAvatarInitials(displayName) {
  const initials = String(displayName ?? '')
    .split('@')[0]
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] || '')
    .join('')
  return sanitizeAvatarInitials(initials)
}

/** Effective avatar of a member profile: customized values first, defaults otherwise. */
export function resolveMemberAvatar(member) {
  return {
    avatarInitials:
      normalizeAvatarInitials(member?.avatarInitials) || deriveAvatarInitials(member?.displayName),
    avatarColor: isAvatarColor(member?.avatarColor) ? member.avatarColor : DEFAULT_AVATAR_COLOR,
  }
}
