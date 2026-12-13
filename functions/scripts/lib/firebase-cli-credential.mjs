import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

/** Application Default Credentials from the Firebase CLI login (user account, never committed). */
export function useFirebaseCliCredential() {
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
