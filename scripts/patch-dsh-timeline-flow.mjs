/**
 * Stops Timeline's infinite progress shimmer, which keeps WebView2/Chromium repainting an active progress bar.
 * The static progress bar and its status colors stay; only the animated highlight is disabled.
 *
 * DSH stat-polls each plugin's client.js every 500 ms, so a running DSH serves the rebuilt client on the next poll
 * without a restart. Both the authored CSS and the installed client bundle are changed; backups go to the OS temp
 * directory. The patch fails before writing if either expected snippet is absent or ambiguous.
 *
 *   node scripts/patch-dsh-timeline-flow.mjs
 *   node scripts/patch-dsh-timeline-flow.mjs --package D:/path/to/dsh-timeline
 *   node scripts/patch-dsh-timeline-flow.mjs --restore
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const DEFAULT_PACKAGE =
  'D:/Refine/Books/ntop/AI/node/global/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-timeline'
const targets = [
  {
    file: 'src/client/timeline.css',
    animated: 'transform:translateX(-100%);animation:timeline-flow 3s linear infinite}',
    static: 'transform:translateX(-100%);animation:none}',
  },
  {
    file: 'lib/client.js',
    animated:
      'animation:3s linear infinite timeline-flow;position:absolute;inset:0;transform:translate(-100%)}@keyframes timeline-flow',
    static:
      'animation:none;position:absolute;inset:0;transform:translate(-100%)}@keyframes timeline-flow',
  },
]

const count = (text, snippet) => text.split(snippet).length - 1
const args = process.argv.slice(2)
let packagePath = process.env.DSH_TIMELINE_PACKAGE ?? DEFAULT_PACKAGE
let restore = false

for (let index = 0; index < args.length; index++) {
  const arg = args[index]
  if (arg === '--restore') restore = true
  else if (arg === '--package') {
    const value = args[++index]
    if (value === undefined) throw new Error('--package needs a directory')
    packagePath = value
  } else if (arg === '--help' || arg === '-h') {
    console.log('Usage: node scripts/patch-dsh-timeline-flow.mjs [--package <dsh-timeline dir>] [--restore]')
    process.exit(0)
  } else {
    throw new Error(`unknown argument: ${arg}`)
  }
}

const root = resolve(packagePath)
const backupDir = join(
  tmpdir(),
  `dsh-timeline-flow-backup-${new Date().toISOString().replace(/[-:.TZ]/gu, '')}`,
)
const changes = []

for (const target of targets) {
  const path = join(root, target.file)
  if (!existsSync(path)) throw new Error(`missing file: ${path}`)
  const text = readFileSync(path, 'utf8')
  const [from, to] = restore ? [target.static, target.animated] : [target.animated, target.static]
  const fromCount = count(text, from)
  const toCount = count(text, to)
  if (fromCount === 0 && toCount === 1) {
    console.log(`already ${restore ? 'restored' : 'patched'}: ${target.file}`)
    continue
  }
  if (fromCount !== 1 || toCount !== 0) {
    throw new Error(
      `unexpected ${target.file}: expected one ${restore ? 'static' : 'animated'} snippet, found ${fromCount}/${toCount}`,
    )
  }
  changes.push({ path, text: text.replace(from, to) })
}

if (changes.length > 0) {
  mkdirSync(backupDir, { recursive: true })
  for (const change of changes) {
    const saved = join(backupDir, change.path.slice(root.length + 1))
    mkdirSync(dirname(saved), { recursive: true })
    copyFileSync(change.path, saved)
  }
  for (const change of changes) writeFileSync(change.path, change.text, 'utf8')
  console.log(`${restore ? 'restored' : 'patched'}: ${changes.length} file(s); backup: ${backupDir}`)
  console.log('DSH will publish the changed client within about 500 ms; no restart is needed.')
} else {
  console.log('nothing to change')
}
