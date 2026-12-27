# @spectershell/dsh-harness-codex

[![CI](https://github.com/SpecterShell/dsh-harness-codex/actions/workflows/ci.yml/badge.svg)](https://github.com/SpecterShell/dsh-harness-codex/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@spectershell/dsh-harness-codex)](https://www.npmjs.com/package/@spectershell/dsh-harness-codex)

[简体中文](README.zh-Hans.md)

An agent preset bundle for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) that reproduces the OpenAI Codex workflow on Linux, macOS, and Windows. The agent inspects files through the shell, edits code with `apply_patch`, and runs each command in its own process. The tools follow Codex's conventions, with adaptations for DSH's runtime and approval system, so GPT models work as trained. Other models get the same tools paired with a dedicated prompt.

## Installation

```sh
dsh plugin --profile web add @spectershell/dsh-harness-codex
```

Restart DSH after installation. New sessions then offer **Codex mode**, **Codex strict mode**, **Codex PTC**, and **Codex Creator**. Requires DSH `>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-alpha.3 <0.5.0-0` and Node.js 24.9 or later.

## Features

### Presets

| Preset | Description |
| --- | --- |
| **Codex mode** | The Codex tool set alongside non-overlapping host tools. <ul><li>Hides built-ins duplicated by Codex (`read`, `write`, `edit`, `glob`, `grep`, `read_image`, `bash`, `pwsh`, `todo_write`)</li><li>Keeps all other host and third-party plugin tools visible</li><li>Includes `skill` plus subagent delegation and messaging tools</li></ul> |
| **Codex strict mode** | By default, exposes the five Codex tools, `skill`, and subagent delegation tools. <ul><li>Five Codex tools plus the `skill` loader for bundled skills</li><li>Hides all other profile plugin tools unless added to `surfaceAllow`</li><li>Includes subagent delegation and messaging tools</li></ul> |
| **Codex PTC** | Exposes the Codex tool set inside `run_code`. <ul><li>`run_code` is the only direct tool call; every Codex tool and subagent helper (`subagent`, `subagent_fork`) runs inside the program</li><li>Sets `complete: false` on the persona so the PTC transport instructions and tool SDK render below it, keeping DSH self-development contexts hidden</li><li>Keeps the free-form patch bridge off because PTC accepts only `run_code` directly</li></ul> |
| **Codex Creator** | Combines the Codex mode tool surface with DSH plugin-authoring tools. <ul><li>Adds `cordis_inspect_list` and `cordis_inspect_query` for runtime inspection</li><li>Adds plugin manager and plugin market tools when the profile provides a plugin context</li><li>Keeps DSH self-development runtime contexts visible (`suppressHarnessContext: false`)</li></ul> |

User-level and project-level `AGENTS.md` files apply in all four presets.

### Tools

| Tool | Description |
| --- | --- |
| `exec_command` | Runs a shell command in a fresh process (bash on POSIX, PowerShell on Windows). Returns output, or a session ID if the process is still running. |
| `write_stdin` | Polls a running session for output, or writes input to a TTY session (`tty: true`). |
| `apply_patch` | Applies Codex-format patches to UTF-8 text files. |
| `update_plan` | Replaces the plan shown in the To-dos panel. |
| `view_image` | Attaches a local image file to the conversation for vision-capable models. |

See [docs/tools.md](docs/tools.md) for parameters and examples. Codex mode, Codex strict mode, and Codex Creator also expose `skill`.

### Skills

This package bundles the `review-agent` skill adapted from OpenAI Codex under the Apache License 2.0 (see [NOTICE](NOTICE)). Codex mode, Codex strict mode, and Codex Creator mount [skills/](skills/) through DSH's filesystem skill provider so the model can load the review checklist on demand. Codex PTC omits skill rows because PTC accepts only `run_code` as a direct call, where fetched skill text would return inside program output as ordinary data. Codex's other bundled skills (image generation, OpenAI product docs, TUI statusline) depend on Codex-only runtime features and are omitted; ChatGPT subscription image generation is covered by `dsh-codex-subscription`.

### Prompts

The persona selects a system prompt based on the active model ID. Catalog GPT models receive their exact Codex prompt from `prompts/codex/models.json`. Unlisted OpenAI-family models use Codex's fallback prompt, and all other models use [prompts/original.md](prompts/original.md).

| File | Used for |
| --- | --- |
| [prompts/original.md](prompts/original.md) | All non-OpenAI models |
| [prompts/codex/prompt.md](prompts/codex/prompt.md) | OpenAI-family models outside the catalog |
| [prompts/codex/gpt-5.5.md](prompts/codex/gpt-5.5.md) | `gpt-5.5` |
| [prompts/codex/gpt-5.6-sol.md](prompts/codex/gpt-5.6-sol.md) | `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `codex-auto-review`, `gpt-daybreak-blue-latest` |
| [prompts/codex/gpt-6-astra.md](prompts/codex/gpt-6-astra.md) | `gpt-6-astra`, `gpt-6.1-terra` |
| [prompts/codex/gpt-6-luna.md](prompts/codex/gpt-6-luna.md) | `gpt-6-luna` |
| [prompts/codex/gpt-6-sol.md](prompts/codex/gpt-6-sol.md) | `gpt-6-sol` |
| [prompts/codex/gpt-6.1-sol.md](prompts/codex/gpt-6.1-sol.md) | `gpt-6.1-sol` |
| [prompts/codex/gpt-6.2-sol.md](prompts/codex/gpt-6.2-sol.md) | `gpt-6.2-sol`, `gpt-6.2-astra` |
| [prompts/codex/gpt-6.3-astra.md](prompts/codex/gpt-6.3-astra.md) | `gpt-6.3-astra` |
| [prompts/codex/gpt-daybreak-red-latest.md](prompts/codex/gpt-daybreak-red-latest.md) | `gpt-daybreak-red-latest` |
| [prompts/codex/compact-prompt.md](prompts/codex/compact-prompt.md) | Compaction prompt |
| [prompts/codex/compact-summary-prefix.md](prompts/codex/compact-summary-prefix.md) | Compaction summary prefix |

Catalog files are extracted from a pinned Codex checkout. See [CONTRIBUTING.md](CONTRIBUTING.md).

### Instructions

Project instruction files follow Codex's lookup rules: inside each directory, `AGENTS.override.md` takes precedence over `AGENTS.md`, walking from the project root down to the working directory within a 32 KiB UTF-8 byte budget. DSH continues to load user-level files, and project files are re-read before each step.

### Free-form patches

Codex exposes `apply_patch` to GPT models as a Lark-grammar custom tool. This package reproduces that wire format on any OpenAI Responses API route, including the ChatGPT subscription, OpenRouter, and compatible endpoints. It is disabled by default; see [docs/freeform.md](docs/freeform.md).

### Compaction

Each preset replaces DSH's default compaction engine with a local Codex-style engine. When estimated context approaches 90% of the model's window, history is condensed into a summary plus the newest original user messages fitting within 20,000 tokens. `/compact` runs the same engine on demand. Automatic compaction skips runs that would fail to shrink context, and a failed summary leaves context unchanged.

Server-side cloud compaction belongs to provider plugins such as [dsh-codex-subscription](https://github.com/WSL043/dsh-codex-subscription) and is outside this package.

## Settings

The settings form appears on this plugin's detail page under Plugins and in DSH Settings. It controls the free-form patch bridge, the tool surface allow list, and the project instruction byte budget. Saved edits take effect live without restarting DSH. The same values are exposed as JSON at `/codex/settings.json` for diagnostics. See [docs/configuration.md](docs/configuration.md) for every field.

## Documentation

- [Tools](docs/tools.md)
- [Configuration](docs/configuration.md)
- [Free-form patches](docs/freeform.md)
- [Compaction](docs/compaction.md)
- [Differences from Codex](docs/differences.md)
- [Benchmark](docs/benchmark.md)
- [Changelog](CHANGELOG.md)

## Development

```sh
pnpm install
pnpm build
pnpm test
```

Tests require an installed DSH host (for example, `npm install -g @deepseek-ai/dsh@0.3.0-rc.5` or `@deepseek-ai/dsh@0.4.0-alpha.3`, or point `DSH_PACKAGE_ROOT` / `DSH_NATIVE_ANCHOR` at another installation). See [CONTRIBUTING.md](CONTRIBUTING.md) for local profile linking and benchmark setup.

## License

[Apache-2.0](LICENSE). Attribution for bundled Codex material is in [NOTICE](NOTICE).
