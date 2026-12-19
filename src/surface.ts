/**
 * Narrow the tool surface of Agents that select this preset.
 *
 * The mask is a `deny` list in the preset's own scope, not an `allow` list in
 * each Agent's scope. DSH's tool registry filters inherited names through
 * every layer of the scope chain, and an Agent's preset binding parents the
 * Agent scope onto this one, so the deny follows the binding for free:
 * `AgentPresetRegistry` rebinding only re-parents the Agent scope
 * (`recompose()`/`select()`), so a blank session that switches to or away from
 * this preset gains or loses the mask without a new `agent/created`. An
 * `allow` list here would be wrong instead: `restrict()` validates names
 * against the calling scope's inherited restrictable names, and this preset's
 * own registrations are inherited by its Agents, so an allow list would hide
 * every tool this preset registers. Denying only host tools leaves those rows
 * visible.
 *
 * Compatibility note: DSH 0.3.0-rc.2 removed the 0.2.x `view()` method and
 * currently keeps `names(scope)` as a TypeScript `private` method on
 * `ToolsService` (still present at runtime). Because a preset scope has no
 * enclosing scope, calling `names()` without a scope key yields the global
 * restrictable set. Access is isolated in {@link restrictableHostToolNames}
 * so any future DSH change fails clearly at one boundary.
 */
import type { SurfaceContext, ToolsService } from './types.js'

/**
 * Read inherited restrictable host tool names from DSH 0.3.0-rc.2's
 * `ToolsService`. Encapsulated here because `names()` is marked `private` in
 * DSH 0.3.0-rc.2's declarations and has no public equivalent yet.
 */
function restrictableHostToolNames(tools: ToolsService): ReadonlySet<string> {
  const internal = tools as ToolsService & {
    names?: (scope?: unknown) => { readonly restrictable?: ReadonlySet<string> }
  }
  if (typeof internal.names !== 'function') {
    throw new Error('preset-surface: host ctx.tools.names() is unavailable in this DSH version')
  }
  const result = internal.names()
  if (!(result?.restrictable instanceof Set)) {
    throw new Error('preset-surface: host ctx.tools.names().restrictable returned an unexpected shape')
  }
  return result.restrictable
}

/** Diagnostic plugin name. */
export const name = 'preset-surface'

/** `tools` supplies the mask and the change event that keeps it current. */
export const inject = ['tools']

/** The row config: host tool names the deployment wants to keep. */
export interface SurfaceConfig {
  allow?: string[]
  /**
   * Host tool names to hide instead of everything else. When present, the
   * preset masks exactly these names (for the extended preset, which keeps
   * non-conflicting host tools); when absent, every host tool is hidden.
   */
  deny?: string[]
}

/**
 * Install the host-tool deny list and keep it in step with the tool registry.
 *
 * `allow` is the escape hatch for a deployment that wants a host tool kept;
 * it defaults to none. Names that the preset itself registers never appear in
 * the global view, so they never need an exemption.
 *
 * @param ctx - preset-scope context, whose scope owns the restriction.
 * @param config - `allow`, host tool names to let through.
 */
export function apply(ctx: SurfaceContext, config: SurfaceConfig = {}): void {
  const allow = config.allow ?? []
  if (!Array.isArray(allow) || allow.some((tool) => typeof tool !== 'string')) {
    throw new TypeError('preset-surface: allow must be an array of tool names')
  }
  const rowAllowed = new Set(allow)
  const denyOnly = config.deny
  if (denyOnly !== undefined && (!Array.isArray(denyOnly) || denyOnly.some((tool) => typeof tool !== 'string'))) {
    throw new TypeError('preset-surface: deny must be an array of tool names')
  }
  if (denyOnly?.includes('run_code')) {
    ctx.logger?.warn('preset-surface: ignoring reserved PTC tool "run_code" in deny list because DSH forbids restricting it')
  }
  const configuredDeny = denyOnly === undefined
    ? undefined
    : [...new Set(denyOnly.filter((tool) => tool !== 'run_code'))]
  let masked: string[] = []
  let dispose: (() => void) | undefined
  let syncing = false

  /**
   * Recompute the deny set and reinstall the restriction only when it changed.
   *
   * The settings service, when mounted, adds its allow list on top of the
   * row's list. It is read here, not captured once, so a saved setting is
   * picked up the next time the mask is recomputed.
   *
   * With `deny` configured the mask is those explicit names (DSH 0.3.x
   * `restrict({ deny })` accepts unoffered names directly). Without it, every
   * inherited restrictable name from `ctx.tools.names().restrictable` is
   * masked. The new restriction is installed before disposing the previous one
   * so a failed `restrict()` call never drops active isolation.
   */
  const sync = (): void => {
    if (syncing) return
    const liveAllowed = ctx.get('codexSettings')?.surfaceAllow() ?? []
    const allowed = new Set([...rowAllowed, ...liveAllowed])
    let deny: string[]
    if (configuredDeny !== undefined) {
      deny = configuredDeny.filter((tool) => !allowed.has(tool)).sort()
    } else {
      const known = restrictableHostToolNames(ctx.tools)
      deny = [...known]
        .filter((tool) => tool !== 'run_code' && !allowed.has(tool))
        .sort()
    }
    if (deny.length === masked.length && deny.every((tool, index) => tool === masked[index])) return
    syncing = true
    try {
      const previous = dispose
      const next = deny.length === 0 ? undefined : ctx.tools.restrict({ deny })
      dispose = next
      masked = deny
      previous?.()
    } finally {
      syncing = false
    }
  }

  // `restrict()` attaches its layer effect to this plugin's fiber, so unloading
  // the preset lifts the mask; the disposer is retained only to replace it.
  // In deny-only mode the deny list is independent of late tool registrations.
  if (configuredDeny === undefined) {
    ctx.on('tools/change', sync)
  }
  // A saved settings form changes the allow list without touching the tool
  // registry, so the registry event alone would leave the mask stale.
  ctx.on('settings/document-updated', sync)
  sync()
}
