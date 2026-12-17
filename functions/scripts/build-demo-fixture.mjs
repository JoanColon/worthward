#!/usr/bin/env node
// Writes the canonical worthward_demo fixture consumed by `seed:demo`.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { buildDemoFixture } from './lib/demo-fixture.mjs'

const outputIndex = process.argv.indexOf('--output')
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : ''
if (!output || output.startsWith('--')) {
  console.error('Usage: npm --prefix functions run build:demo-fixture -- --output PATH')
  process.exit(1)
}

const { workspaceId, documents } = buildDemoFixture()
const target = resolve(output)
await mkdir(dirname(target), { recursive: true })
await writeFile(target, `${JSON.stringify({ workspaceId, documents }, null, 2)}\n`)
console.log(`Wrote ${Object.keys(documents).length} documents to ${target}`)
