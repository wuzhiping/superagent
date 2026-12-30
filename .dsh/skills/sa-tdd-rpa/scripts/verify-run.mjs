#!/usr/bin/env node
/**
 * Validate one sa-tdd-rpa run directory.
 * Usage: node .dsh/skills/sa-tdd-rpa/scripts/verify-run.mjs tdd-rpa/<runId>
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'

const arg = process.argv[2]
if (!arg) {
  console.error('Usage: node .dsh/skills/sa-tdd-rpa/scripts/verify-run.mjs tdd-rpa/<runId>')
  process.exit(2)
}
const runDir = resolve(arg)
const errors = []
const fail = (message) => errors.push(message)
const rel = (path) => relative(runDir, path).split(sep).join('/')

const htmlPath = join(runDir, 'index.html')
const evidencePath = join(runDir, 'evidence.json')
const shotsDir = join(runDir, 'screenshots')
if (!existsSync(runDir)) fail(`run directory not found: ${runDir}`)
if (!existsSync(htmlPath)) fail('missing index.html')
if (!existsSync(evidencePath)) fail('missing evidence.json')
if (!existsSync(shotsDir)) fail('missing screenshots/ directory')

let html = ''
let evidence = undefined
if (existsSync(htmlPath)) html = readFileSync(htmlPath, 'utf8')
if (existsSync(evidencePath)) {
  const bytes = readFileSync(evidencePath)
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    fail('evidence.json starts with a UTF-8 BOM; write BOM-free UTF-8')
  }
  try { evidence = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
  catch (error) { fail(`evidence.json is not valid UTF-8 JSON: ${String(error)}`) }
}

const shots = existsSync(shotsDir) ? readdirSync(shotsDir).filter(name => name.endsWith('.png')).sort() : []
const timestamped = /^\d{8}T\d{6}Z_\d{2}[a-z]?-[a-z0-9-]+\.png$/
for (const shot of shots) if (!timestamped.test(shot)) fail(`screenshot filename lacks the required UTC timestamp/stage shape: ${shot}`)

const requiredStages = [
  ['00-baseline-overview'],
  ['01-card-created', '01-kanban-login'],
  ['02-evaluation-accepted'],
  ['03-execution-running'],
  ['04-ticket-running'],
  ['05-delivered-input'],
  ['06-ended-list'],
  ['07-ticket-completed'],
  ['09-final-overview'],
]
for (const options of requiredStages) {
  if (!options.some(stage => shots.some(name => name.endsWith(`_${stage}.png`)))) {
    fail(`missing required screenshot stage: ${options.join(' or ')}`)
  }
}

for (const shot of shots) {
  if (html && !html.includes(`screenshots/${shot}`)) fail(`screenshot is not referenced in index.html: ${shot}`)
}

if (html) {
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1])
  for (const ref of refs) {
    if (/^(?:https?:|mailto:|#|data:)/i.test(ref)) continue
    const target = resolve(runDir, ref)
    const inside = target === runDir || target.startsWith(`${runDir}${sep}`)
    if (!inside) { fail(`local reference escapes the run directory: ${ref}`); continue }
    if (!existsSync(target)) fail(`HTML local reference does not exist: ${ref}`)
  }
  for (const needle of ['screenshots/', 'evidence.json', '測試', '<img']) {
    if (!html.includes(needle)) fail(`index.html lacks expected content: ${needle}`)
  }
}

if (evidence) {
  const text = JSON.stringify(evidence)
  for (const key of ['run', 'environment', 'ticket', 'kanban', 'finalOverview']) {
    if (!(key in evidence)) fail(`evidence.json lacks top-level section: ${key}`)
  }
  if (/"(?:password|passwd|secret|token|cookie|apiKey)"\s*:/i.test(text)) {
    fail('evidence.json appears to contain a credential-shaped field')
  }
}

if (errors.length) {
  console.error(`FAIL ${basename(runDir)}`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}
console.log(`OK ${basename(runDir)}: index.html, ${shots.length} timestamped screenshots, evidence.json (no BOM)`)
