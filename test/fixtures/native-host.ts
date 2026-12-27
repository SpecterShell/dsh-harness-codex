/**
 * Resolve native public entry points from an explicit host installation.
 * Tests must share Cordis and scope identities with that host, so installing a
 * second dependency graph in this design repository would invalidate the proof.
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, mkdtemp, realpath, rm } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join, dirname, isAbsolute, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { TestContext } from 'node:test'

/** Fixture locale shape; both languages are asserted to share these keys. */
interface Locale {
  errors: {
    anchor: string
    version: string
    temporary: string
  }
  tests: Record<string, string>
  fixture: Record<string, string>
}

/**
 * A host module loaded from the external installation. Its API belongs to the
 * host, not to this package, so the fixture treats it as a dynamic namespace.
 */
type NativeModule = Record<string, any>

/**
 * A host-owned value (context, session, service) in tests. The host packages
 * are intentionally not dependencies, so their types are not available here;
 * tests assert behavior rather than host internals.
 */
export type HostValue = any

/** A mounted plugin fiber owned by the calling test context. */
export interface HostFiber {
  await(): Promise<void>
  dispose(): void | Promise<void>
}

/** The Cordis context members these fixtures use to mount a plugin. */
export interface MountableContext {
  plugin(plugin: unknown, config?: unknown): HostFiber
}

export const english = JSON.parse(await readFile(new URL('../locales/en.json', import.meta.url), 'utf8')) as Locale
export const chinese = JSON.parse(await readFile(new URL('../locales/zh-Hans.json', import.meta.url), 'utf8')) as Locale

/**
 * Find the installed host manifest from the `dsh` command.
 *
 * A pnpm shim is a shell script that records the exact entry it launches as
 * `cmd-shim-target=<dir>/lib/bin.js`. An npm global install instead exposes
 * `dsh` as a symlink to `<prefix>/@deepseek-ai/dsh/lib/bin.js`, so the shim
 * parse is empty and the manifest is found by resolving the symlink and
 * walking up to the owning package.json.
 */
async function installedAnchor(): Promise<string | undefined> {
  try {
    const locator = process.platform === 'win32' ? 'where.exe' : 'which'
    const output = execFileSync(locator, ['dsh'], { encoding: 'utf8' }).trim()
    const candidates = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    for (const executable of candidates) {
      try {
        const shim = await readFile(executable, 'utf8')
        const pnpmAssign = /cmd-shim-target=([^\r\n]+)/.exec(shim)?.[1]?.trim()
        const pnpmPath = pnpmAssign?.replace(/^(['"])(.*)\1$/, '$2')
        if (pnpmPath !== undefined && /[\\/]lib[\\/]bin\.js$/i.test(pnpmPath)) {
          const pnpmRoot = pnpmPath.replace(/[\\/]lib[\\/]bin\.js$/i, '')
          const manifest = resolve(dirname(executable), pnpmRoot, 'package.json')
          const parsed = JSON.parse(await readFile(manifest, 'utf8')) as { name?: unknown }
          if (parsed.name === '@deepseek-ai/dsh') return manifest
        }
        const winTarget = /node_modules[\\/]+@deepseek-ai[\\/]+dsh[\\/]+lib[\\/]+bin\.js/.exec(shim)?.[0]
        if (winTarget !== undefined) {
          const manifest = resolve(dirname(executable), dirname(dirname(winTarget)), 'package.json')
          const parsed = JSON.parse(await readFile(manifest, 'utf8')) as { name?: unknown }
          if (parsed.name === '@deepseek-ai/dsh') return manifest
        }
      } catch {
        // Not a readable shim; fall through to directory walk.
      }
      try {
        for (let directory = dirname(await realpath(executable)); ; directory = dirname(directory)) {
          const manifest = join(directory, 'package.json')
          try {
            const parsed = JSON.parse(await readFile(manifest, 'utf8')) as { name?: unknown }
            if (parsed.name === '@deepseek-ai/dsh') return manifest
          } catch {
            // Not this directory's manifest; keep walking toward the install root.
          }
          if (dirname(directory) === directory) break
        }
      } catch {
        // Candidate could not be resolved; try the next candidate from PATH.
      }
    }
    return undefined
  } catch {
    return undefined
  }
}

const anchor = process.env.DSH_NATIVE_ANCHOR ?? await installedAnchor()
assert.ok(anchor !== undefined, english.errors.anchor)
assert.ok(isAbsolute(anchor), english.errors.anchor)
const canonicalAnchor = realpathSync(anchor)
const hostManifest = JSON.parse(await readFile(canonicalAnchor, 'utf8')) as { version?: unknown }
export const hostVersion = String(hostManifest.version)
const require = createRequire(canonicalAnchor)
const semver = require('semver') as { satisfies(version: string, range: string, options?: { includePrerelease?: boolean }): boolean }
const SUPPORTED_HOST_RANGE = '>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-alpha.3 <0.5.0-0'
assert.equal(
  semver.satisfies(hostVersion, SUPPORTED_HOST_RANGE),
  true,
  `${english.errors.version} (found ${hostVersion})`,
)
if (process.env.EXPECTED_DSH_VERSION) {
  assert.equal(
    hostVersion,
    process.env.EXPECTED_DSH_VERSION,
    `Expected exact DSH ${process.env.EXPECTED_DSH_VERSION} host, found ${hostVersion}`,
  )
}

/** Import a public native entry without private subpath access or live mounting. */
export async function native(name: string): Promise<NativeModule> {
  return import(pathToFileURL(require.resolve(`@deepseek-ai/${name}`)).href)
}

/** Resolve a non-scoped dependency installed inside the DSH host package. */
export async function nativeDependency(name: string): Promise<NativeModule> {
  return import(pathToFileURL(require.resolve(name)).href)
}

/** Mount DSH 0.3.x / 0.4.x SessionStore and in-memory PersistedSessionDataService. */
export async function mountSessions(ctx: MountableContext): Promise<void> {
  const { SessionStore } = await native('dsh-session-store')
  const { PersistedSessionDataService } = await native('dsh-session-data-persisted')
  await mount(ctx, SessionStore)
  await mount(ctx, PersistedSessionDataService)
}

/** Create, enter, and announce a live Session in DSH 0.3.x / 0.4.x. */
export async function createSession(
  ctx: HostValue,
  id: string = randomUUID(),
  options?: { meta?: Record<string, unknown> },
): Promise<HostValue> {
  const { SessionId } = await native('dsh-session')
  const data = await ctx.sessionData.create(SessionId(id), options?.meta)
  const session = ctx.sessions.prepare(data, { mode: 'create' })
  ctx.sessions.enter(session)
  ctx.sessions.announce(session)
  return session
}

/** Register a synthetic Agent with DSH 0.3.x (`register`) or 0.4.x (`enter` + `announce`). */
export async function registerAgent(
  ctx: HostValue,
  agent: HostValue,
  source: 'startup' | 'resume' | 'clear' | 'compact' = 'startup',
): Promise<() => void> {
  if (typeof ctx.agents.register === 'function') {
    return await ctx.agents.register(agent)
  }
  const remove = ctx.agents.enter(agent)
  try {
    await ctx.agents.announce(agent, source)
  } catch (error) {
    remove()
    throw error
  }
  return remove
}

/** Mount DSH 0.3.x ToolsService with its native root registry. */
export async function mountNativeTools(ctx: MountableContext): Promise<void> {
  const { ToolsService } = await native('dsh-tools')
  const nativeRegistry = await native('dsh-tool-registry-native')
  await mount(ctx, ToolsService)
  await mount(ctx, nativeRegistry)
}

/** Capture exact package provenance for reproducibility instead of semver guesses. */
export async function provenance(names: string[]): Promise<Array<{ name: string; version: string; manifestPath: string }>> {
  return Promise.all(names.map(async name => {
    const manifestPath = await realpath(require.resolve(`@deepseek-ai/${name}/package.json`))
    const { version } = JSON.parse(await readFile(manifestPath, 'utf8')) as { version: string }
    return { name: `@deepseek-ai/${name}`, version, manifestPath }
  }))
}

/** Mount and await a native plugin; teardown remains owned by the root Fiber. */
export async function mount(ctx: MountableContext, plugin: unknown, config?: unknown): Promise<HostFiber> {
  const fiber = ctx.plugin(plugin, config)
  await fiber.await()
  return fiber
}

/** Own a unique temporary root and check its identity before recursive cleanup. */
export async function temporary(t: TestContext): Promise<string> {
  const parent = await realpath(tmpdir())
  const path = await mkdtemp(join(parent, 'dsh-codex-proof-'))
  t.after(async () => {
    assert.equal(dirname(path), parent, english.errors.temporary)
    assert.equal(await realpath(path), path, english.errors.temporary)
    await rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  return path
}
