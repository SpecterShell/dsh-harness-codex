/**
 * Behavior tests for the Codex-style unified exec tools.
 *
 * These mount the real local subprocess and shell services, the real tool
 * registry, and then call the registered definitions' `execute` directly. The
 * tests therefore exercise the same process, output, and ownership paths the
 * model would, without a model or a deployed profile.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { native, mount, mountNativeTools, mountSessions, temporary } from './fixtures/native-host.ts'
import type { HostValue } from './fixtures/native-host.ts'

const execFileAsync = promisify(execFile)

const { Context } = await native('cordis')
const { LocalSubprocessRuntime } = await native('dsh-subprocess-local')
const isWin = process.platform === 'win32'
const LocalShellExecutor = isWin
  ? (await native('dsh-pwsh-local')).PwshLocalExecutor
  : (await native('dsh-bash-local')).LocalBashExecutor
const { SystemPrompt } = await native('dsh-system-prompt')
const { SessionProjectionRegistry } = await native('dsh-session-projection')
const plugin = await import('../src/exec/index.ts')

/** Own native providers in the test context so failures still terminate children. */
async function runtime(t: TestContext) {
  const host = new Context()
  t.after(() => host.fiber.dispose())
  const cwd = await temporary(t)
  await mount(host, LocalSubprocessRuntime)
  await mount(host, LocalShellExecutor, { cwd, graceMs: 100 })
  await mountSessions(host)
  await mount(host, SessionProjectionRegistry)
  await mount(host, SystemPrompt)
  await mountNativeTools(host)
  const fiber = await mount(host, plugin)
  return { host, cwd, fiber }
}

/** The execution context a direct tool call receives from the registry. */
function execution(agent?: HostValue) {
  return {
    callId: 'proof-call',
    name: 'proof',
    arguments: {},
    signal: new AbortController().signal,
    ...agent === undefined ? {} : { agent },
  }
}

async function call(host: HostValue, name: string, args: HostValue, agent?: HostValue) {
  const tool = host.tools.get(name)
  assert.ok(tool, `tool ${name} is registered`)
  return tool.execute(args, execution(agent))
}

/** The fields of one Codex-shaped unified exec response. */
interface ParsedResponse {
  chunkId: string | undefined
  wallTimeSeconds: number
  exitCode: number | undefined
  sessionId: number | undefined
  originalTokenCount: number
  output: string
}

/** Parse the exact response shape Codex emits, without relying on timing values. */
function parse(text: string): ParsedResponse {
  const match = /^(?:Chunk ID: ([0-9a-f]{6})\n)?Wall time: (\d+\.\d{4}) seconds\n(?:Process exited with code (-?\d+)\n)?(?:Process running with session ID (\d+)\n)?(?:Original token count: (\d+)\n)?Output:\n([\s\S]*)$/.exec(text)
  assert.ok(match, `unexpected unified exec response:\n${text}`)
  return {
    chunkId: match[1],
    wallTimeSeconds: Number(match[2]),
    exitCode: match[3] === undefined ? undefined : Number(match[3]),
    sessionId: match[4] === undefined ? undefined : Number(match[4]),
    originalTokenCount: Number(match[5]),
    output: match[6],
  }
}

async function waitForProcessGone(pid: number) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      process.kill(pid, 0)
    } catch {
      return
    }
    await new Promise<void>(resolve => setTimeout(resolve, 20))
  }
  assert.fail(`process ${pid} survived plugin disposal`)
}

await test('advertises the fields the shell service can honor', async t => {
  const { host } = await runtime(t)
  const schema = host.tools.get('exec_command').parameters
  assert.deepEqual(Object.keys(schema.properties).sort(), ['cmd', 'max_output_tokens', 'tty', 'workdir', 'yield_time_ms'])
  assert.deepEqual(schema.required, ['cmd'])
  const write = host.tools.get('write_stdin').parameters
  assert.deepEqual(Object.keys(write.properties).sort(), ['chars', 'max_output_tokens', 'session_id', 'yield_time_ms'])
  assert.deepEqual(write.required, ['session_id'])
})

await test('returns exit code and output of a fast command', async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin ? "[Console]::Out.Write('hello')" : 'printf hello'
  const result = parse(await call(host, 'exec_command', { cmd, workdir: cwd }))
  assert.equal(result.exitCode, 0)
  assert.equal(result.sessionId, undefined)
  assert.equal(result.originalTokenCount, 2)
  assert.equal(result.output, 'hello')
  assert.ok(result.wallTimeSeconds >= 0)
  assert.ok(result.chunkId !== undefined)
  assert.match(result.chunkId, /^[0-9a-f]{6}$/)
})

await test('cd and exports do not leak into the next call', async t => {
  const { host, cwd } = await runtime(t)
  const firstCmd = isWin
    ? "$env:CODEX_PROOF_LEAK='changed'; Set-Location ..; [Console]::Out.Write('moved')"
    : 'export CODEX_PROOF_LEAK=changed; cd /; printf moved'
  const secondCmd = isWin
    ? "[Console]::Out.Write((Get-Location).ProviderPath + '|' + $(if ($env:CODEX_PROOF_LEAK) { $env:CODEX_PROOF_LEAK } else { 'unset' }))"
    : 'printf "%s|%s" "$PWD" "${CODEX_PROOF_LEAK-unset}"'
  parse(await call(host, 'exec_command', { cmd: firstCmd, workdir: cwd }))
  const result = parse(await call(host, 'exec_command', { cmd: secondCmd, workdir: cwd }))
  assert.equal(result.output, `${cwd}|unset`)
})

await test('yields a session for a slow command and polls without losing output', { timeout: 35_000 }, async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin
    ? "[Console]::Out.Write('one'); [Console]::Out.Flush(); Start-Sleep -Seconds 6; [Console]::Out.Write('two'); [Console]::Out.Flush(); Start-Sleep -Seconds 6; [Console]::Out.Write('three')"
    : 'printf one; sleep 0.35; printf two; sleep 0.35; printf three'
  const start = parse(await call(host, 'exec_command', {
    cmd,
    workdir: cwd,
    yield_time_ms: isWin ? 10_000 : 250,
  }))
  assert.equal(start.exitCode, undefined)
  assert.ok(start.sessionId !== undefined)
  if (!isWin) assert.equal(start.output, 'one')

  let output = start.output
  let sessionId: number | undefined = start.sessionId
  for (let poll = 0; poll < 6 && sessionId !== undefined; poll += 1) {
    const next = parse(await call(host, 'write_stdin', { session_id: sessionId, yield_time_ms: 5000 }))
    output += next.output
    if (next.exitCode !== undefined) {
      assert.equal(next.exitCode, 0)
      sessionId = undefined
    }
  }
  assert.equal(sessionId, undefined, 'the process exited within the polling budget')
  assert.equal(output, 'onetwothree')
})

await test('rejects nonempty input for a non-TTY session', { timeout: 25_000 }, async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin ? 'Start-Sleep -Seconds 20' : 'sleep 5'
  const start = parse(await call(host, 'exec_command', { cmd, workdir: cwd, yield_time_ms: 250 }))
  assert.ok(start.sessionId !== undefined)
  await assert.rejects(
    call(host, 'write_stdin', { session_id: start.sessionId, chars: 'x', yield_time_ms: 250 }),
    /write_stdin failed: stdin is closed for this session; rerun exec_command with tty=true to keep stdin open/,
  )
})

await test('interrupts a non-TTY session with Codex’s control-C input', async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin ? 'Start-Sleep -Seconds 30' : 'sleep 30'
  const start = parse(await call(host, 'exec_command', { cmd, workdir: cwd, yield_time_ms: 250 }))
  assert.ok(start.sessionId !== undefined)
  const done = parse(await call(host, 'write_stdin', { session_id: start.sessionId, chars: '\u0003', yield_time_ms: 250 }))
  assert.equal(done.sessionId, undefined)
  assert.ok(done.exitCode !== undefined && done.exitCode !== 0, 'the interrupt ends the process with a non-zero exit code')
})

await test('delivers input to a TTY session and reports its exit code', async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin
    ? "Write-Host 'READY'; $line = [Console]::In.ReadLine(); Write-Host ('GOT:' + $line); exit 9"
    : 'printf "READY\\n"; IFS= read -r line; printf "GOT:%s\\n" "$line"; exit 9'
  const start = parse(await call(host, 'exec_command', {
    cmd,
    workdir: cwd,
    tty: true,
    // PTY startup is measurably slower on macOS and Windows; the prompt must fit in the wait.
    yield_time_ms: 5000,
  }))
  assert.match(start.output, /READY/)
  assert.ok(start.sessionId !== undefined)

  const poll = parse(await call(host, 'write_stdin', { session_id: start.sessionId, chars: isWin ? 'hello\r\n' : 'hello\n', yield_time_ms: 5000 }))
  assert.equal(poll.exitCode, 9)
  assert.equal(poll.sessionId, undefined)
  assert.match(start.output + poll.output, /GOT:hello/)
  await assert.rejects(
    call(host, 'write_stdin', { session_id: start.sessionId }),
    new RegExp(`Unknown process id ${start.sessionId}`),
  )
})

await test('truncates output in Codex format', async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin ? "[Console]::Out.Write('x' * 5000)" : "head -c 5000 /dev/zero | tr '\\0' x"
  const result = parse(await call(host, 'exec_command', {
    cmd,
    workdir: cwd,
    max_output_tokens: 10,
  }))
  assert.equal(result.exitCode, 0)
  assert.equal(result.originalTokenCount, 1250)
  assert.equal(
    result.output,
    `Warning: truncated output (original token count: 1250)\nTotal output lines: 1\n\n${'x'.repeat(20)}…1240 tokens truncated…${'x'.repeat(20)}`,
  )
})

await test('rejects another owner and an unknown session id', { timeout: 25_000 }, async t => {
  const { host, cwd } = await runtime(t)
  const cmd = isWin ? 'Start-Sleep -Seconds 20' : 'sleep 5'
  const startedAt = performance.now()
  const start = parse(await call(host, 'exec_command', { cmd, workdir: cwd, yield_time_ms: 250 }, { id: 'owner-a' }))
  const elapsedMs = performance.now() - startedAt
  assert.ok(start.sessionId !== undefined)
  if (isWin) {
    assert.ok(
      elapsedMs >= 9_000,
      `Windows exec_command must enforce the 10000 ms floor even when yield_time_ms=250 (elapsed ${Math.round(elapsedMs)} ms)`,
    )
  }
  await assert.rejects(
    call(host, 'write_stdin', { session_id: start.sessionId }, { id: 'owner-b' }),
    /session \d+ belongs to a different agent/,
  )
  await assert.rejects(
    call(host, 'write_stdin', { session_id: 999999 }),
    /Unknown process id 999999/,
  )
})

await test('disposal kills every live process', async t => {
  const { host, cwd, fiber } = await runtime(t)
  const pidPath = join(cwd, 'pid')
  const cmd = isWin
    ? `Set-Content -LiteralPath '${pidPath.replaceAll("'", "''")}' -Value $PID; Start-Sleep -Seconds 30`
    : `echo $$ > ${pidPath}; exec sleep 30`
  const start = parse(await call(host, 'exec_command', { cmd, workdir: cwd, yield_time_ms: isWin ? 1000 : 250 }))
  assert.ok(start.sessionId !== undefined)
  const pid = Number((await readFile(pidPath, 'utf8')).trim())
  assert.ok(Number.isInteger(pid) && pid > 0)
  assert.doesNotThrow(() => process.kill(pid, 0))

  await fiber.dispose()
  await waitForProcessGone(pid)
})

await test('reports non-zero native process exits on both pipe and TTY paths', async t => {
  const { host, cwd } = await runtime(t)
  const cmd = `${JSON.stringify(process.execPath)} -e "process.exit(7)"`
  const pwshCmd = `& ${cmd}`
  const pipeResult = parse(await call(host, 'exec_command', { cmd: isWin ? pwshCmd : cmd, workdir: cwd }))
  assert.ok(pipeResult.exitCode !== undefined && pipeResult.exitCode !== 0, `expected non-zero pipe exit, got ${pipeResult.exitCode}`)
  const ttyResult = parse(await call(host, 'exec_command', { cmd: isWin ? pwshCmd : cmd, workdir: cwd, tty: true, yield_time_ms: 5000 }))
  assert.ok(ttyResult.exitCode !== undefined && ttyResult.exitCode !== 0, `expected non-zero tty exit, got ${ttyResult.exitCode}`)
})

await test('TTY sessions exit a child Node process cleanly without manual ConPTY cleanup', { timeout: 20_000 }, async t => {
  const cwd = await temporary(t)
  const execUrl = new URL('../src/exec/index.ts', import.meta.url).href
  const fixtureUrl = new URL('./fixtures/native-host.ts', import.meta.url).href
  const script = `
    import { native, mount, mountNativeTools, mountSessions } from ${JSON.stringify(fixtureUrl)};
    import * as plugin from ${JSON.stringify(execUrl)};
    const { Context } = await native('cordis');
    const { LocalSubprocessRuntime } = await native('dsh-subprocess-local');
    const isWin = process.platform === 'win32';
    const LocalShell = isWin
      ? (await native('dsh-pwsh-local')).PwshLocalExecutor
      : (await native('dsh-bash-local')).LocalBashExecutor;
    const { SystemPrompt } = await native('dsh-system-prompt');
    const { SessionProjectionRegistry } = await native('dsh-session-projection');
    const host = new Context();
    await mount(host, LocalSubprocessRuntime);
    await mount(host, LocalShell, { cwd: ${JSON.stringify(cwd)}, graceMs: 100 });
    await mountSessions(host);
    await mount(host, SessionProjectionRegistry);
    await mount(host, SystemPrompt);
    await mountNativeTools(host);
    await mount(host, plugin);
    const execTool = host.tools.get('exec_command');
    const cmd = isWin ? "Write-Output 'TTY_CLEAN'; exit 0" : "printf 'TTY_CLEAN\\n'";
    const out = await execTool.execute({ cmd, workdir: ${JSON.stringify(cwd)}, tty: true, yield_time_ms: 5000 }, {
      callId: 'clean-tty',
      name: 'exec_command',
      arguments: {},
      signal: new AbortController().signal,
    });
    if (!out.includes('TTY_CLEAN')) throw new Error('missing output: ' + out);
    await host.fiber.dispose();
  `
  const { stderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    timeout: 15_000,
    env: process.env,
  })
  assert.equal(stderr.trim(), '')
})

await test('background TTY session that yields and exits naturally cleans up without later polling', { timeout: 35_000 }, async t => {
  const cwd = await temporary(t)
  const execUrl = new URL('../src/exec/index.ts', import.meta.url).href
  const fixtureUrl = new URL('./fixtures/native-host.ts', import.meta.url).href
  const script = `
    import { native, mount, mountNativeTools, mountSessions } from ${JSON.stringify(fixtureUrl)};
    import * as plugin from ${JSON.stringify(execUrl)};
    const { Context } = await native('cordis');
    const { LocalSubprocessRuntime } = await native('dsh-subprocess-local');
    const isWin = process.platform === 'win32';
    const LocalShell = isWin
      ? (await native('dsh-pwsh-local')).PwshLocalExecutor
      : (await native('dsh-bash-local')).LocalBashExecutor;
    const { SystemPrompt } = await native('dsh-system-prompt');
    const { SessionProjectionRegistry } = await native('dsh-session-projection');
    const host = new Context();
    await mount(host, LocalSubprocessRuntime);
    await mount(host, LocalShell, { cwd: ${JSON.stringify(cwd)}, graceMs: 100 });
    await mountSessions(host);
    await mount(host, SessionProjectionRegistry);
    await mount(host, SystemPrompt);
    await mountNativeTools(host);
    await mount(host, plugin);
    const execTool = host.tools.get('exec_command');
    const cmd = isWin ? "Start-Sleep -Seconds 12; Write-Output 'BG_DONE'; exit 0" : "sleep 0.6; printf 'BG_DONE\\n'";
    const out = await execTool.execute({ cmd, workdir: ${JSON.stringify(cwd)}, tty: true, yield_time_ms: 250 }, {
      callId: 'bg-tty',
      name: 'exec_command',
      arguments: {},
      signal: new AbortController().signal,
    });
    if (!out.includes('Process running with session ID')) throw new Error('expected yielded session: ' + out);
    // Wait for natural exit + drain without polling write_stdin or disposing early.
    await new Promise(resolve => setTimeout(resolve, isWin ? 3500 : 1800));
    await host.fiber.dispose();
  `
  const { stderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    timeout: 30_000,
    env: process.env,
  })
  assert.equal(stderr.trim(), '')
})

await test('BoundedUtf8Buffer caps unread TTY bytes, preserves UTF-8 boundaries, and does not repeat reads', () => {
  const buf = new plugin.BoundedUtf8Buffer(12)
  buf.push('你好世界') // 12 bytes exact
  assert.deepEqual(buf.read(), { text: '你好世界', lossy: false })
  assert.deepEqual(buf.read(), { text: '', lossy: false })

  // Overflow across a multi-byte UTF-8 boundary: keep newest complete characters and set lossy.
  buf.push('A你好') // 7 bytes
  buf.push('世界!') // 7 bytes -> total 14 > 12, trims front cleanly without U+FFFD
  const overflow = buf.read()
  assert.equal(overflow.lossy, true)
  assert.ok(!overflow.text.includes('\uFFFD'), `unexpected replacement char: ${overflow.text}`)
  assert.ok(Buffer.byteLength(overflow.text, 'utf8') <= 12)
  assert.ok(overflow.text.endsWith('世界!'))
  assert.deepEqual(buf.read(), { text: '', lossy: false })

  // Cross-poll multi-byte UTF-8 sequences (3-byte '你' and 4-byte '😀') must not emit U+FFFD.
  const streamBuf = new plugin.BoundedUtf8Buffer(64)
  streamBuf.push(Uint8Array.of(0xe4, 0xbd))
  assert.deepEqual(streamBuf.read(), { text: '', lossy: false })
  streamBuf.push(Uint8Array.of(0xa0, 0xf0, 0x9f))
  assert.deepEqual(streamBuf.read(), { text: '你', lossy: false })
  streamBuf.push(Uint8Array.of(0x98, 0x80))
  assert.deepEqual(streamBuf.read(), { text: '😀', lossy: false })
})

await test('read-only sandbox confines exec_command without FullLanguage .NET calls', { timeout: 30_000 }, async t => {
  const cwd = await temporary(t)
  const protectedFile = join(cwd, 'protected.txt')
  await writeFile(protectedFile, 'original')
  const host = new Context()
  t.after(() => host.fiber.dispose())
  const { SandboxPolicyService } = await native('dsh-sandbox-policy')
  const { LocalSandboxProvider } = await native('dsh-sandbox-local')
  const SandboxShellExecutor = isWin
    ? (await native('dsh-pwsh-sandbox')).SandboxPwshExecutor
    : (await native('dsh-bash-sandbox')).SandboxBashExecutor
  await mount(host, LocalSubprocessRuntime)
  await mount(host, SandboxPolicyService, { mode: 'read-only', workspaceRoot: cwd })
  await mount(host, LocalSandboxProvider)
  await mount(host, SandboxShellExecutor, { cwd, graceMs: 100 })
  await mountSessions(host)
  await mount(host, SessionProjectionRegistry)
  await mount(host, SystemPrompt)
  await mountNativeTools(host)
  await mount(host, plugin)

  const readCmd = isWin ? "Write-Output 'CONSTRAINED_OK'" : "printf 'CONSTRAINED_OK\\n'"
  let readOut: ParsedResponse
  try {
    readOut = parse(await call(host, 'exec_command', { cmd: readCmd, workdir: cwd }))
  } catch (error) {
    const code = (error as { code?: unknown; cause?: { code?: unknown } })?.code
      ?? (error as { cause?: { code?: unknown } })?.cause?.code
    if (code === 'SANDBOX_UNAVAILABLE' || String(error).includes('SANDBOX_UNAVAILABLE')) {
      t.skip('sandbox backend unavailable on this host')
      return
    }
    throw error
  }
  assert.equal(readOut.exitCode, 0)
  assert.match(readOut.output, /CONSTRAINED_OK/)

  const writeCmd = isWin
    ? `Set-Content -LiteralPath '${protectedFile.replaceAll("'", "''")}' -Value 'altered'`
    : `printf altered > ${JSON.stringify(protectedFile)}`
  const writeOut = parse(await call(host, 'exec_command', { cmd: writeCmd, workdir: cwd, yield_time_ms: 10_000 }))
  assert.equal(writeOut.sessionId, undefined, 'sandboxed write test must settle before assertions')
  assert.equal(await readFile(protectedFile, 'utf8'), 'original')
  assert.ok(
    (writeOut.exitCode !== undefined && writeOut.exitCode !== 0)
    || /denied|read-only|permission|not permitted/i.test(writeOut.output),
  )
})

await test('clampYield enforces 10s floor on win32 and 250ms floor on POSIX', () => {
  assert.equal(plugin.clampYield(0, 'win32'), 10_000)
  assert.equal(plugin.clampYield(250, 'win32'), 10_000)
  assert.equal(plugin.clampYield(15_000, 'win32'), 15_000)
  assert.equal(plugin.clampYield(60_000, 'win32'), 30_000)

  assert.equal(plugin.clampYield(0, 'linux'), 250)
  assert.equal(plugin.clampYield(250, 'linux'), 250)
  assert.equal(plugin.clampYield(5_000, 'darwin'), 5_000)
  assert.equal(plugin.clampYield(60_000, 'linux'), 30_000)
})

await test('exec_command decouples PowerShell guidance from OS platform yield description', async () => {
  const registerWithDialect = async (dialect: 'pwsh' | 'bash') => {
    const registered = new Map<string, HostValue>()
    const ctx: HostValue = {
      effect: () => () => {},
      on: () => () => {},
      get: () => undefined,
      shell: { program: { dialect, executable: dialect } },
      subprocess: {},
      tools: { register: (def: HostValue) => { registered.set(def.name, def); return () => {} } },
    }
    plugin.apply(ctx)
    return registered.get('exec_command')
  }
  const pwshTool = await registerWithDialect('pwsh')
  const bashTool = await registerWithDialect('bash')
  assert.ok(pwshTool.description.includes(plugin.WINDOWS_SHELL_GUIDANCE), 'pwsh dialect appends PowerShell guidance')
  assert.ok(!bashTool.description.includes(plugin.WINDOWS_SHELL_GUIDANCE), 'bash dialect omits PowerShell guidance')
  const expectedYieldRange = isWin ? '10000-30000 ms' : '250-30000 ms'
  assert.ok(pwshTool.parameters.properties.yield_time_ms.description.includes(expectedYieldRange))
  assert.ok(bashTool.parameters.properties.yield_time_ms.description.includes(expectedYieldRange))
})

await test('Windows exec_command enforces the 10000 ms initial yield floor in real execution', {
  skip: !isWin,
  timeout: 20_000,
}, async t => {
  const { host, cwd } = await runtime(t)
  const result = parse(await call(host, 'exec_command', {
    cmd: "Start-Sleep -Milliseconds 1200; [Console]::Out.Write('FLOOR_OK')",
    workdir: cwd,
    yield_time_ms: 250,
  }))
  assert.equal(result.sessionId, undefined, '1.2s command completes within the 10s Windows floor without yielding')
  assert.equal(result.exitCode, 0)
  assert.equal(result.output, 'FLOOR_OK')
})
