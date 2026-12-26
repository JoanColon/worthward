#!/usr/bin/env node
// Migration of the saved Your Strategy scenarios from version 2 to version 3 of their
// contract. Nothing is written without --apply.
//
//   1. Dry-run (read-only):
//      node scripts/migrate-strategy-scenarios.mjs apply --project <id> [--workspace <id>]
//   2. Apply it, with a backup:
//      WORTHWARD_TRANSITION_CONFIRM=<id> node scripts/migrate-strategy-scenarios.mjs apply \
//        --project <id> --backup-dir <dir> --apply
//   3. Undo, if needed:
//      node scripts/migrate-strategy-scenarios.mjs restore --project <id> --backup <file> [--apply]
//
// Add --credential firebase-cli to use the Firebase CLI login against production.
// Procedure: docs/operations/STRATEGY_SCENARIO_MIGRATION.md
import { mkdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { isDemoWorkspaceId } from '../shared/workspaces/demo.js'
import { useFirebaseCliCredential } from './lib/firebase-cli-credential.mjs'
import {
  applyScenarioMigration,
  planWorkspaces,
  restoreScenarioMigration,
} from './lib/strategy-scenario-migration.mjs'

const PRODUCTION_PROJECT = 'cost-of-life-f23b2'
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const FLAGS = {
  '--project': 'project',
  '--workspace': 'workspace',
  '--backup-dir': 'backupDir',
  '--backup': 'backup',
  '--credential': 'credential',
}

function parseArguments([command, ...argv]) {
  if (!['apply', 'restore'].includes(command)) {
    throw new Error('Usage: migrate-strategy-scenarios.mjs <apply|restore> --project <id> ...')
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

// Backups hold personal financial data: they never live inside the repository.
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

if (options.command === 'apply') {
  const workspaceIds = options.workspace
    ? [options.workspace]
    : (await firestore.collection('workspaces').listDocuments())
        .map(({ id }) => id)
        .filter((id) => !isDemoWorkspaceId(id))
  const plans = await planWorkspaces(firestore, workspaceIds)
  if (!options.apply) {
    print({
      mode: 'dry-run',
      inspected: workspaceIds.length,
      toMigrate: plans.filter(({ after }) => after).length,
      documents: plans.map(({ workspaceId, path, scenarios, blockers }) => ({
        workspaceId,
        path,
        scenarios,
        blockers,
      })),
    })
    if (plans.some(({ blockers }) => blockers.length)) process.exitCode = 1
  } else {
    const directory = privateDirectory(options.backupDir, '--backup-dir')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const report = await applyScenarioMigration(firestore, plans, {
      backupFile: join(directory, `strategy-scenarios-${stamp}.json`),
    })
    print(report)
    if (!['applied', 'noop'].includes(report.status)) process.exitCode = 1
  }
}

if (options.command === 'restore') {
  if (!options.backup) throw new Error('--backup is required')
  print(await restoreScenarioMigration(firestore, { backupFile: resolve(options.backup), apply: options.apply }))
}
