import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

function argValue(flag) {
  const idx = process.argv.indexOf(flag)
  return idx >= 0 ? process.argv[idx + 1] : undefined
}

const rawArchive = argValue('--archive')
const rawDshRoot = argValue('--dsh-root')
assert.ok(rawArchive && existsSync(rawArchive), `Missing --archive tarball: ${rawArchive}`)
assert.ok(rawDshRoot && existsSync(join(rawDshRoot, 'package.json')), `Missing --dsh-root DSH package: ${rawDshRoot}`)
const archive = resolve(rawArchive)
const dshRoot = resolve(rawDshRoot)
const dshPkgPathReal = realpathSync(join(dshRoot, 'package.json'))
const dshRootReal = dirname(dshPkgPathReal)
const hostReq = createRequire(dshPkgPathReal)
const semver = hostReq('semver')

const dshPkg = JSON.parse(readFileSync(dshPkgPathReal, 'utf8'))
const expectedDshVersion = argValue('--expected-dsh-version') ?? process.env.EXPECTED_DSH_VERSION
const supportedHostRange = '>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-alpha.3 <0.5.0-0'
assert.equal(
  semver.satisfies(String(dshPkg.version), supportedHostRange),
  true,
  `Expected DSH host matching ${supportedHostRange}, found ${dshPkg.version}`,
)
if (expectedDshVersion) {
  assert.equal(dshPkg.version, expectedDshVersion, `Expected exact DSH ${expectedDshVersion} host, found ${dshPkg.version}`)
}

const isWin = process.platform === 'win32'
const work = mkdtempSync(join(tmpdir(), 'dsh-codex-consumer-'))
try {
  writeFileSync(join(work, 'package.json'), JSON.stringify({
    name: 'codex-consumer-proof',
    private: true,
    type: 'module',
    dependencies: {
      '@spectershell/dsh-harness-codex': `file:${archive.replaceAll('\\', '/')}`,
    },
  }, null, 2))

  if (isWin) {
    execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm install --no-audit --no-fund --ignore-scripts --omit=peer --legacy-peer-deps'], {
      cwd: work,
      stdio: 'inherit',
    })
  } else {
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--omit=peer', '--legacy-peer-deps'], {
      cwd: work,
      stdio: 'inherit',
    })
  }

  // Link ONLY declared `@deepseek-ai/*` peerDependencies from the DSH host so undeclared host
  // packages cannot silently resolve and direct dependencies (e.g. `@deepseek-ai/schemastery`)
  // remain intact from the consumer's own install tree.
  const installedManifestPath = join(work, 'node_modules', '@spectershell', 'dsh-harness-codex', 'package.json')
  const installedManifest = JSON.parse(readFileSync(installedManifestPath, 'utf8'))
  const declaredPeers = Object.keys(installedManifest.peerDependencies ?? {})
  const declaredDeps = new Set(Object.keys(installedManifest.dependencies ?? {}))
  const consumerScope = join(work, 'node_modules', '@deepseek-ai')
  mkdirSync(consumerScope, { recursive: true })
  for (const peer of declaredPeers) {
    assert.ok(peer.startsWith('@deepseek-ai/'), `Unexpected non-DSH peer: ${peer}`)
    const name = peer.slice('@deepseek-ai/'.length)
    const source = dirname(realpathSync(hostReq.resolve(`${peer}/package.json`)))
    const dest = join(consumerScope, name)
    assert.ok(existsSync(source), `Missing host peer ${peer} at ${source}`)
    assert.equal(existsSync(dest), false, `Peer ${peer} must be supplied by DSH host, not pre-installed by npm`)
    symlinkSync(source, dest, isWin ? 'junction' : 'dir')
  }

  const undeclaredHostPkg = Object.keys(dshPkg.dependencies ?? {})
    .filter(pkgName => pkgName.startsWith('@deepseek-ai/') && !declaredPeers.includes(pkgName) && !declaredDeps.has(pkgName))
    .find(pkgName => {
      try {
        hostReq.resolve(`${pkgName}/package.json`)
        return true
      } catch {
        return false
      }
    })
  assert.ok(undeclaredHostPkg, 'Expected at least one resolvable undeclared @deepseek-ai/* package in DSH host')

  const consumerRootReal = realpathSync(work)

  const verifyScript = join(work, 'verify.mjs')
  writeFileSync(verifyScript, `
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as main from '@spectershell/dsh-harness-codex'
import * as personaMod from '@spectershell/dsh-harness-codex/persona'
import * as execMod from '@spectershell/dsh-harness-codex/exec'
import * as compactionMod from '@spectershell/dsh-harness-codex/compaction'
import * as surfaceMod from '@spectershell/dsh-harness-codex/surface'

assert.equal(typeof main.apply, 'function')
assert.equal(typeof personaMod.apply, 'function')
assert.equal(typeof execMod.apply, 'function')
assert.equal(typeof compactionMod.apply, 'function')
assert.equal(typeof surfaceMod.apply, 'function')

const consumerReq = createRequire(import.meta.url)
const harnessPkgPath = consumerReq.resolve('@spectershell/dsh-harness-codex/package.json')
const harnessPkg = JSON.parse(readFileSync(harnessPkgPath, 'utf8'))
const hostPkgPath = ${JSON.stringify(dshPkgPathReal)}
const hostReq = createRequire(hostPkgPath)
const semver = hostReq('semver')

assert.equal(
  semver.satisfies(${JSON.stringify(dshPkg.version)}, harnessPkg.engines.dsh),
  true,
  'Installed DSH host must satisfy packed engines.dsh under default semver',
)
const hostCordisPkg = JSON.parse(readFileSync(realpathSync(hostReq.resolve('@deepseek-ai/cordis/package.json')), 'utf8'))
for (const [peer, range] of Object.entries(harnessPkg.peerDependencies ?? {})) {
  const peerManifest = JSON.parse(readFileSync(realpathSync(hostReq.resolve(peer + '/package.json')), 'utf8'))
  assert.equal(peerManifest.name, peer, \`Resolved peer manifest name mismatch for \${peer}\`)
  assert.equal(
    semver.satisfies(peerManifest.version, range),
    true,
    \`Installed host \${peer}@\${peerManifest.version} must satisfy packed peer range \${range} under default semver\`,
  )
}

const runtimeEntries = [
  '@spectershell/dsh-harness-codex',
  '@spectershell/dsh-harness-codex/persona',
  '@spectershell/dsh-harness-codex/exec',
  '@spectershell/dsh-harness-codex/compaction',
  '@spectershell/dsh-harness-codex/surface',
].map(spec => realpathSync(fileURLToPath(import.meta.resolve(spec))))

function resolveEsmFrom(anchorFile, peer) {
  return realpathSync(fileURLToPath(import.meta.resolve(peer, pathToFileURL(anchorFile).href)))
}

function assertPeerManifestIdentityFromAnchor(anchorFile, peer) {
  const entryReq = createRequire(anchorFile)
  const manifestFromEntry = realpathSync(entryReq.resolve(peer + '/package.json'))
  const manifestFromHost = realpathSync(hostReq.resolve(peer + '/package.json'))
  assert.equal(manifestFromEntry, manifestFromHost, \`Peer \${peer} manifest from \${anchorFile} must match DSH host\`)
  let cjsFromHost
  try {
    cjsFromHost = realpathSync(hostReq.resolve(peer))
  } catch (err) {
    // Only ESM-only packages without a CommonJS/default export condition may omit CJS entry resolution;
    // preserve unexpected errors (missing target file, invalid exports, filesystem errors).
    if (err?.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw err
    cjsFromHost = undefined
  }
  if (cjsFromHost !== undefined) {
    const cjsFromEntry = realpathSync(entryReq.resolve(peer))
    assert.equal(cjsFromEntry, cjsFromHost, \`Peer \${peer} CJS entry from \${anchorFile} must match DSH host\`)
  }
}

function assertPeerEsmIdentityFromAnchor(anchorFile, peer) {
  const esmFromEntry = resolveEsmFrom(anchorFile, peer)
  const esmFromHost = resolveEsmFrom(hostPkgPath, peer)
  assert.equal(esmFromEntry, esmFromHost, \`Peer \${peer} ESM entry from \${anchorFile} must match DSH host\`)
}

function assertPeerIdentityFromAnchor(anchorFile, peer) {
  assertPeerManifestIdentityFromAnchor(anchorFile, peer)
  assertPeerEsmIdentityFromAnchor(anchorFile, peer)
}

const peerNames = Object.keys(harnessPkg.peerDependencies ?? {})
for (const entryFile of runtimeEntries) {
  for (const peer of peerNames) {
    assertPeerIdentityFromAnchor(entryFile, peer)
  }
}

// Verify direct dependency @deepseek-ai/schemastery resolved from the fresh consumer tree
// (not from the DSH host tree) and satisfies its exact declared semver range.
const mainReq = createRequire(runtimeEntries[0])
const schemasteryPkgPath = realpathSync(mainReq.resolve('@deepseek-ai/schemastery/package.json'))
const consumerPrefix = ${JSON.stringify(consumerRootReal + sep)}
const dshPrefix = ${JSON.stringify(dshRootReal + sep)}
assert.ok(
  schemasteryPkgPath.startsWith(consumerPrefix),
  \`Expected @deepseek-ai/schemastery inside consumer install (\${consumerPrefix}), got \${schemasteryPkgPath}\`,
)
assert.ok(
  !schemasteryPkgPath.startsWith(dshPrefix),
  \`@deepseek-ai/schemastery must not resolve into DSH host (\${dshPrefix})\`,
)

const schemasteryRange = harnessPkg.dependencies['@deepseek-ai/schemastery']
const tildeMatch = typeof schemasteryRange === 'string' && /^~(\\d+)\\.(\\d+)\\.(\\d+)$/.exec(schemasteryRange)
assert.ok(tildeMatch, \`Expected tilde semver range ~X.Y.Z for @deepseek-ai/schemastery, got \${schemasteryRange}\`)
const [, sMaj, sMin, sPat] = tildeMatch.map(Number)
const schemasteryPkg = JSON.parse(readFileSync(schemasteryPkgPath, 'utf8'))
assert.equal(
  semver.satisfies(schemasteryPkg.version, schemasteryRange),
  true,
  \`Expected schemastery \${schemasteryPkg.version} to satisfy declared range \${schemasteryRange}\`,
)
assert.equal(semver.satisfies(\`\${sMaj}.\${sMin}.\${sPat}\`, schemasteryRange), true)
assert.equal(semver.satisfies(\`\${sMaj}.\${sMin}.\${sPat + 99}\`, schemasteryRange), true)
assert.equal(semver.satisfies(\`\${sMaj}.\${sMin + 1}.0\`, schemasteryRange), false)

// Positive control + negative proof 1: undeclared host-only package resolves from host,
// and must NOT resolve from the packed consumer.
assert.ok(hostReq.resolve(${JSON.stringify(undeclaredHostPkg + '/package.json')}))
assert.throws(
  () => mainReq.resolve(${JSON.stringify(undeclaredHostPkg + '/package.json')}),
  { code: 'MODULE_NOT_FOUND' },
  \`Undeclared host package ${undeclaredHostPkg} must not resolve from packed consumer\`,
)

// Negative proof 2: a deliberately shadowed peer in a nested directory MUST fail identity verification.
const shadowRoot = join(${JSON.stringify(consumerRootReal)}, 'shadow-check')
const shadowPeerDir = join(shadowRoot, 'node_modules', '@deepseek-ai', 'cordis')
mkdirSync(shadowPeerDir, { recursive: true })
try {
  writeFileSync(join(shadowPeerDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/cordis', version: '4.1.0', type: 'module', main: './index.js', exports: { '.': './index.js', './package.json': './package.json' } }))
  writeFileSync(join(shadowPeerDir, 'index.js'), 'export const shadowed = true\\n')
  const shadowAnchor = join(shadowRoot, 'entry.js')
  writeFileSync(shadowAnchor, '')
  assert.throws(
    () => assertPeerManifestIdentityFromAnchor(shadowAnchor, '@deepseek-ai/cordis'),
    /must match DSH host/,
    'Shadowed peer fixture must be rejected by CJS manifest identity verifier',
  )
  assert.notEqual(
    resolveEsmFrom(shadowAnchor, '@deepseek-ai/cordis'),
    resolveEsmFrom(hostPkgPath, '@deepseek-ai/cordis'),
    'Parent-aware ESM resolution must honor distinct anchors',
  )
  assert.throws(
    () => assertPeerEsmIdentityFromAnchor(shadowAnchor, '@deepseek-ai/cordis'),
    /ESM entry .* must match DSH host/,
    'Shadowed peer fixture must be rejected independently by ESM entry identity verifier',
  )
} finally {
  rmSync(shadowRoot, { recursive: true, force: true })
}

console.log('Packed dsh-harness-codex ESM consumer proof OK (DSH ' + ${JSON.stringify(dshPkg.version)} + ', cordis ' + hostCordisPkg.version + ', ' + peerNames.length + ' peers x ' + runtimeEntries.length + ' runtime entries verified, schemastery ' + schemasteryPkg.version + ', undeclared blocked: ${undeclaredHostPkg})')
`, 'utf8')

  execFileSync(process.execPath, ['--experimental-import-meta-resolve', verifyScript], { cwd: work, stdio: 'inherit' })
} finally {
  rmSync(work, { recursive: true, force: true })
}
