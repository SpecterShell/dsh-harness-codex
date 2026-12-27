import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)

function flattenLocale(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  assert.ok(obj !== null && typeof obj === 'object' && !Array.isArray(obj), `Expected object at ${prefix || '<root>'}`)
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [childKey, childValue] of flattenLocale(value, path)) {
        out.set(childKey, childValue)
      }
    } else {
      assert.equal(typeof value, 'string', `Locale value at ${path} must be a string`)
      assert.ok((value as string).trim().length > 0, `Locale value at ${path} must be non-empty`)
      out.set(path, value as string)
    }
  }
  return out
}

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1] as string))].sort()
}

await test('package manifest declares DSH 0.3.x / 0.4.x engines.dsh and omits legacy dsh.engines', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
    engines?: { dsh?: string }
    dsh?: { engines?: unknown }
    files?: string[]
  }
  assert.equal(manifest.dsh?.engines, undefined, 'legacy dsh.engines must not be declared')
  assert.equal(manifest.engines?.dsh, '>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-alpha.3 <0.5.0-0')
  assert.ok(manifest.files?.includes('skills'), 'package.json files must include shipped skills/')
})

await test('locale/en.json and locale/zh.json maintain recursive key, type, and placeholder parity', async () => {
  const en = flattenLocale(JSON.parse(await readFile(new URL('locale/en.json', root), 'utf8')))
  const zh = flattenLocale(JSON.parse(await readFile(new URL('locale/zh.json', root), 'utf8')))

  const enKeys = [...en.keys()].sort()
  const zhKeys = [...zh.keys()].sort()
  assert.deepEqual(zhKeys, enKeys, 'locale/zh.json keys must exactly match locale/en.json')

  for (const key of enKeys) {
    assert.deepEqual(
      placeholders(zh.get(key) as string),
      placeholders(en.get(key) as string),
      `Placeholder mismatch for locale key ${key}`,
    )
  }
})

await test('shipped review-agent runtime skill has valid frontmatter and is mounted by cordis.patch.yml', async () => {
  const skill = await readFile(new URL('skills/review-agent/SKILL.md', root), 'utf8')
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/u.exec(skill)
  assert.ok(frontmatter, 'skills/review-agent/SKILL.md must start with YAML frontmatter')
  const fields = new Map<string, string>()
  for (const line of (frontmatter[1] as string).split(/\r?\n/u)) {
    if (!line.trim()) continue
    const match = /^([a-zA-Z0-9_-]+):\s*(.+)$/u.exec(line)
    assert.ok(match, `Invalid frontmatter line: ${line}`)
    fields.set(match[1] as string, (match[2] as string).trim())
  }
  assert.equal(fields.get('name'), 'review-agent')
  assert.ok((fields.get('description') ?? '').length > 0, 'skill frontmatter requires a non-empty description')

  const patch = await readFile(new URL('cordis.patch.yml', root), 'utf8')
  const customSkillMatches = [...patch.matchAll(/customSkillDirs:\r?\n((?:[ \t]+-\s+.+\r?\n?)+)/gu)]
  assert.ok(customSkillMatches.length >= 1, 'cordis.patch.yml must declare at least one customSkillDirs block')
  assert.ok(
    customSkillMatches.every(m => /['"]skills['"]/u.test(m[1] as string)),
    'every customSkillDirs block must mount the shipped skills directory',
  )
})
