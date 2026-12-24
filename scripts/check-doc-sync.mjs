#!/usr/bin/env node
/**
 * Verify documentation stays in sync with authoritative code/CI pins:
 * 1. Every model slug in prompts/codex/models.json resolves to a regular file
 *    and appears in README.md and README.zh-Hans.md.
 * 2. The pinned openai/codex commit SHA in .github/workflows/ci.yml matches the
 *    current-tracking SHA in NOTICE, docs/differences.md, and docs/differences.zh-Hans.md.
 */
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

const modelsJson = JSON.parse(await readFile(join(root, 'prompts/codex/models.json'), 'utf8'))
const mapping = modelsJson.models ?? modelsJson
const slugs = Object.keys(mapping)
assert.ok(slugs.length > 0, 'prompts/codex/models.json must contain model slugs')

for (const [slug, file] of Object.entries(mapping)) {
  const target = join(root, 'prompts/codex', String(file))
  assert.ok(statSync(target, { throwIfNoEntry: false })?.isFile(), `Missing prompt file for ${slug}: prompts/codex/${file}`)
}

for (const readme of ['README.md', 'README.zh-Hans.md']) {
  const text = await readFile(join(root, readme), 'utf8')
  for (const slug of slugs) {
    assert.ok(text.includes(`\`${slug}\``), `${readme} is missing model catalog slug \`${slug}\``)
  }
}

const ci = await readFile(join(root, '.github/workflows/ci.yml'), 'utf8')
const shaMatch = /repository:\s*openai\/codex\r?\n\s*ref:\s*([0-9a-f]{40})/u.exec(ci)
assert.ok(shaMatch, 'Could not find pinned openai/codex ref in .github/workflows/ci.yml')
const pinnedSha = shaMatch[1]
const shortSha = pinnedSha.slice(0, 8)
const exactShaPattern = new RegExp(`(?:\\b${pinnedSha}\\b|\\b${shortSha}\\b(?![0-9a-f]))`, 'i')

const notice = await readFile(join(root, 'NOTICE'), 'utf8')
const noticeTop = notice.split(/\r?\n\r?\n/u)[0] ?? ''
assert.ok(noticeTop.includes(pinnedSha), `NOTICE header does not reference exact pinned Codex commit ${pinnedSha}`)

for (const doc of ['docs/differences.md', 'docs/differences.zh-Hans.md']) {
  const text = await readFile(join(root, doc), 'utf8')
  const firstTrack = text.match(/openai\/codex\/tree\/([0-9a-f]{40})/i)
  assert.ok(firstTrack, `${doc} is missing an openai/codex/tree/<sha> tracking link`)
  assert.equal(firstTrack[1].toLowerCase(), pinnedSha.toLowerCase(), `${doc} tracking link does not match pinned SHA ${pinnedSha}`)
  assert.ok(exactShaPattern.test(text), `${doc} does not display exact pinned commit ${shortSha}/${pinnedSha}`)
}

console.log(`Doc sync OK: ${slugs.length} model slugs verified and Codex pin ${shortSha} matched.`)
