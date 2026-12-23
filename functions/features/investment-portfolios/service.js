/**
 * Coordinates Google Sheets portfolio imports with Firestore. It validates access, manages cache freshness, synchronizes linked assets and dividend income, and applies them to the open financial month.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { randomUUID } from 'node:crypto'
import { roundMoneyOrNull } from '../../shared/core/money.js'
import { linkedDividendCalculation } from '../../shared/income/calculations.js'
import { workspaceEntitlementIsPro } from '../../shared/billing/entitlements.js'
import { resolveModelValueSource } from '../../shared/billing/model-management.js'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { madridToday, readOpenMonthSources } from '../financial-years/service.js'
import { writeOpenMonth } from '../financial-model/open-month.js'
import {
  PORTFOLIO_SCHEMA,
  normalizeDeposits,
  normalizeDividends,
  normalizeInvestmentPortfolio,
  parseCsv,
} from './schema.js'
import { assertText } from '../../shared/core/validation.js'

const GOOGLE_SHEETS_HOST = 'docs.google.com'
const SPREADSHEET_PATH = /^\/spreadsheets(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)(?:\/|$)/
const SHEET_READ_ATTEMPTS = 2
const SHEET_RETRY_DELAY_MS = 200
const GOOGLE_SHEET_TIMEOUT_MS = 25_000
const PORTFOLIO_CACHE_TTL_MS = 15 * 60 * 1000
const MAXIMUM_CACHE_BYTES = 700_000
const MAXIMUM_STORED_WARNINGS = 100

/**
 * Connects or disconnects a portfolio sheet after validating access and source data.
 */
async function updateInvestmentPortfolio(
  firestore,
  { workspaceId, userId, assetId, spreadsheetUrl = null },
  fetchImpl = fetch,
  nowImpl = Date.now,
) {
  assertRequest(workspaceId, userId, assetId)
  assertMutableWorkspaceId(workspaceId)
  if (spreadsheetUrl == null) {
    return disconnectInvestmentPortfolio(firestore, { workspaceId, userId, assetId })
  }

  const canonicalUrl = canonicalGoogleSheetsUrl(spreadsheetUrl)
  return synchronizeInvestmentPortfolio(
    firestore,
    { workspaceId, userId, assetId, force: true, resume: true },
    fetchImpl,
    nowImpl,
    canonicalUrl,
  )
}

/**
 * Refreshes one linked portfolio, using its cache unless forced.
 */
async function syncInvestmentPortfolio(
  firestore,
  { workspaceId, userId, assetId, force = false, resume = false },
  fetchImpl = fetch,
  nowImpl = Date.now,
) {
  assertRequest(workspaceId, userId, assetId)
  assertMutableWorkspaceId(workspaceId)
  return synchronizeInvestmentPortfolio(
    firestore,
    { workspaceId, userId, assetId, force: Boolean(force), resume: Boolean(resume) },
    fetchImpl,
    nowImpl,
  )
}

/**
 * Refreshes all linked portfolios in a workspace and aggregates failures.
 */
async function syncWorkspaceInvestmentPortfolios(
  firestore,
  { workspaceId, userId = null, force = false, throwOnError = false },
  fetchImpl = fetch,
  nowImpl = Date.now,
) {
  assertText(workspaceId, 'A workspace is required')
  assertMutableWorkspaceId(workspaceId)
  const workspaceReference = firestore.collection('workspaces').doc(workspaceId)
  const workspaceSnapshot = await workspaceReference.get()
  const workspace = workspaceSnapshot.data()
  if (!workspaceSnapshot.exists || workspace?.deletionPendingAt) {
    throw new Error('Workspace membership is required')
  }
  if (userId && !workspace?.memberIds?.includes(userId)) {
    throw new Error('Workspace membership is required')
  }
  if (!workspaceEntitlementIsPro(workspace.entitlement, { now: Number(nowImpl()) })) {
    return { results: [], failures: [], status: 'paused' }
  }

  const investments = await workspaceReference
    .collection('modelAssets')
    .where('categoryId', '==', 'investment')
    .get()
  const connected = (investments.docs || []).filter(
    (document) =>
      document.data()?.detail?.portfolio?.spreadsheetUrl &&
      resolveModelValueSource({
        hasModel: true,
        valueSource: document.data()?.valueSource,
      }) === 'model',
  )
  const results = []
  const failures = []
  for (const document of connected) {
    try {
      const result = await synchronizeInvestmentPortfolio(
        firestore,
        {
          workspaceId,
          userId: userId || 'system:portfolio-sync',
          assetId: document.id,
          force,
          resume: false,
        },
        fetchImpl,
            nowImpl,
        null,
        {
          workspaceReference,
          assetReference: document.ref,
          workspace,
          asset: document.data(),
          assetVersion: document.updateTime?.toMillis?.() || null,
        },
      )
      results.push({ assetId: document.id, ...result })
    } catch (error) {
      failures.push({ assetId: document.id, error: error?.message || String(error) })
      if (throwOnError) throw error
    }
  }
  return { results, failures }
}

/**
 * Imports one portfolio and synchronizes its asset, cache, dividend income, and projection transactionally.
 */
async function synchronizeInvestmentPortfolio(
  firestore,
  { workspaceId, userId, assetId, force, resume = false },
  fetchImpl,
  nowImpl,
  spreadsheetUrlOverride = null,
  contextOverride = null,
) {
  const context =
    contextOverride || (await portfolioContext(firestore, { workspaceId, userId, assetId }))
  const existingPortfolio = context.asset?.detail?.portfolio || null
  const now = Number(nowImpl())
  const operationId = `${now}-${randomUUID()}`
  const activatingModel = Boolean(spreadsheetUrlOverride || resume)
  assertPortfolioAutomationAccess(context, { now, activatingModel })
  let nextPortfolio = null

  try {
    if (!spreadsheetUrlOverride && !force && portfolioCacheIsFresh(existingPortfolio, now)) {
      return portfolioResult(existingPortfolio, context.asset.currentValue, 'fresh')
    }

    const spreadsheetUrl = spreadsheetUrlOverride || existingPortfolio?.spreadsheetUrl
    const spreadsheetId = spreadsheetIdFromUrl(spreadsheetUrl)
    const linkedIncomeSnapshot = await context.workspaceReference
      .collection('modelIncome')
      .where('portfolioAssetId', '==', assetId)
      .get()
    const linkedIncomeDocuments = eligibleLinkedIncomeDocuments(linkedIncomeSnapshot)
    const imported = await fetchInvestmentPortfolioSource(spreadsheetId, fetchImpl)
    const normalized = mergeInvestmentPortfolio(imported, existingPortfolio, spreadsheetId)
    if (!Number.isFinite(normalized.summary.totalPortfolioValue)) {
      throw new Error('The Google Sheet did not provide a valid portfolio value')
    }
    const warnings = normalized.warnings.slice(0, MAXIMUM_STORED_WARNINGS)
    const warningCount = normalized.warnings.length
    const cacheBytes = Buffer.byteLength(
      JSON.stringify({
        holdings: normalized.holdings,
        dividends: normalized.dividends,
        deposits: normalized.deposits,
        warnings,
      }),
      'utf8',
    )
    if (cacheBytes > MAXIMUM_CACHE_BYTES) {
      throw new Error('The Google Sheet is too large to cache safely')
    }

    const importedPortfolioValueIsValid = Number.isFinite(imported.summary.totalPortfolioValue)
    const assetValueChanged =
      importedPortfolioValueIsValid &&
      roundMoneyOrNull(context.asset.currentValue) !== normalized.summary.totalPortfolioValue
    const summaryChanged = !sameValue(existingPortfolio?.summary, normalized.summary)
    const holdingsChanged = !sameValue(existingPortfolio?.cache?.holdings, normalized.holdings)
    const dividendsChanged = !sameValue(
      existingPortfolio?.cache?.dividends,
      normalized.dividends,
    )
    // The open month records when its valuation was observed: a first observation on a new day
    // refreshes it even if the value did not move.
    const previousObservedAt =
      existingPortfolio?.cache?.valuationObservedAt ?? existingPortfolio?.cache?.lastCheckedAt
    const valuationDayChanged =
      importedPortfolioValueIsValid &&
      (!Number.isFinite(previousObservedAt) ||
        dateInFinancialTimeZone(new Date(previousObservedAt)) !==
          dateInFinancialTimeZone(new Date(now)))
    let sections = []
    const depositsChanged = !sameValue(existingPortfolio?.cache?.deposits, normalized.deposits)
    const contentChanged =
      summaryChanged || holdingsChanged || dividendsChanged || depositsChanged
    const importedPortfolio = {
      schemaVersion: PORTFOLIO_SCHEMA.version,
      source: 'google_sheets',
      spreadsheetId,
      spreadsheetUrl: canonicalGoogleSheetsUrl(spreadsheetUrl),
      summary: normalized.summary,
      cache: {
        schemaVersion: PORTFOLIO_SCHEMA.version,
        holdings: normalized.holdings,
        dividends: normalized.dividends,
        deposits: normalized.deposits,
        warnings,
        warningCount,
        lastCheckedAt: now,
        valuationObservedAt: importedPortfolioValueIsValid ?
          now :
          existingPortfolio?.cache?.valuationObservedAt ||
            existingPortfolio?.cache?.lastCheckedAt ||
            null,
        dataUpdatedAt: contentChanged ? now : existingPortfolio?.cache?.dataUpdatedAt || now,
        refreshAfter: now + PORTFOLIO_CACHE_TTL_MS,
      },
      sync: {
        operationId,
        lastSuccessAt: now,
        lastErrorAt: null,
        lastErrorMessage: null,
      },
    }

    await firestore.runTransaction(async (transaction) => {
      const linkedIncomeQuery = context.workspaceReference
        .collection('modelIncome')
        .where('portfolioAssetId', '==', assetId)
      const [workspaceSnapshot, assetSnapshot, currentIncomeSnapshot] = await Promise.all([
        transaction.get(context.workspaceReference),
        transaction.get(context.assetReference),
        transaction.get(linkedIncomeQuery),
      ])
      const currentContext = {
        workspace: workspaceSnapshot.data(),
        asset: assetSnapshot.data(),
      }
      if (!workspaceSnapshot.exists || !assetSnapshot.exists) {
        throw new Error('Investment not found')
      }
      if (!currentContext.workspace?.memberIds?.includes(userId) && userId !== 'system:portfolio-sync') {
        throw new Error('Workspace membership is required')
      }
      assertPortfolioAutomationAccess(currentContext, {
        now: Number(nowImpl()),
        activatingModel,
      })
      const currentVersion = assetSnapshot.updateTime?.toMillis?.() || null
      if (context.assetVersion && currentVersion && context.assetVersion !== currentVersion) {
        throw new Error('The portfolio changed while it was synchronizing')
      }
      const currentUrl = currentContext.asset?.detail?.portfolio?.spreadsheetUrl || null
      if (!spreadsheetUrlOverride && currentUrl !== spreadsheetUrl) {
        throw new Error('The portfolio connection changed while it was synchronizing')
      }
      const currentLinkedIncomeDocuments = eligibleLinkedIncomeDocuments(currentIncomeSnapshot)
      if (!sameDocumentVersions(linkedIncomeDocuments, currentLinkedIncomeDocuments)) {
        throw new Error('Linked dividend income changed while the portfolio was synchronizing')
      }
      const incomeDocumentsToUpdate = Number.isFinite(imported.summary.annualDividendIncome) ?
        currentLinkedIncomeDocuments.filter(
          (document) => !incomeMatchesAnnualDividends(document.data(), normalized.summary),
        ) :
        []
      sections = [
        ...new Set([
          ...(assetValueChanged || valuationDayChanged ? ['assets'] : []),
          ...(incomeDocumentsToUpdate.length ? ['income'] : []),
        ]),
      ]
      nextPortfolio = importedPortfolio

      // The source documents and the open month change in one transaction: all reads first.
      const today = madridToday()
      const year = Number(today.slice(0, 4))
      const month = today.slice(5, 7)
      const financialYearReference = context.workspaceReference
        .collection('financialYears')
        .doc(String(year))
      const annualDividendIncome = normalized.summary.annualDividendIncome
      let openMonth = null
      if (sections.length) {
        const financialYearSnapshot = await transaction.get(financialYearReference)
        const latest = financialYearSnapshot.exists ? financialYearSnapshot.data() : null
        const monthSections = latest?.months?.[month] ?
          sections :
          ['assets', 'liabilities', 'income', 'expenses']
        const source = await readOpenMonthSources(transaction, context.workspaceReference, {
          sections: monthSections,
          period: `${year}-${month}`,
          today,
          workspaceEntitlement: currentContext.workspace.entitlement,
          overrides: {
            assets: sections.includes('assets') ?
              {
                [assetId]: {
                  ...(assetValueChanged ?
                    { currentValue: normalized.summary.totalPortfolioValue } :
                    {}),
                  valueSource: 'model',
                  detail: { ...currentContext.asset.detail, portfolio: nextPortfolio },
                },
              } :
              {},
            income: Object.fromEntries(
              incomeDocumentsToUpdate.map((document) => [
                document.id,
                { calculation: linkedDividendCalculation(document.data(), annualDividendIncome) },
              ]),
            ),
          },
        })
        const applied = applyModelToOpenMonth(latest, {
          year,
          month,
          today,
          sections: monthSections,
          ...source,
        })
        // A month the calendar close already froze keeps its values; the sources still update.
        if (applied.status !== 'closed') openMonth = { applied, latest }
      }

      transaction.update(context.assetReference, {
        ...(assetValueChanged ? { currentValue: normalized.summary.totalPortfolioValue } : {}),
        valueSource: 'model',
        'detail.portfolio': nextPortfolio,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: userId,
      })
      for (const document of incomeDocumentsToUpdate) {
        transaction.update(document.ref, {
          calculation: linkedDividendCalculation(document.data(), annualDividendIncome),
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: userId,
        })
      }
      if (openMonth) {
        transaction.set(financialYearReference, {
          ...openMonth.applied.financialYear,
          status: 'active',
          ...(openMonth.latest?.generatedAt ? {} : { generatedAt: FieldValue.serverTimestamp() }),
          updatedAt: FieldValue.serverTimestamp(),
        })
      }
    })

    return portfolioResult(
      nextPortfolio,
      importedPortfolioValueIsValid ?
        normalized.summary.totalPortfolioValue :
        context.asset.currentValue,
      'refreshed',
      {
        contentChanged,
        financialSections: sections,
      },
    )
  } catch (error) {
    if (existingPortfolio?.spreadsheetUrl) {
      try {
        await updatePortfolioSyncIfAuthorized(firestore, context, {
          userId,
          nowImpl,
          spreadsheetId: existingPortfolio.spreadsheetId,
          operationId: nextPortfolio ? operationId : null,
          expectedAssetVersion: nextPortfolio ? null : context.assetVersion,
          sync: {
            ...(nextPortfolio?.sync || {}),
            lastErrorAt: now,
            lastErrorMessage: error?.message || String(error),
          },
        })
      } catch {
        // Preserve the synchronization error when its diagnostic metadata cannot be stored.
      }
    }
    throw error
  }
}

/**
 * Removes a spreadsheet connection while preserving the asset and clearing imported portfolio state.
 */
async function disconnectInvestmentPortfolio(firestore, { workspaceId, userId, assetId }) {
  const context = await portfolioContext(firestore, { workspaceId, userId, assetId })
  const linkedIncomeQuery = context.workspaceReference
    .collection('modelIncome')
    .where('portfolioAssetId', '==', assetId)
  // The links are read inside the transaction, so an income linked concurrently is switched off
  // too and can never resume syncing implicitly when a Sheet is connected again.
  await firestore.runTransaction(async (transaction) => {
    const today = madridToday()
    const year = Number(today.slice(0, 4))
    const month = today.slice(5, 7)
    const financialYearReference = context.workspaceReference
      .collection('financialYears')
      .doc(String(year))
    const [workspaceSnapshot, assetSnapshot, linkedIncomeSnapshot, financialYearSnapshot] =
      await Promise.all([
        transaction.get(context.workspaceReference),
        transaction.get(context.assetReference),
        transaction.get(linkedIncomeQuery),
        transaction.get(financialYearReference),
      ])
    if (!workspaceSnapshot.exists || !assetSnapshot.exists) throw new Error('Investment not found')
    if (
      workspaceSnapshot.data()?.deletionPendingAt ||
      !workspaceSnapshot.data()?.memberIds?.includes(userId)
    ) {
      throw new Error('Workspace membership is required')
    }
    transaction.update(context.assetReference, {
      'detail.portfolio': FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
    for (const document of linkedIncomeSnapshot.docs || []) {
      // The relationship, last amount, distribution and reinvestment setup survive; only the
      // automation ends with its source.
      transaction.update(document.ref, {
        portfolioIncomeSync: false,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: userId,
      })
    }
    // The open month stops recording the Sheet's provenance and the automation; a month that does
    // not exist yet will be created from the model as it is now.
    const latest = financialYearSnapshot.exists ? financialYearSnapshot.data() : null
    if (latest?.months?.[month]) {
      const open = applyModelToOpenMonth(latest, {
        year,
        month,
        today,
        sections: [],
        patches: {
          assets: { [assetId]: { valuation: undefined } },
          income: Object.fromEntries(
            (linkedIncomeSnapshot.docs || []).map((document) => [
              document.id,
              { portfolioIncomeSync: false },
            ]),
          ),
        },
      })
      if (open.status !== 'closed') {
        writeOpenMonth(transaction, financialYearReference, open, latest, month)
      }
    }
  })
  return { portfolio: null }
}

/**
 * Loads and validates the workspace, asset, and linked income context for a portfolio.
 */
async function portfolioContext(firestore, { workspaceId, userId, assetId }) {
  const workspaceReference = firestore.collection('workspaces').doc(workspaceId)
  const assetReference = workspaceReference.collection('modelAssets').doc(assetId)
  const [workspaceSnapshot, assetSnapshot] = await Promise.all([
    workspaceReference.get(),
    assetReference.get(),
  ])
  const workspace = workspaceSnapshot.data()
  const asset = assetSnapshot.data()
  if (
    !workspaceSnapshot.exists ||
    workspace?.deletionPendingAt ||
    !workspace?.memberIds?.includes(userId)
  ) {
    throw new Error('Workspace membership is required')
  }
  if (!assetSnapshot.exists || asset?.categoryId !== 'investment') {
    throw new Error('Investment not found')
  }
  return {
    workspaceReference,
    assetReference,
    workspace,
    asset,
    assetVersion: assetSnapshot.updateTime?.toMillis?.() || null,
  }
}

function assertPortfolioAutomationAccess(context, { now, activatingModel = false }) {
  if (!workspaceEntitlementIsPro(context.workspace?.entitlement, { now })) {
    throw new Error('Worthward Pro is required to synchronize this portfolio')
  }
  const portfolio = context.asset?.detail?.portfolio
  if (
    portfolio?.spreadsheetUrl &&
    !activatingModel &&
    resolveModelValueSource({ hasModel: true, valueSource: context.asset?.valueSource }) !== 'model'
  ) {
    throw new Error('Resume the portfolio connection before synchronizing it')
  }
}

async function updatePortfolioSyncIfAuthorized(
  firestore,
  context,
  { userId, nowImpl, spreadsheetId, operationId = null, expectedAssetVersion = null, sync },
) {
  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, assetSnapshot] = await Promise.all([
      transaction.get(context.workspaceReference),
      transaction.get(context.assetReference),
    ])
    if (!workspaceSnapshot.exists || !assetSnapshot.exists) return false
    const current = {
      workspace: workspaceSnapshot.data(),
      asset: assetSnapshot.data(),
    }
    if (!current.workspace?.memberIds?.includes(userId) && userId !== 'system:portfolio-sync') {
      return false
    }
    try {
      assertPortfolioAutomationAccess(current, { now: Number(nowImpl()) })
    } catch {
      return false
    }
    if (current.asset?.detail?.portfolio?.spreadsheetId !== spreadsheetId) return false
    const currentVersion = assetSnapshot.updateTime?.toMillis?.() || null
    if (expectedAssetVersion && currentVersion && expectedAssetVersion !== currentVersion) return false
    if (operationId && current.asset?.detail?.portfolio?.sync?.operationId !== operationId) return false
    const currentSync = current.asset?.detail?.portfolio?.sync || {}
    transaction.update(context.assetReference, {
      'detail.portfolio.sync': { ...currentSync, ...sync },
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    })
    return true
  })
}

function eligibleLinkedIncomeDocuments(snapshot) {
  return (snapshot?.docs || []).filter((document) => {
    const income = document.data()
    // A link that asked not to sync (`portfolioIncomeSync: false`) keeps its manual amount.
    return (
      income?.categoryId === 'investments' &&
      income?.subcategoryId === 'dividends' &&
      income?.portfolioIncomeSync === true
    )
  })
}

function sameDocumentVersions(before, after) {
  if (before.length !== after.length) return false
  const afterById = new Map(after.map((document) => [document.id, document]))
  return before.every((document) => {
    const current = afterById.get(document.id)
    if (!current) return false
    const beforeVersion = document.updateTime?.toMillis?.() || null
    const currentVersion = current.updateTime?.toMillis?.() || null
    if (beforeVersion && currentVersion) return beforeVersion === currentVersion
    return sameValue(document.data(), current.data())
  })
}

/**
 * Downloads and normalizes the Portfolio, Summary, Dividends and Deposits sheets. A history sheet
 * that cannot be read is reported as `null` (unknown), never as an empty history.
 */
async function fetchInvestmentPortfolioSource(spreadsheetId, fetchImpl) {
  const requestId = Date.now()
  const query = (parameters) =>
    googleSheetQueryUrl(spreadsheetId, { tqx: 'out:csv', _: requestId, ...parameters })
  const sheets = PORTFOLIO_SCHEMA.sheets
  const portfolioUrl = query({ sheet: sheets.portfolio, headers: 1 })
  // GViz infers one type per column and drops the minority type (the currency and name text next
  // to numbers). `headers=0` keeps every label; a second, text-only range recovers the identity.
  const summaryUrl = query({ sheet: sheets.summary, headers: 0 })
  const identityUrl = query({ sheet: sheets.summary, headers: 0, range: 'A1:B5' })
  const dividendsUrl = query({ sheet: sheets.dividends, headers: 1, range: 'A1:F' })
  const depositsUrl = query({ sheet: sheets.deposits, headers: 1, range: 'A1:C' })
  let lastError
  for (let attempt = 0; attempt < SHEET_READ_ATTEMPTS; attempt += 1) {
    try {
      const [portfolioResult, summaryResult, identityResult, dividendsResult, depositsResult] =
        await Promise.allSettled([
          fetchGoogleSheet(portfolioUrl, fetchImpl, 1_000_000, 'Portfolio'),
          fetchGoogleSheet(summaryUrl, fetchImpl, 100_000, 'Summary'),
          fetchGoogleSheet(identityUrl, fetchImpl, 100_000, 'Summary'),
          fetchGoogleSheet(dividendsUrl, fetchImpl, 1_000_000, 'Dividends'),
          fetchGoogleSheet(depositsUrl, fetchImpl, 1_000_000, 'Deposits'),
        ])
      if (portfolioResult.status === 'rejected') throw portfolioResult.reason
      const dividends = readHistorySheet(dividendsResult, normalizeDividends, 'dividends', 'Dividends')
      const deposits = readHistorySheet(depositsResult, normalizeDeposits, 'deposits', 'Deposits')
      const summaryRows = [
        ...(summaryResult.status === 'fulfilled' ? parseCsv(summaryResult.value) : []),
        ...(identityResult.status === 'fulfilled' ? parseCsv(identityResult.value) : []),
      ]
      const normalized = normalizeInvestmentPortfolio(parseCsv(portfolioResult.value), summaryRows)
      normalized.dividends = dividends.items
      normalized.deposits = deposits.items
      normalized.warnings.push(...dividends.warnings, ...deposits.warnings)
      const summaryFailure = [summaryResult, identityResult].find(
        (result) => result.status === 'rejected',
      )
      if (summaryFailure) {
        normalized.warnings.unshift({
          scope: 'summary',
          field: 'summary',
          code: 'source_unavailable',
          message: summaryFailure.reason?.message || 'The Summary tab could not be read',
        })
      }
      return normalized
    } catch (error) {
      lastError = error
      if (attempt + 1 < SHEET_READ_ATTEMPTS) await delay(SHEET_RETRY_DELAY_MS)
    }
  }
  throw lastError
}

/**
 * Normalizes one history sheet. `items` is null when the sheet could not be read or parsed, so
 * the merge keeps the last valid history; an empty sheet yields a legitimate empty array.
 */
function readHistorySheet(result, normalize, scope, label) {
  let failure = result.status === 'rejected' ? result.reason : null
  if (!failure) {
    try {
      const { [scope]: items, warnings } = normalize(parseCsv(result.value), {
        collectWarnings: true,
      })
      return { items, warnings }
    } catch (error) {
      failure = error
    }
  }
  return {
    items: null,
    warnings: [
      {
        scope,
        field: scope,
        code: 'source_unavailable',
        message: failure?.message || `The ${label} tab could not be read`,
      },
    ],
  }
}

/**
 * Merges investment portfolio without discarding valid existing data.
 */
function mergeInvestmentPortfolio(imported, connectedPortfolio, spreadsheetId) {
  // Previous data only fills gaps of the same Google document, never of another connection.
  const existingPortfolio =
    connectedPortfolio?.spreadsheetId === spreadsheetId ? connectedPortfolio : null
  const previousSummary = existingPortfolio?.summary || {}
  const summary = Object.fromEntries(
    [
      'baseCurrency',
      'portfolioName',
      'netContributions',
      'totalPortfolioValue',
      'totalDividendsReceived',
      'averageTaxPercent',
      'annualDividendIncome',
    ].map(
      (field) => [field, validImportedValue(imported.summary?.[field]) ? imported.summary[field] : previousSummary[field] ?? null],
    ),
  )
  const previousHoldings = existingPortfolio?.cache?.holdings || []
  const previousByKey = uniqueHoldingsByKey(previousHoldings)
  const holdings = imported.holdings.map((holding) => {
    const previous = previousByKey.get(holdingKey(holding))
    if (!previous) return holding
    return Object.fromEntries(
      Object.entries(holding).map(([field, value]) => [
        field,
        value == null || value === '' ? previous[field] ?? value : value,
      ]),
    )
  })
  const history = (items, previous) =>
    Array.isArray(items) ? items : Array.isArray(previous) ? previous : []
  return {
    ...imported,
    summary,
    holdings,
    dividends: history(imported.dividends, existingPortfolio?.cache?.dividends),
    deposits: history(imported.deposits, existingPortfolio?.cache?.deposits),
  }
}

/**
 * Reports whether imported data can safely replace a persisted value.
 */
function validImportedValue(value) {
  return typeof value === 'string' ? Boolean(value) : Number.isFinite(value)
}

/**
 * Deduplicates holdings by their stable key.
 */
function uniqueHoldingsByKey(holdings) {
  const counts = new Map()
  for (const holding of holdings) {
    const key = holdingKey(holding)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return new Map(
    holdings
      .filter((holding) => counts.get(holdingKey(holding)) === 1)
      .map((holding) => [holdingKey(holding), holding]),
  )
}

/**
 * Returns the stable deduplication key for a portfolio holding.
 */
function holdingKey(holding) {
  return String(holding?.ticker || '').trim().toUpperCase()
}

/**
 * Fetches one sheet CSV endpoint with timeout and bounded retries.
 */
async function fetchGoogleSheet(
  url,
  fetchImpl,
  maximumLength = 100_000,
  sheetName = 'Google Sheet',
) {
  let response
  try {
    response = await fetchImpl(url, {
      signal: AbortSignal.timeout(GOOGLE_SHEET_TIMEOUT_MS),
      headers: { accept: 'text/csv', 'cache-control': 'no-cache' },
    })
  } catch {
    throw new Error(`The ${sheetName} tab timed out`)
  }
  if (!response.ok) throw new Error(`The ${sheetName} tab returned HTTP ${response.status}`)
  const body = await response.text()
  if (body.length > maximumLength) throw new Error(`The ${sheetName} tab is too large`)
  return body
}

/**
 * Reports whether a cached import remains inside its configured time-to-live.
 */
function portfolioCacheIsFresh(portfolio, now = Date.now()) {
  return Boolean(
    portfolio?.schemaVersion === PORTFOLIO_SCHEMA.version &&
    portfolio?.summary &&
    portfolio?.cache?.schemaVersion === PORTFOLIO_SCHEMA.version &&
    Array.isArray(portfolio.cache.holdings) &&
    Array.isArray(portfolio.cache.dividends) &&
    Array.isArray(portfolio.cache.deposits) &&
    Number(portfolio.cache.refreshAfter) > Number(now),
  )
}

/**
 * Builds the client-facing portfolio synchronization result.
 */
function portfolioResult(portfolio, currentValue, cacheStatus, extra = {}) {
  const warnings = Array.isArray(portfolio?.cache?.warnings) ? portfolio.cache.warnings : []
  const warningCount = Number(portfolio?.cache?.warningCount) || warnings.length
  return {
    portfolio,
    currentValue: roundMoneyOrNull(currentValue),
    summary: portfolio.summary,
    holdings: portfolio.cache.holdings,
    dividends: portfolio.cache.dividends,
    deposits: portfolio.cache.deposits,
    cacheStatus,
    status: warningCount ? 'partial' : 'success',
    warnings,
    warningCount,
    ...extra,
  }
}

/**
 * Reports whether linked income matches imported annual dividends.
 */
function incomeMatchesAnnualDividends(income, summary) {
  return (
    income?.calculation?.mode === 'recurring' &&
    income?.calculation?.frequency === 'yearly' &&
    roundMoneyOrNull(income?.calculation?.amount) === summary.annualDividendIncome
  )
}

/**
 * Reports whether two optional values are equivalent for synchronization.
 */
function sameValue(first, second) {
  return JSON.stringify(first ?? null) === JSON.stringify(second ?? null)
}

/**
 * Builds a CSV export URL for one Google Sheet query.
 */
function googleSheetQueryUrl(spreadsheetId, parameters) {
  const url = new URL(
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq`,
  )
  for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value)
  return url
}

/**
 * Validates a Sheets URL and returns its stable canonical document URL.
 */
function canonicalGoogleSheetsUrl(value) {
  const input = String(value || '').trim()
  if (!input || input.length > 2048) throw new Error('A valid Google Sheets URL is required')
  let url
  try {
    url = new URL(input)
  } catch {
    throw new Error('A valid Google Sheets URL is required')
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== GOOGLE_SHEETS_HOST ||
    !SPREADSHEET_PATH.test(url.pathname)
  ) {
    throw new Error('A valid Google Sheets URL is required')
  }
  url.hash = ''
  return url.toString()
}

/**
 * Extracts the document identifier from a validated Sheets URL.
 */
function spreadsheetIdFromUrl(value) {
  const url = new URL(canonicalGoogleSheetsUrl(value))
  const match = url.pathname.match(SPREADSHEET_PATH)
  if (!match?.[1]) throw new Error('A Google Sheets portfolio is not configured')
  return match[1]
}

/**
 * Returns a promise that resolves after the requested duration.
 */
function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

/**
 * Validates request and throws a descriptive error when its contract is not satisfied.
 */
function assertRequest(workspaceId, userId, assetId) {
  assertText(workspaceId, 'A workspace is required')
  assertText(userId, 'Authentication is required')
  assertText(assetId, 'An investment is required')
}

export {
  PORTFOLIO_CACHE_TTL_MS,
  canonicalGoogleSheetsUrl,
  syncInvestmentPortfolio,
  syncWorkspaceInvestmentPortfolios,
  updateInvestmentPortfolio,
}
