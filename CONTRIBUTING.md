# Contributing

Bug reports and pull requests are welcome. Open an issue first for larger changes so we can agree on the design before writing code.

## Setup

Requires Node.js 24.9 or later, pnpm, and DeepSeek Harness (`>=0.3.0-rc.1 <0.4.0-0` or `>=0.4.0-alpha.3 <0.5.0-0`):

```sh
npm install -g @deepseek-ai/dsh@0.3.0-rc.5
pnpm install
pnpm build
```

## Tests

```sh
pnpm typecheck
pnpm test          # unit and preset tests against the installed DSH host
pnpm test:proofs   # DSH 0.3.x / 0.4.x host contract proofs
```

Tests locate DSH through `dsh` on `PATH`. Set `DSH_PACKAGE_ROOT` (path to `@deepseek-ai/dsh`) or `DSH_NATIVE_ANCHOR` (path to its `package.json`) to point at another installation, and set `CODEX_CHECKOUT` to a local Codex checkout to run upstream prompt/grammar parity checks. Tests spawn real local processes in temporary directories and make no LLM calls.

## Trying a local build

Use a separate DSH home so your personal settings, sessions, and `AGENTS.md` files stay isolated.

POSIX shell:

```sh
export DSH_HOME=~/.dsh-dev DSH_AGENTS_HOME=~/.dsh-dev/agents
dsh --profile dev --from-default-profile web --dump-config > /dev/null
dsh plugin --profile dev add link:$PWD
dsh --profile dev --port 13181
```

PowerShell (Windows):

```powershell
$env:DSH_HOME = "$HOME\.dsh-dev"
$env:DSH_AGENTS_HOME = "$HOME\.dsh-dev\agents"
dsh --profile dev --from-default-profile web --dump-config | Out-Null
dsh plugin --profile dev add "link:$PWD"
dsh --profile dev --port 13181
```

Sign in to a model provider in the Web UI. Run `pnpm build` and restart DSH after each edit.

## Evaluation

See [eval/README.md](eval/README.md) for the benchmark suites and runner commands. When a change affects agent behavior, run the relevant tasks across the presets it touches.

## Updating Codex prompts

The files in `prompts/codex/` come from a pinned Codex checkout. To refresh them, check out the target Codex commit and run:

```sh
node scripts/extract-codex-prompts.ts /path/to/codex
```

Update the commit hash in [NOTICE](NOTICE), [docs/differences.md](docs/differences.md), [docs/differences.zh-Hans.md](docs/differences.zh-Hans.md), and the model catalog tables in [README.md](README.md) and [README.zh-Hans.md](README.zh-Hans.md).

## Style

Write TypeScript compatible with Node's type stripping (avoid enums, namespaces, and constructor parameter properties). Add a short comment where intent is non-obvious. Keep commits focused with imperative subject lines ("Add ...", "Fix ...").

## Releases

1. Add a version heading in `CHANGELOG.md`.
2. Update `version` in `package.json`.
3. Commit, tag `vX.Y.Z`, and push the tag.

The release workflow runs CI checks on Linux and Windows, packs the tarball with a build-provenance attestation, stages the package on npm with provenance, and creates the GitHub release with the tarball and notes. Hyphenated tags such as `v0.4.0-rc.1` are marked as prereleases. After staging completes, promote the version on npmjs.com or with `npm stage approve`.
