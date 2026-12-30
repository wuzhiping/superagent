// Unit tests must not read the operator's credentials or call the storage host.
// Point the shared connection warm-up at a missing file so it fails immediately.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

const directory = mkdtempSync(join(tmpdir(), 'dsh-superagent-test-credentials-'))
process.env.DSH_CREDENTIALS_PATH = join(directory, 'absent-credentials.yaml')
afterAll(() => { rmSync(directory, { recursive: true, force: true }) })
