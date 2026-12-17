#!/usr/bin/env node
// Migration to the `financialYears` snapshot contract. Nothing is written without --apply.
//
//   1. Prepare the mapping and its review (read-only):
//      node scripts/migrate-snapshot-contract.mjs prepare --project <id> --out <dir> [--workspace <id>]
//   2. Review <workspace>.review.md and edit <workspace>.mapping.json, then check it (read-only):
//      node scripts/migrate-snapshot-contract.mjs apply --project <id> --mapping <file>
//   3. Apply it, with a backup:
//      WORTHWARD_TRANSITION_CONFIRM=<id> node scripts/migrate-snapshot-contract.mjs apply \
//        --project <id> --mapping <file> --backup-dir <dir> --apply
//   4. Undo, if needed:
//      node scripts/migrate-snapshot-contract.mjs restore --project <id> --backup <file> [--apply]
//
// Add --credential firebase-cli to use the Firebase CLI login against production.
// Procedure: docs/operations/SNAPSHOT_CONTRACT_MIGRATION.md
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { isDemoWorkspaceId } from '../shared/workspaces/demo.js'
import { useFirebaseCliCredential } from './lib/firebase-cli-credential.mjs'
import {
  applyMigration,
  planMigration,
  prepareMapping,
  readWorkspace,
  renderReview,
  restoreMigration,
  today,
} from './lib/snapshot-contract-migration.mjs'

const PRODUCTION_PROJECT = 'cost-of-life-f23b2'
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const FLAGS = {
  '--project': 'project',
  '--workspace': 'workspace',
  '--out': 'out',
  '--mapping': 'mapping',
  '--backup-dir': 'backupDir',
  '--backup': 'backup',
  '--credential': 'credential',
}

function parseArguments([command, ...argv]) {
  if (!['prepare', 'apply', 'restore'].includes(command)) {
    throw new Error('Usage: migrate-snapshot-contract.mjs <prepare|apply|restore> --project <id> ...')
  }
  const options = { command, apply: false }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--apply') options.apply = true
    else if (FLAGS[flag] && argv[index + 1]) options[FLAGS[flag]] = argv[++index]
    else throw new Error(`Unknown or incomplete argument: ${flag}`)
  }
  if (!options.project) throw new Error('--project is required')
  return options
}

// Mappings and backups hold personal financial data: they never live inside the repository.
function privateDirectory(value, flag) {
  if (!value) throw new Error(`${flag} is required`)
  const directory = resolve(value)
  if (!relative(repositoryRoot, directory).startsWith('..')) {
    throw new Error(`${flag} must be outside the repository`)
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  return directory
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

if (options.command === 'prepare') {
  const out = privateDirectory(options.out, '--out')
  const ids = options.workspace
    ? [options.workspace]
    : (await firestore.collection('workspaces').listDocuments())
        .map(({ id }) => id)
        .filter((id) => !isDemoWorkspaceId(id))
  for (const workspaceId of ids) {
    const state = { ...(await readWorkspace(firestore, workspaceId)), projectId: options.project }
    const mapping = prepareMapping(state, { today: today() })
    const base = join(out, workspaceId)
    // An existing mapping may hold the user's review: it is never overwritten.
    writeFileSync(`${base}.mapping.json`, `${JSON.stringify(mapping, null, 2)}\n`, {
      mode: 0o600,
      flag: 'wx',
    })
    writeFileSync(`${base}.review.md`, renderReview(state, mapping, { today: today() }), {
      mode: 0o600,
    })
    console.log(
      `${workspaceId}: ${mapping.history.length} history entries, ${mapping.moduleStatus.length} months, ${mapping.model.length} sync decisions → ${base}.review.md`,
    )
  }
}

if (options.command === 'apply') {
  if (!options.mapping) throw new Error('--mapping is required')
  const mapping = JSON.parse(readFileSync(resolve(options.mapping), 'utf8'))
  if (mapping.projectId !== options.project) throw new Error('The mapping belongs to another project')
  if (!options.apply) {
    const plan = planMigration(await readWorkspace(firestore, mapping.workspaceId), mapping, {
      today: today(),
    })
    print({
      mode: 'dry-run',
      workspaceId: mapping.workspaceId,
      blockers: plan.blockers,
      writes: plan.changes.map(({ path, fields }) => ({ path, fields })),
    })
    if (plan.blockers.length) process.exitCode = 1
  } else {
    const directory = privateDirectory(options.backupDir, '--backup-dir')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const report = await applyMigration(firestore, mapping, {
      backupFile: join(directory, `snapshot-contract-${mapping.workspaceId}-${stamp}.json`),
    })
    print(report)
    if (!['applied', 'noop'].includes(report.status)) process.exitCode = 1
  }
}

if (options.command === 'restore') {
  if (!options.backup) throw new Error('--backup is required')
  print(await restoreMigration(firestore, { backupFile: resolve(options.backup), apply: options.apply }))
}
