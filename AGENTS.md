# Agent notes

- `src/surface.ts` uses `ctx.tools.names().restrictable` to filter inherited host tools. Registrations inside the preset's own scope remain visible.
- `src/persona.ts` sets `complete: true` by default to replace inherited prompt sections, and strips DSH self-development contexts (`harness:source`, `app:web-surface`) unless `suppressHarnessContext: false` (used by `codex-creator`).
- `src/exec/` supports POSIX bash and Windows PowerShell (`node-pty`/ConPTY for TTY sessions and pipe fallback for non-TTY, with a 10,000 ms minimum initial `yield_time_ms` on Windows). A returned session ID means the process is running; a timeout or idle poll leaves exit status unset.
- `src/patch/` is this package's own TypeScript port of Codex's `apply_patch` parser and updater, preserving UTF-8 BOMs, per-line endings, matched context spelling, and `*** End of File` insertions.
- `lib/client.js` bundles `src/ui-primitives.ts` and `diff` so only `react` remains external at runtime. Never import `@deepseek-ai/dsh-client-ui-primitives` or other internal DSH Client packages.
- `engines.dsh` is `>=0.3.0-rc.1 <0.4.0-0` because semver prerelease matching requires explicit prerelease comparators. Legacy `dsh.engines` is ignored by DSH 0.3.x.
- Loader test fixtures must declare injected services before creating child scopes so scoped registrations remain attached.
- Run `pnpm typecheck`, `pnpm build`, `pnpm test`, and `pnpm test:proofs` against a pinned DSH 0.3.0-rc.2 installation (set `DSH_PACKAGE_ROOT` or `DSH_NATIVE_ANCHOR` when needed; set `CODEX_CHECKOUT` to run upstream parity checks).
