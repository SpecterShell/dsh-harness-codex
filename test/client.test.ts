/**
 * Verify the built browser client bundle (`lib/client.js`) stays independent of
 * internal DSH UI packages (`@deepseek-ai/dsh-client-ui-primitives`), registers
 * its settings card and toolviews, and renders its self-owned UI controls.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

interface VNode {
  type: unknown
  props: Record<string, unknown>
}

function createElement(type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): VNode {
  return {
    type,
    props: {
      ...(props ?? {}),
      ...(children.length === 0
        ? {}
        : { children: children.length === 1 ? children[0] : children }),
    },
  }
}

function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node !== 'object' || node === null || !('type' in node) || !('props' in node)) return node
  const current = node as VNode
  if (typeof current.type === 'function') {
    return expand((current.type as (props: Record<string, unknown>) => unknown)(current.props))
  }
  return {
    ...current,
    props: {
      ...current.props,
      ...('children' in current.props ? { children: expand(current.props.children) } : {}),
    },
  }
}

function collect(root: unknown): VNode[] {
  const out: VNode[] = []
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }
    if (typeof node !== 'object' || node === null || !('type' in node) || !('props' in node)) return
    const current = node as VNode
    out.push(current)
    walk(current.props.children)
  }
  walk(root)
  return out
}

async function loadClientBundle() {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /dsh-client-ui-primitives/, 'lib/client.js must not reference internal DSH UI primitives')

  let registered: { id: string; factory: (require: (name: string) => unknown) => Record<string, unknown> } | undefined
  vm.runInNewContext(source, {
    window: {
      __ModuleLoader__: {
        load(entry: { id: string; factory: (require: (name: string) => unknown) => Record<string, unknown> }) {
          registered = entry
        },
      },
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  })
  assert.ok(registered, 'client bundle must register with __ModuleLoader__')
  assert.equal(registered.id, '@spectershell/dsh-harness-codex')

  const required: string[] = []
  const reactStub = {
    createElement,
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, () => {}],
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (fn: unknown) => fn,
    useRef: (initial: unknown) => ({ current: initial }),
  }
  const exports = registered.factory((name: string) => {
    required.push(name)
    if (name === 'react') return reactStub
    throw new Error(`unexpected browser client dependency: ${name}`)
  })
  assert.deepEqual(required, ['react'])
  return exports
}

await test('lib/client.js requires only react and renders self-owned settings card and toolviews', async () => {
  const client = await loadClientBundle()
  const apply = client.apply as (ctx: Record<string, unknown>) => void

  const registrations: Array<{ options: Record<string, unknown>; factory: (props: Record<string, unknown>) => unknown }> = []
  let mutateCalls = 0
  let snapshot = {
    status: 'ready' as const,
    value: {
      freeformEnabled: false,
      freeformCodexCatalog: false,
      freeformRules: '',
      surfaceAllow: '',
      instructionsMaxBytes: 32768,
    },
    base: {
      freeformEnabled: false,
      freeformCodexCatalog: false,
      freeformRules: '',
      surfaceAllow: '',
      instructionsMaxBytes: 32768,
    },
    user: {},
    writable: true,
    revision: 1,
  }
  const listeners = new Set<() => void>()

  apply({
    effect(setup: () => unknown) {
      setup()
      return () => {}
    },
    locale: {
      register: () => () => {},
      bind: () => (key: string) => key,
    },
    configForms: {
      get: () => ({
        getSnapshot: () => snapshot,
        subscribe: (fn: () => void) => {
          listeners.add(fn)
          return () => { listeners.delete(fn) }
        },
        mutate: async () => {
          mutateCalls += 1
          return true
        },
      }),
      whileServed: (_namespaces: readonly string[], register: (served: ReadonlySet<string>) => unknown) => {
        register(new Set(['include:@spectershell/dsh-harness-codex']))
        return () => {}
      },
    },
    slots: {
      inject(_key: string, cb: () => unknown) {
        const result = cb()
        if (result !== null && typeof result === 'object' && Symbol.iterator in result) {
          for (const _d of result as Iterable<() => void>) { /* drain */ }
        }
        return () => {}
      },
      register(options: Record<string, unknown>, factory: (props: Record<string, unknown>) => unknown) {
        registrations.push({ options, factory })
        return () => {}
      },
    },
  })

  const settingsReg = registrations.find(r => r.options.name === 'plugins.bundle.config')
  assert.ok(settingsReg, 'registers plugins.bundle.config settings card')
  const injected = (settingsReg.options.inject as () => {
    hooks: { codexSettingsCard: { getSnapshot: () => unknown } }
    edit: (field: string, text: string) => void
    resetField: (field: string) => void
    save: () => void
    discard: () => void
  })()
  const settingsTree = collect(expand(settingsReg.factory({
    t: (key: string) => key,
    useCodexSettingsCard: (select: (s: unknown) => unknown) => select(injected.hooks.codexSettingsCard.getSnapshot()),
    edit: injected.edit,
    resetField: injected.resetField,
    save: injected.save,
    discard: injected.discard,
  })))
  assert.equal(settingsTree.filter(node => node.props.role === 'tablist').length, 2, 'renders two segmented boolean controls')
  assert.ok(settingsTree.some(node => node.type === 'button' && node.props.className === 'dsh-harness-codex-ui-save'))

  injected.edit('freeformEnabled', 'on')
  injected.save()
  // While save is in-flight, concurrent edits are ignored.
  assert.equal((injected.hooks.codexSettingsCard.getSnapshot() as { saving: boolean }).saving, true)
  injected.edit('instructionsMaxBytes', '99999')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((injected.hooks.codexSettingsCard.getSnapshot() as { saving: boolean }).saving, false)
  assert.equal(mutateCalls, 1, 'self-owned SettingsFormModel mutates configForms on save')

  // Clearing an inherited numeric field keeps empty controlled draft text without snapping back,
  // and an external override arriving later clears the display-only draft instead of emitting an unset.
  injected.edit('instructionsMaxBytes', '')
  const afterClear = injected.hooks.codexSettingsCard.getSnapshot() as {
    dirty: boolean
    instructionsMaxBytes: { text: string; overridden: boolean; invalid: boolean }
  }
  assert.equal(afterClear.instructionsMaxBytes.text, '', 'clearing inherited numeric field keeps empty draft')
  assert.equal(afterClear.dirty, false, 'clearing un-overridden field stays clean')
  snapshot = { ...snapshot, value: { ...snapshot.value, instructionsMaxBytes: 4096 }, user: { instructionsMaxBytes: 4096 }, revision: 2 }
  for (const listener of listeners) listener()
  const afterExternalOverride = injected.hooks.codexSettingsCard.getSnapshot() as {
    dirty: boolean
    instructionsMaxBytes: { text: string }
  }
  assert.equal(afterExternalOverride.dirty, false, 'display-only empty draft must not become an unset after external override')
  assert.equal(afterExternalOverride.instructionsMaxBytes.text, '4096')
  snapshot = { ...snapshot, value: { ...snapshot.value, instructionsMaxBytes: 32768 }, user: {}, revision: 3 }
  for (const listener of listeners) listener()

  // External revision satisfying a local edit reconciles it so a later external update does not resurrect it.
  injected.edit('instructionsMaxBytes', '65536')
  assert.equal((injected.hooks.codexSettingsCard.getSnapshot() as { dirty: boolean }).dirty, true)
  snapshot = { ...snapshot, value: { ...snapshot.value, instructionsMaxBytes: 65536 }, user: { instructionsMaxBytes: 65536 }, revision: 2 }
  for (const listener of listeners) listener()
  assert.equal((injected.hooks.codexSettingsCard.getSnapshot() as { dirty: boolean }).dirty, false)
  snapshot = { ...snapshot, value: { ...snapshot.value, instructionsMaxBytes: 16384 }, user: { instructionsMaxBytes: 16384 }, revision: 3 }
  for (const listener of listeners) listener()
  const afterExternal = injected.hooks.codexSettingsCard.getSnapshot() as {
    dirty: boolean
    instructionsMaxBytes: { text: string }
  }
  assert.equal(afterExternal.dirty, false, 'satisfied edit must not resurrect after later external update')
  assert.equal(afterExternal.instructionsMaxBytes.text, '16384')

  const execReg = registrations.find(r => r.options.key === 'exec_command')
  assert.ok(execReg, 'registers exec_command toolview')
  const execTree = collect(expand(execReg.factory({
    toolName: 'exec_command',
    cwd: '/repo',
    block: {
      kind: 'tool-result',
      callId: 'fc_1',
      call: { name: 'exec_command', argsRaw: '{"cmd":"echo hi"}' },
      args: { has: () => true, complete: () => true, text: () => 'echo hi' },
      content: [{ type: 'text', text: 'Wall time: 0.2500 seconds\nProcess exited with code 0\nOutput:\ndone\r\u001b[0m\n\u001b[31m10%\r20%\n' }],
      isError: false,
    },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
    t: (key: string) => key,
  })))
  assert.ok(execTree.some(node => node.props['data-terminal'] === ''), 'renders self-owned TerminalBlock')
  const termText = JSON.stringify(execTree)
  assert.ok(termText.includes('"done"'), 'ANSI-only suffix after CR does not erase visible output')
  assert.ok(termText.includes('"20%"') && !termText.includes('"10%"'), 'CR overwrites prior segment while keeping SGR color')

  const patchReg = registrations.find(r => r.options.key === 'apply_patch')
  assert.ok(patchReg, 'registers apply_patch toolview')
  const patchTree = collect(expand(patchReg.factory({
    toolName: 'apply_patch',
    block: {
      kind: 'tool-result',
      callId: 'fc_2|ctc_1',
      call: { name: 'apply_patch', argsRaw: '{}' },
      args: { has: () => false, complete: () => false, text: () => undefined },
      content: [{ type: 'text', text: 'Success.' }],
      isError: false,
      meta: { diffs: [{ path: 'a.ts', oldText: 'old\n', newText: 'new\n' }] },
    },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
    t: (key: string) => key,
  })))
  assert.ok(patchTree.some(node => node.props['data-diff'] === ''), 'renders self-owned DiffBlock')
})
