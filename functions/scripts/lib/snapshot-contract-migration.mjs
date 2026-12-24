// Migration of existing workspaces to the `financialYears` snapshot contract: links, ownership,
// original principal and module availability recorded per month, plus the explicit sync decision of
// every stored link. Planning is pure; the Firestore I/O is at the bottom and the CLI lives in
// `migrate-snapshot-contract.mjs`.
//
// Closed months never recorded these facts, so their values come from a mapping the user reviews.
// The open month is completed from the current model, which is exactly what it describes. Nothing
// else is touched: no amount, ID, status or `updatedAt` (the month close reads that timestamp).
import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs'
import { availableWealthAt } from '../../shared/positions/available-wealth.js'
import { getAssetCategory } from '../../shared/assets/categories.js'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { MODULE_STATUSES } from '../../shared/core/module-status.js'
import { cloneOwnershipAllocation } from '../../shared/core/ownership.js'
import {
  FINANCIAL_LINKS,
  snapshotLinkFields,
} from '../../shared/financial-links/index.js'
import { projectedFinancialYearBytes } from '../../shared/positions/year-size.js'
import { decodeValue, encodeValue, sha256 } from './history-transition.mjs'

export const MAPPING_FORMAT = 'worthward-snapshot-contract-mapping@1'
const BACKUP_FORMAT = 'worthward-snapshot-contract-backup@1'
const SECTIONS = ['assets', 'liabilities', 'income', 'expenses']
const COLLECTIONS = {
  assets: 'modelAssets',
  liabilities: 'modelLiabilities',
  income: 'modelIncome',
  expenses: 'modelExpenses',
}
const LINKS_BY_FIELD = new Map(
  Object.values(FINANCIAL_LINKS).map((link) => [link.owner.field, link]),
)
const SYNC_FIELDS = new Map(
  Object.values(FINANCIAL_LINKS)
    .filter(({ syncField }) => syncField)
    .map((link) => [link.syncField, link.owner.field]),
)

/** `[{ period, year, key, month }]` for every recorded month of the workspace, oldest first. */
function recordedMonths(years) {
  return Object.entries(years)
    .flatMap(([year, data]) =>
      Object.entries(data.months || {})
        .filter(([, month]) => ['closed', 'current'].includes(month?.positionStatus))
        .map(([key, month]) => ({ period: `${year}-${key}`, year, key, month })),
    )
    .sort((first, second) => first.period.localeCompare(second.period))
}

function* snapshotItems(month) {
  for (const section of SECTIONS) {
    for (const [categoryId, category] of Object.entries(month?.[section]?.categories || {})) {
      for (const [subcategoryId, subcategory] of Object.entries(category?.subcategories || {})) {
        for (const [itemId, item] of Object.entries(subcategory?.items || {})) {
          yield { section, categoryId, subcategoryId, itemId, item }
        }
      }
    }
  }
}

function monthItemIds(month, section) {
  const ids = new Map()
  for (const entry of snapshotItems(month)) {
    if (entry.section === section) ids.set(entry.itemId, entry)
  }
  return ids
}

/** The contract fields one snapshot item must hold. */
function requiredFields({ section, categoryId, subcategoryId }) {
  return [
    ...Object.keys(snapshotLinkFields(section, { categoryId, subcategoryId })),
    ...(section === 'liabilities' && categoryId === 'mortgage' ? ['originalPrincipal'] : []),
    'ownership',
  ]
}

const ownershipOf = (ownership) =>
  ownership?.shares?.length ? cloneOwnershipAllocation(ownership) : null

/** Value a closed month is proposed to record for one field, with the reason. */
function proposeField(field, entry, month, model) {
  const doc = model[entry.section][entry.itemId]
  if (field === 'ownership') return proposeOwnership(entry, doc)
  if (field === 'originalPrincipal') {
    const principal = doc?.detail?.mortgage?.originalPrincipal ?? null
    if (principal != null) return { value: principal, note: 'Del modelo hipotecario actual' }
    return {
      value: null,
      note: doc ? 'La hipoteca no tiene modelo hoy: desconocido' : 'La hipoteca ya no existe: desconocido',
    }
  }
  const linkField = SYNC_FIELDS.get(field) || field
  const link = LINKS_BY_FIELD.get(linkField)
  const current = doc?.[linkField] ?? null
  const target = current ? monthItemIds(month, link.counterpart.section).get(current) : null
  if (SYNC_FIELDS.has(field)) {
    if (!target) return { value: false, note: 'Sin vínculo en ese mes' }
    return { value: doc[field] !== false, note: 'Decisión de sync actual' }
  }
  if (!doc) return { value: null, note: 'REVISAR: el ítem ya no existe en el modelo' }
  if (!current) return { value: null, note: 'Hoy no tiene vínculo' }
  if (!target) return { value: null, note: 'REVISAR: el ítem vinculado hoy no existía ese mes' }
  return { value: current, note: `Vínculo actual → ${target.item.itemName || current}` }
}

function proposeOwnership(entry, doc) {
  const { item } = entry
  const basis = entry.section === 'expenses' ? item.estimatedMemberValues : item.memberValues
  const members = Object.keys(basis || {})
  if (members.length === 1) {
    return {
      value: { mode: 'single', shares: [{ memberId: members[0], percentage: 100 }] },
      note: 'Seguro: un único miembro',
    }
  }
  const total = members.reduce((sum, id) => sum + (Number(basis[id]) || 0), 0)
  const split =
    total > 0
      ? members.map((id) => `${id} ${((basis[id] / total) * 100).toFixed(1)}%`).join(', ')
      : 'sin importes'
  const current = ownershipOf(doc?.ownership)
  return {
    value: null,
    note: `Desconocido. Los importes dan: ${split}. Ownership actual: ${
      current ? current.shares.map((s) => `${s.memberId} ${s.percentage}%`).join(', ') : 'ninguno'
    }`,
  }
}

function proposeModuleStatus(month) {
  return Object.fromEntries(
    SECTIONS.map((section) => [section, monthItemIds(month, section).size ? 'ready' : null]),
  )
}

/** Builds the reviewable mapping of one workspace. Pure. */
export function prepareMapping({ workspaceId, projectId, years, model }, { today }) {
  const openPeriod = today.slice(0, 7)
  const groups = new Map()
  const moduleStatus = []
  for (const { period, month } of recordedMonths(years)) {
    if (period === openPeriod && month.positionStatus === 'current') continue
    if (!month.moduleStatus) moduleStatus.push({ period, value: proposeModuleStatus(month) })
    for (const entry of snapshotItems(month)) {
      for (const field of requiredFields(entry)) {
        if (Object.hasOwn(entry.item, field)) continue
        const { value, note } = proposeField(field, entry, month, model)
        const key = sha256([entry.section, entry.itemId, field, value, note])
        if (!groups.has(key)) {
          groups.set(key, {
            section: entry.section,
            itemId: entry.itemId,
            name: entry.item.itemName || entry.itemId,
            field,
            periods: [],
            value,
            note,
          })
        }
        groups.get(key).periods.push(period)
      }
    }
  }

  const syncDecisions = []
  for (const [syncField, linkField] of SYNC_FIELDS) {
    const { section } = LINKS_BY_FIELD.get(linkField).owner
    for (const [itemId, doc] of Object.entries(model[section])) {
      if (!doc[linkField] || typeof doc[syncField] === 'boolean') continue
      syncDecisions.push({
        section,
        itemId,
        name: doc.itemName || itemId,
        field: syncField,
        value: true,
        note: 'Vínculo anterior sin decisión guardada: hoy se comporta como sincronizado',
      })
    }
  }

  return {
    format: MAPPING_FORMAT,
    projectId,
    workspaceId,
    preparedOn: today,
    history: [...groups.values()],
    moduleStatus,
    model: syncDecisions,
  }
}

/** Problems of the model itself that the new contract would surface. Informative. */
export function modelWarnings(model) {
  return Object.entries(model.assets)
    .filter(([, doc]) => !getAssetCategory(doc.categoryId)?.subcategories.includes(doc.subcategoryId))
    .map(
      ([id, doc]) =>
        `modelAssets/${id} (${doc.itemName}): subcategoría "${doc.subcategoryId}" fuera de la taxonomía de "${doc.categoryId}"`,
    )
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function fieldValueProblem(field, value, entry, month) {
  if (field === 'ownership') {
    if (value === null) return null
    const shares = isObject(value) && Array.isArray(value.shares) ? value.shares : []
    const total = shares.reduce((sum, share) => sum + Number(share?.percentage), 0)
    const valid =
      shares.length > 0 &&
      shares.every((share) => typeof share.memberId === 'string' && share.percentage >= 0) &&
      new Set(shares.map((share) => share.memberId)).size === shares.length &&
      Math.abs(total - 100) < 0.001 &&
      value.mode === (shares.length > 1 ? 'shared' : 'single')
    return valid ? null : 'ownership debe ser null o { mode, shares } sumando 100'
  }
  if (field === 'originalPrincipal') {
    return value === null || (Number.isFinite(value) && value >= 0)
      ? null
      : 'originalPrincipal debe ser null o un número no negativo'
  }
  if (SYNC_FIELDS.has(field)) return typeof value === 'boolean' ? null : `${field} debe ser true o false`
  if (value === null) return null
  const link = LINKS_BY_FIELD.get(field)
  return monthItemIds(month, link.counterpart.section).has(value)
    ? null
    : `${field} apunta a "${value}", que no existe en ${link.counterpart.section} ese mes`
}

/**
 * Computes the documents the mapping produces. Returns blockers instead of throwing: with any
 * blocker nothing may be written. `changes` lists, per document path, the Firestore field paths to
 * set and the full document before and after.
 */
export function planMigration({ workspaceId, years, model, config }, mapping, { today }) {
  const blockers = []
  if (mapping?.format !== MAPPING_FORMAT) return { blockers: ['Formato de mapeo desconocido'], changes: [] }
  if (mapping.workspaceId !== workspaceId) return { blockers: ['El mapeo es de otro workspace'], changes: [] }

  const reviewed = new Map()
  for (const entry of mapping.history) {
    for (const period of entry.periods) {
      const key = [period, entry.section, entry.itemId, entry.field].join('|')
      if (reviewed.has(key)) blockers.push(`Valor duplicado en el mapeo: ${key}`)
      reviewed.set(key, entry.value)
    }
  }
  const reviewedStatus = new Map(mapping.moduleStatus.map((entry) => [entry.period, entry.value]))

  const openPeriod = today.slice(0, 7)
  const next = structuredCloneYears(years)
  const changes = []
  const touched = new Map()

  for (const { period, year, key, month } of recordedMonths(next)) {
    const open = period === openPeriod && month.positionStatus === 'current'
    const paths = new Set()
    for (const entry of snapshotItems(month)) {
      const missing = requiredFields(entry).filter((field) => !Object.hasOwn(entry.item, field))
      if (!missing.length) continue
      const doc = model[entry.section][entry.itemId]
      for (const field of missing) {
        let value
        if (open) {
          value = openMonthValue(field, entry, doc, mapping)
        } else {
          const reviewKey = [period, entry.section, entry.itemId, field].join('|')
          if (!reviewed.has(reviewKey)) {
            blockers.push(`Sin valor revisado: ${reviewKey} (vuelve a ejecutar prepare)`)
            continue
          }
          value = reviewed.get(reviewKey)
          const problem = fieldValueProblem(field, value, entry, month)
          if (problem) blockers.push(`${period} ${entry.section}/${entry.itemId}: ${problem}`)
        }
        entry.item[field] = value
      }
      paths.add(entry.section)
    }
    if (!month.moduleStatus || SECTIONS.some((section) => !Object.hasOwn(month.moduleStatus, section))) {
      const value = open ? openModuleStatus(month, config) : reviewedStatus.get(period)
      if (!isObject(value) || SECTIONS.some((s) => value[s] !== null && !MODULE_STATUSES.includes(value[s]))) {
        blockers.push(`${period}: moduleStatus sin revisar o con un estado inválido`)
      } else {
        month.moduleStatus = { ...value, ...month.moduleStatus }
        paths.add('moduleStatus')
      }
    }
    blockers.push(...monthLinkProblems(period, month))
    if (!paths.size) continue
    if (!touched.has(year)) touched.set(year, [])
    touched.get(year).push(...[...paths].map((path) => `months.${key}.${path}`))
  }

  for (const [year, fields] of touched) {
    changes.push({
      path: `workspaces/${workspaceId}/financialYears/${year}`,
      fields,
      before: years[year],
      after: next[year],
    })
  }

  const decisions = new Map(mapping.model.map((entry) => [`${entry.section}|${entry.itemId}|${entry.field}`, entry.value]))
  for (const [syncField, linkField] of SYNC_FIELDS) {
    const { section } = LINKS_BY_FIELD.get(linkField).owner
    for (const [itemId, doc] of Object.entries(model[section])) {
      if (!doc[linkField] || typeof doc[syncField] === 'boolean') continue
      const value = decisions.get(`${section}|${itemId}|${syncField}`)
      if (typeof value !== 'boolean') {
        blockers.push(`Sin decisión de sync revisada: ${section}/${itemId}.${syncField}`)
        continue
      }
      changes.push({
        path: `workspaces/${workspaceId}/${COLLECTIONS[section]}/${itemId}`,
        fields: [syncField],
        before: doc,
        after: { ...doc, [syncField]: value },
      })
    }
  }

  return { blockers, changes }
}

function structuredCloneYears(years) {
  // Timestamps must survive the copy, so only the containers that are edited are cloned.
  return Object.fromEntries(
    Object.entries(years).map(([year, data]) => [
      year,
      {
        ...data,
        months: Object.fromEntries(
          Object.entries(data.months || {}).map(([key, month]) => [key, cloneMonth(month)]),
        ),
      },
    ]),
  )
}

function cloneMonth(month) {
  const copy = { ...month }
  for (const section of SECTIONS) {
    if (month?.[section]) copy[section] = JSON.parse(JSON.stringify(month[section]))
  }
  return copy
}

function openMonthValue(field, entry, doc, mapping) {
  if (field === 'ownership') return ownershipOf(doc?.ownership)
  if (field === 'originalPrincipal') return doc?.detail?.mortgage?.originalPrincipal ?? null
  if (SYNC_FIELDS.has(field)) {
    if (!doc?.[SYNC_FIELDS.get(field)]) return false
    if (typeof doc[field] === 'boolean') return doc[field]
    return (
      mapping.model.find(
        (decision) =>
          decision.section === entry.section && decision.itemId === entry.itemId && decision.field === field,
      )?.value === true
    )
  }
  return doc?.[field] ?? null
}

function openModuleStatus(month, config) {
  return Object.fromEntries(
    SECTIONS.map((section) => {
      const categories = config[section]?.categories || {}
      if (!config[section]?.setupCompleted) return [section, 'not-configured']
      if (!Object.values(categories).some((category) => category?.enabled)) return [section, 'not-applicable']
      return [section, monthItemIds(month, section).size ? 'ready' : 'empty']
    }),
  )
}

/** A mortgage belongs to one property, one payment expense; a portfolio to one dividend income. */
function monthLinkProblems(period, month) {
  const problems = []
  const taken = new Map()
  for (const { section, itemId, item } of snapshotItems(month)) {
    for (const link of Object.values(FINANCIAL_LINKS)) {
      if (link.owner.section !== section || link.counterpartLimit !== 1) continue
      const target = item[link.owner.field]
      if (!target) {
        if (link.syncField && item[link.syncField] === true) {
          problems.push(`${period} ${section}/${itemId}: ${link.syncField} no puede ser true sin vínculo`)
        }
        continue
      }
      const key = `${link.owner.field}|${target}`
      if (taken.has(key)) problems.push(`${period}: ${taken.get(key)} y ${itemId} comparten ${link.owner.field} "${target}"`)
      else taken.set(key, itemId)
    }
  }
  return problems
}

/**
 * Available Wealth of every recorded month as the app shows it today and as it will show it with
 * `years` migrated. Since 2026-12-24 Freedom is gross (no liability is subtracted), so the mortgage
 * links no longer change it and this comparison only covers assets; the script was run earlier with
 * the net definition.
 */
export function freedomComparison(years, migratedYears, model) {
  const currentHomeMortgages = Object.values(model.assets)
    .filter((doc) => doc.subcategoryId === 'primary_home' && doc.mortgageLiabilityId)
    .map((doc) => doc.mortgageLiabilityId)
  return recordedMonths(years).map(({ period, year, key, month }) => {
    const legacyHomes = {
      items: Object.fromEntries(currentHomeMortgages.map((id) => [id, { mortgageLiabilityId: id }])),
    }
    const realEstate = month.assets?.categories?.real_estate
    const home = realEstate?.subcategories?.primary_home
    const asToday = {
      months: {
        [key]: {
          ...month,
          assets: {
            categories: {
              ...month.assets?.categories,
              real_estate: {
                ...realEstate,
                subcategories: {
                  ...realEstate?.subcategories,
                  primary_home: { total: home?.total || 0, ...legacyHomes },
                },
              },
            },
          },
        },
      },
    }
    return {
      period,
      today: availableWealthAt(asToday, key),
      migrated: availableWealthAt(migratedYears[year], key),
    }
  })
}

const FIELD_LABELS = {
  mortgageLiabilityId: 'Hipoteca vinculada',
  propertyAssetId: 'Inmueble vinculado',
  portfolioAssetId: 'Portfolio vinculado',
  portfolioIncomeSync: 'Dividendos sincronizados',
  liabilityId: 'Hipoteca vinculada',
  mortgagePaymentSync: 'Cuota sincronizada',
  originalPrincipal: 'Capital original',
}

function periodLabel(periods) {
  return periods.length > 3 ? `${periods[0]} … ${periods.at(-1)} (${periods.length} meses)` : periods.join(', ')
}

/** Human-readable review of one workspace's mapping. */
export function renderReview({ workspaceId, years, model, config }, mapping, { today }) {
  const plan = planMigration({ workspaceId, years, model, config }, mapping, { today })
  const lines = [
    `# Migración de snapshots — workspace ${workspaceId}`,
    '',
    `Preparado el ${mapping.preparedOn}. Este archivo es solo para leer; lo que se aplica es el \`.mapping.json\`.`,
    '',
    '## Financial Freedom: patrimonio invertible por mes',
    '',
  ]
  if (plan.blockers.length) {
    lines.push('No se puede calcular todavía. Hay que resolver:', '', ...plan.blockers.map((b) => `- ${b}`), '')
  } else {
    const migrated = { ...years }
    for (const change of plan.changes) {
      if (change.path.includes('/financialYears/')) migrated[change.path.split('/').at(-1)] = change.after
    }
    lines.push('| Mes | Hoy en la app | Tras migrar | Diferencia |', '|---|---:|---:|---:|')
    for (const row of freedomComparison(years, migrated, model)) {
      const delta = Math.round((row.migrated - row.today) * 100) / 100
      lines.push(`| ${row.period} | ${row.today.toFixed(2)} | ${row.migrated.toFixed(2)} | ${delta ? delta.toFixed(2) : '—'} |`)
    }
    lines.push('')
  }

  lines.push('## Vínculos y capital original en meses cerrados', '')
  const facts = mapping.history.filter((entry) => entry.field !== 'ownership')
  if (!facts.length) lines.push('Nada que revisar.', '')
  else {
    lines.push('| Ítem | Campo | Meses | Se grabará | Motivo |', '|---|---|---|---|---|')
    for (const entry of facts) {
      lines.push(`| ${entry.name} | ${FIELD_LABELS[entry.field] || entry.field} | ${periodLabel(entry.periods)} | \`${JSON.stringify(entry.value)}\` | ${entry.note} |`)
    }
    lines.push('')
  }

  const ownership = mapping.history.filter((entry) => entry.field === 'ownership')
  const known = ownership.filter((entry) => entry.value)
  const unknown = ownership.filter((entry) => !entry.value)
  lines.push('## Ownership en meses cerrados', '')
  lines.push(`- Seguro (un único miembro): ${known.reduce((n, e) => n + e.periods.length, 0)} registros de ítem y mes.`)
  lines.push(`- Desconocido (se grabará \`null\` salvo que lo rellenes): ${unknown.reduce((n, e) => n + e.periods.length, 0)}.`, '')
  if (unknown.length) {
    lines.push('| Sección | Ítem | Meses | Detalle |', '|---|---|---|---|')
    for (const entry of unknown) lines.push(`| ${entry.section} | ${entry.name} | ${periodLabel(entry.periods)} | ${entry.note} |`)
    lines.push('')
  }

  lines.push('## Disponibilidad por módulo en meses cerrados', '')
  if (!mapping.moduleStatus.length) lines.push('Nada que revisar.', '')
  else {
    lines.push('`ready` si el mes tiene ítems en ese módulo; `null` (desconocido) si no.', '')
    lines.push('| Mes | Assets | Liabilities | Income | Expenses |', '|---|---|---|---|---|')
    for (const { period, value } of mapping.moduleStatus) {
      lines.push(`| ${period} | ${SECTIONS.map((s) => value[s] ?? 'null').join(' | ')} |`)
    }
    lines.push('')
  }

  lines.push('## Vínculos actuales sin decisión de sync', '')
  if (!mapping.model.length) lines.push('Ninguno.', '')
  else {
    for (const entry of mapping.model) lines.push(`- ${entry.section} · ${entry.name}: \`${entry.field}: ${entry.value}\` — ${entry.note}`)
    lines.push('')
  }

  const warnings = modelWarnings(model)
  if (warnings.length) lines.push('## Avisos del modelo actual', '', ...warnings.map((w) => `- ${w}`), '')

  if (!plan.blockers.length) {
    lines.push('## Tamaño de `financialYears`', '', '| Año | Proyección actual | Tras migrar | Límite |', '|---|---:|---:|---:|')
    for (const change of plan.changes.filter(({ path }) => path.includes('/financialYears/'))) {
      const last = Object.keys(change.after.months).sort().at(-1)
      const kb = (data) => `${Math.round(projectedFinancialYearBytes(data, last) / 1024)} KB`
      lines.push(`| ${change.path.split('/').at(-1)} | ${kb(change.before)} | ${kb(change.after)} | 900 KB |`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

// --- Firestore I/O ------------------------------------------------------------------------------

/** Reads everything the migration looks at for one workspace. Read-only. */
export async function readWorkspace(firestore, workspaceId) {
  const workspace = firestore.doc(`workspaces/${workspaceId}`)
  const [yearDocs, configDocs, ...collections] = await Promise.all([
    workspace.collection('financialYears').get(),
    workspace.collection('modelConfig').get(),
    ...SECTIONS.map((section) => workspace.collection(COLLECTIONS[section]).get()),
  ])
  const byId = (snapshot) => Object.fromEntries(snapshot.docs.map((doc) => [doc.id, doc.data()]))
  return {
    workspaceId,
    years: byId(yearDocs),
    config: byId(configDocs),
    model: Object.fromEntries(SECTIONS.map((section, index) => [section, byId(collections[index])])),
  }
}

export const today = () => dateInFinancialTimeZone()

function writeBackupFile(file, backup) {
  const descriptor = openSync(file, 'wx', 0o600)
  try {
    writeSync(descriptor, JSON.stringify(backup))
    fsyncSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
  return readBackup(file)
}

export function readBackup(file) {
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  if (backup?.format !== BACKUP_FORMAT) throw new Error('Unsupported backup format')
  const body = { ...backup }
  delete body.sha256
  if (sha256(body) !== backup.sha256) throw new Error('Backup file hash mismatch')
  return backup
}

const valueAt = (data, path) => path.split('.').reduce((node, key) => node?.[key], data)

/**
 * Applies a reviewed mapping. The full documents about to change are backed up and the backup is
 * re-read before any write; each document is then written in its own transaction, only if it is
 * still exactly what the backup holds, and only on the planned field paths.
 */
export async function applyMigration(firestore, mapping, { backupFile, now = new Date() }) {
  const state = await readWorkspace(firestore, mapping.workspaceId)
  const plan = planMigration(state, mapping, { today: dateInFinancialTimeZone(now) })
  if (plan.blockers.length) return { status: 'blocked', blockers: plan.blockers }
  if (!plan.changes.length) return { status: 'noop', written: 0 }

  const backup = {
    format: BACKUP_FORMAT,
    createdAt: now.toISOString(),
    workspaceId: mapping.workspaceId,
    documents: plan.changes.map((change) => ({
      path: change.path,
      fields: change.fields,
      before: encodeValue(change.before),
      afterSha256: sha256(encodeValue(change.after)),
    })),
  }
  backup.sha256 = sha256(backup)
  writeBackupFile(backupFile, backup)

  const results = []
  for (const [index, change] of plan.changes.entries()) {
    const reference = firestore.doc(change.path)
    results.push(
      await firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(reference)
        if (!snapshot.exists || sha256(encodeValue(snapshot.data())) !== sha256(backup.documents[index].before)) {
          return { path: change.path, status: 'conflict' }
        }
        transaction.update(
          reference,
          Object.fromEntries(change.fields.map((field) => [field, valueAt(change.after, field)])),
        )
        return { path: change.path, status: 'written', fields: change.fields.length }
      }),
    )
  }
  const conflicts = results.filter(({ status }) => status === 'conflict')
  return {
    status: conflicts.length ? 'partial' : 'applied',
    written: results.length - conflicts.length,
    documents: results,
    backupFile,
  }
}

/** Restores the backed-up documents that are still exactly as the migration left them. */
export async function restoreMigration(firestore, { backupFile, apply = false }) {
  const backup = readBackup(backupFile)
  const results = []
  for (const document of backup.documents) {
    const reference = firestore.doc(document.path)
    results.push(
      await firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(reference)
        if (!snapshot.exists) return { path: document.path, status: 'document-missing' }
        const current = sha256(encodeValue(snapshot.data()))
        if (current === sha256(document.before)) return { path: document.path, status: 'already-restored' }
        if (current !== document.afterSha256) return { path: document.path, status: 'conflict' }
        if (apply) transaction.set(reference, decodeValue(document.before, firestore))
        return { path: document.path, status: apply ? 'restored' : 'restorable' }
      }),
    )
  }
  return { mode: apply ? 'apply' : 'dry-run', documents: results }
}
