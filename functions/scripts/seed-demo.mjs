#!/usr/bin/env node

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { Timestamp, getFirestore } from 'firebase-admin/firestore'
import { DEMO_WORKSPACE_ID } from '../shared/workspaces/demo.js'
import { validateExpenseFixture, validateFinancialYearFixture } from '../shared/expenses/fixture-validation.js'
import { validateModelFixture } from '../shared/positions/fixture-validation.js'

const PRODUCTION_CONFIRMATION_ENV = 'WORTHWARD_DEMO_PRODUCTION_CONFIRM'

const options = parseArguments(process.argv.slice(2))
const inputPath = resolve(options.input)
const fixture = JSON.parse(await readFile(inputPath, 'utf8'))
const documents = validateAndConvertFixture(fixture)
const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim()
const projectId = resolveProjectId(options.projectId)

console.log(
  JSON.stringify(
    {
      mode: options.dryRun ? 'dry-run' : emulatorHost ? 'emulator' : 'production',
      projectId,
      emulatorHost: emulatorHost || null,
      workspaceId: DEMO_WORKSPACE_ID,
      input: inputPath,
      documentCount: documents.length,
      overwriteAuthorized: options.allowOverwrite,
      dryRun: options.dryRun,
    },
    null,
    2,
  ),
)

if (options.dryRun) process.exit(0)
if (!emulatorHost) assertProductionAuthorization(options, projectId)

const app = initializeApp({
  projectId,
  ...(emulatorHost ? {} : { credential: applicationDefault() }),
})
const firestore = getFirestore(app)
const references = documents.map(([path]) => firestore.doc(path))
const existing = (await firestore.getAll(...references)).filter((snapshot) => snapshot.exists)

if (existing.length && !options.allowOverwrite) {
  throw new Error(
    `Refusing to overwrite ${existing.length} existing document(s): ${existing
      .slice(0, 5)
      .map(({ ref }) => ref.path)
      .join(', ')}${existing.length > 5 ? ', …' : ''}`,
  )
}

const writer = firestore.bulkWriter()
for (const [path, value] of documents) {
  const reference = firestore.doc(path)
  if (options.allowOverwrite) writer.set(reference, value)
  else writer.create(reference, value)
}
await writer.close()

console.log(`Seeded ${documents.length} documents into ${DEMO_WORKSPACE_ID}.`)

function parseArguments(argumentsList) {
  const parsed = {
    input: '',
    projectId: '',
    allowOverwrite: false,
    allowProduction: false,
    dryRun: false,
  }

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]
    if (argument === '--input') parsed.input = requireValue(argumentsList, ++index, argument)
    else if (argument === '--project') {
      parsed.projectId = requireValue(argumentsList, ++index, argument)
    } else if (argument === '--allow-overwrite') parsed.allowOverwrite = true
    else if (argument === '--allow-production') parsed.allowProduction = true
    else if (argument === '--dry-run') parsed.dryRun = true
    else if (argument === '--help' || argument === '-h') printHelpAndExit()
    else throw new Error(`Unknown argument: ${argument}`)
  }

  if (!parsed.input) throw new Error('--input is required')
  return parsed
}

function requireValue(argumentsList, index, argument) {
  const value = argumentsList[index]
  if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value`)
  return value
}

function printHelpAndExit() {
  console.log(`Usage:
  npm --prefix functions run seed:demo -- --input PATH [options]

Options:
  --project PROJECT_ID       Firebase project ID (required unless available in the environment)
  --dry-run                  Validate and convert the fixture without connecting to Firestore
  --allow-overwrite          Explicitly replace existing reserved demo documents
  --allow-production         First production authorization gate; see environment gate below

Emulator use requires FIRESTORE_EMULATOR_HOST. Production use additionally requires:
  ${PRODUCTION_CONFIRMATION_ENV}=${DEMO_WORKSPACE_ID}:PROJECT_ID
`)
  process.exit(0)
}

function resolveProjectId(explicitProjectId) {
  const projectId =
    explicitProjectId ||
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_CONFIG && parseFirebaseProjectId(process.env.FIREBASE_CONFIG)
  if (!projectId) throw new Error('A Firebase project ID is required via --project or environment')
  return projectId
}

function parseFirebaseProjectId(value) {
  try {
    return JSON.parse(value)?.projectId || ''
  } catch {
    return ''
  }
}

function assertProductionAuthorization(parsed, projectId) {
  const expectedConfirmation = `${DEMO_WORKSPACE_ID}:${projectId}`
  if (
    !parsed.allowProduction ||
    process.env[PRODUCTION_CONFIRMATION_ENV] !== expectedConfirmation
  ) {
    throw new Error(
      `Production execution is disabled. Pass --allow-production and set ` +
        `${PRODUCTION_CONFIRMATION_ENV}=${expectedConfirmation} to authorize this exact target.`,
    )
  }
}

function validateAndConvertFixture(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The fixture must be a JSON object')
  }
  if (value.workspaceId !== DEMO_WORKSPACE_ID) {
    throw new Error(`Fixture workspaceId must be ${DEMO_WORKSPACE_ID}`)
  }
  if (!value.documents || typeof value.documents !== 'object' || Array.isArray(value.documents)) {
    throw new Error('Fixture documents must be a document-path map')
  }
  validateModelFixture(value.documents)
  validateExpenseFixture(value.documents)
  validateFinancialYearFixture(value.documents)

  const documents = Object.entries(value.documents).map(([path, documentValue]) => {
    assertReservedDocumentPath(path)
    if (!isPlainObject(documentValue)) throw new Error(`Document ${path} must contain a map`)
    return [path, convertTimestampMarkers(documentValue, path)]
  })

  if (!documents.some(([path]) => path === `workspaces/${DEMO_WORKSPACE_ID}`)) {
    throw new Error('The reserved workspace document is missing')
  }
  return documents
}

function assertReservedDocumentPath(path) {
  const segments = String(path).split('/')
  if (
    segments.some((segment) => !segment) ||
    segments.length % 2 !== 0 ||
    segments[0] !== 'workspaces' ||
    segments[1] !== DEMO_WORKSPACE_ID
  ) {
    throw new Error(`Document path is outside ${DEMO_WORKSPACE_ID}: ${path}`)
  }
}

function convertTimestampMarkers(value, location) {
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      convertTimestampMarkers(item, `${location}[${index}]`),
    )
  }
  if (!isPlainObject(value)) return value

  const keys = Object.keys(value)
  if (keys.length === 1 && keys[0] === '$timestamp') {
    const raw = value.$timestamp
    if (typeof raw !== 'string') throw new Error(`Invalid timestamp marker at ${location}`)
    const date = new Date(raw)
    if (Number.isNaN(date.getTime()) || date.toISOString() !== raw) {
      throw new Error(`Invalid timestamp marker at ${location}: ${raw}`)
    }
    return Timestamp.fromDate(date)
  }

  if (keys.includes('$timestamp')) {
    throw new Error(`Timestamp marker at ${location} must be the only field in its map`)
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      convertTimestampMarkers(item, `${location}.${key}`),
    ]),
  )
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
