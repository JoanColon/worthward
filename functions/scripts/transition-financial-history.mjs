#!/usr/bin/env node
// Controlled data transition (Phase 7C). Dry-run by default; nothing is written without --apply.
//
//   node scripts/transition-financial-history.mjs --project <id> --workspace <id>
//   node scripts/transition-financial-history.mjs --project <id> --workspace <id> --apply --backup-dir <dir>
//   node scripts/transition-financial-history.mjs --project <id> --restore <backup.json> [--apply]
//
// See docs/plans/active/financial-model-history-decoupling.md (Fase 7C) and docs/operations/.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import {
  applyTransition,
  inspectTransition,
  restoreTransition,
} from './lib/history-transition.mjs'

const PRODUCTION_PROJECT = 'cost-of-life-f23b2'
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function parseArguments(argv) {
  const options = { apply: false, year: 2026 }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    const next = () => argv[++index]
    if (flag === '--apply') options.apply = true
    else if (flag === '--project') options.project = next()
    else if (flag === '--workspace') options.workspace = next()
    else if (flag === '--year') options.year = Number(next())
    else if (flag === '--backup-dir') options.backupDir = next()
    else if (flag === '--restore') options.restore = next()
    else if (flag === '--credential') options.credential = next()
    else throw new Error(`Unknown argument: ${flag}`)
  }
  if (!options.project) throw new Error('--project is required')
  if (!options.restore && !options.workspace) throw new Error('--workspace is required')
  if (!Number.isInteger(options.year)) throw new Error('--year must be an integer')
  return options
}

/** Application Default Credentials from the Firebase CLI login (user account, never committed). */
function useFirebaseCliCredential() {
  const config = JSON.parse(
    readFileSync(join(homedir(), '.config/configstore/firebase-tools.json'), 'utf8'),
  )
  const binary = execFileSync('which', ['firebase'], { encoding: 'utf8' }).trim()
  const api = createRequire(import.meta.url)(
    resolve(execFileSync('node', ['-e', `console.log(require('fs').realpathSync('${binary}'))`], { encoding: 'utf8' }).trim(), '../../api.js'),
  )
  const directory = mkdtempSync(join(tmpdir(), 'worthward-adc-'))
  const file = join(directory, 'adc.json')
  writeFileSync(
    file,
    JSON.stringify({
      type: 'authorized_user',
      client_id: api.clientId(),
      client_secret: api.clientSecret(),
      refresh_token: config.tokens.refresh_token,
    }),
    { mode: 0o600 },
  )
  process.env.GOOGLE_APPLICATION_CREDENTIALS = file
  const cleanup = () => rmSync(directory, { recursive: true, force: true })
  process.on('exit', cleanup)
}

function backupPath(options) {
  const directory = resolve(options.backupDir || '')
  if (!options.backupDir) throw new Error('--backup-dir is required with --apply')
  if (!relative(repositoryRoot, directory).startsWith('..')) {
    throw new Error('--backup-dir must be outside the repository')
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return join(directory, `financial-history-${options.year}-${stamp}.json`)
}

const options = parseArguments(process.argv.slice(2))
const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim()
if (!emulatorHost && options.project !== PRODUCTION_PROJECT) {
  throw new Error(`Refusing project ${options.project}: only ${PRODUCTION_PROJECT} or an emulator`)
}
if (emulatorHost && options.project === PRODUCTION_PROJECT) {
  throw new Error('Refusing to run the production project id against an emulator')
}
if (
  !emulatorHost &&
  options.apply &&
  process.env.WORTHWARD_TRANSITION_CONFIRM !== options.project
) {
  throw new Error('Production --apply requires WORTHWARD_TRANSITION_CONFIRM=<project id>')
}
if (!emulatorHost && options.credential === 'firebase-cli') useFirebaseCliCredential()

const firestore = getFirestore(initializeApp({ projectId: options.project }))
const print = (report) => console.log(JSON.stringify(report, null, 2))
const mode = emulatorHost ? 'emulator' : 'production'

if (options.restore) {
  print({
    mode,
    project: options.project,
    ...(await restoreTransition(firestore, { backupFile: resolve(options.restore), apply: options.apply })),
  })
} else if (!options.apply) {
  const plan = await inspectTransition(firestore, { workspaceId: options.workspace, year: options.year })
  print({
    mode,
    dryRun: true,
    project: options.project,
    year: plan.year,
    ok: plan.ok,
    blockers: plan.blockers,
    counts: plan.counts,
    documents: plan.documents.map(({ path, deletions, deletionHash, documentHash, updateTime }) => ({
      path: path.replace(/^workspaces\/[^/]+/, 'workspaces/<workspace>'),
      updateTime,
      deletions,
      deletionHash,
      documentHash,
    })),
  })
  if (!plan.ok) process.exitCode = 2
} else {
  const report = await applyTransition(firestore, {
    workspaceId: options.workspace,
    year: options.year,
    backupFile: backupPath(options),
  })
  print({ mode, project: options.project, ...report })
  if (report.status === 'blocked' || report.status === 'failed') process.exitCode = 2
}

