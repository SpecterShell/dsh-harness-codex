# Configuration

[简体中文](configuration.zh-Hans.md)

The presets are declared in [cordis.patch.yml](../cordis.patch.yml) as four `@deepseek-ai/dsh-agent-preset` rows with IDs `preset-codex-inspired`, `preset-codex-extended`, `preset-codex-ptc`, and `preset-codex-creator`. Each entry in a preset's `plugins` list can be overridden.

## Changing a row

The preset editor in the DSH Web UI is the fastest way to adjust a row; saved edits are written to the profile's `cordis.patch.yml`.

You can also write an override by hand. Targeting a preset row replaces its full `config`, so copy the preset block from this package's `cordis.patch.yml`, adjust it, and place it in your profile patch:

```yaml
# ~/.dsh/profiles/web/cordis.patch.yml
- id: preset-codex-extended
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    id: codex
    name: Codex mode
    order: 5
    plugins:
      # full list from the package with your changes
```

The patch row IDs map to presets as follows: `preset-codex-inspired` (`codex-strict`), `preset-codex-extended` (`codex`), `preset-codex-ptc` (`codex-ptc`), and `preset-codex-creator` (`codex-creator`).

Restart DSH after editing `cordis.patch.yml`. Already-open sessions keep the previous preset definition.

To test an override without modifying the profile, pass `--patch` at startup: `dsh --profile web --patch ./my-override.yml`.

## Presets

| Preset ID | Display name | Composition |
| --- | --- | --- |
| `codex` | Codex mode | Codex tools, `skill`, subagent tools, and all non-overlapping host tools. |
| `codex-strict` | Codex strict mode | Five Codex tools, `skill`, and subagent tools, with all other host tools hidden. |
| `codex-ptc` | Codex PTC | Codex tools and subagent tools accessed through `run_code`. |
| `codex-creator` | Codex Creator | Codex mode tool surface plus Cordis inspection, plugin manager, and plugin market tools. |

Codex PTC sets `complete: false` and `suppressHarnessContext: true` on `persona` so the PTC transport instructions and tool SDK render below the Codex prompt and DSH self-development contexts stay hidden. It also leaves `freeform-patch` disabled because PTC accepts only `run_code` as a direct call. Codex Creator sets `suppressHarnessContext: false` on `persona`, and enables plugin manager and market tools whenever the profile exposes a plugin context.

## Settings

The host entry `@spectershell/dsh-harness-codex` registers a live settings form on this plugin's detail page under Plugins (and in DSH Settings). Saved values write to the profile and take effect on the next request, pre-step, or tool sync without restarting DSH.

When the host entry is absent (such as in a headless profile), the row configuration in [cordis.patch.yml](../cordis.patch.yml) acts as the fallback.

| Field | Default | Effect |
| --- | --- | --- |
| Free-form apply_patch | Off | Sends `apply_patch` as an OpenAI Responses grammar tool for matching requests. See [freeform.md](freeform.md). |
| Follow the Codex catalog | Off | When Free-form `apply_patch` is on, matches every model listed in `prompts/codex/models.json` by prefix. |
| Provider and model rules | Empty | Managed in the UI through provider/model pickers or a wildcard input, stored one rule per line (`provider:model`, `provider:`, or `:model`, with `*` globs). Appends to the preset row's rules. |
| Tools kept visible | Empty | Comma- or space-separated tool names added to the `surface` row's `allow` list. |
| Project instruction budget | 32768 | UTF-8 byte budget for project instruction files, from 1024 to 262144. Overrides `project-instructions.maxBytes`. |

Toggling the free-form switch updates the active adapter live. Settings apply across all sessions using these presets, including open ones.

## Rows

| Row | Plugin | Notes |
| --- | --- | --- |
| `persona` | `@spectershell/dsh-harness-codex/persona` | Picks the system prompt for the active model. `complete: false` keeps inherited prompt sections; `suppressHarnessContext` controls `harness:source` and `app:web-surface` contexts. |
| `time-context` | `@deepseek-ai/dsh-time-context` | Supplies current time context in all four presets. |
| `agent-instructions` | `@deepseek-ai/dsh-agent-instructions` | Loads user-level instruction files. |
| `project-instructions` | `@spectershell/dsh-harness-codex/instructions` | Loads project `AGENTS.md` / `AGENTS.override.md` files with Codex precedence and a 32 KiB budget. |
| `exec` | `@spectershell/dsh-harness-codex/exec` | `exec_command` and `write_stdin` on POSIX (bash) and Windows (PowerShell + `node-pty`/ConPTY). |
| `patch` | `@spectershell/dsh-harness-codex/patch` | `apply_patch`, ported from Codex's parser and updater. Preserves BOMs, per-line endings, and matched context. |
| `freeform-patch` | `@spectershell/dsh-harness-codex/freeform` | Free-form `apply_patch` wire bridge, off by default. See [freeform.md](freeform.md). |
| `update-plan` | `@spectershell/dsh-harness-codex/plan` | `update_plan`. No options. |
| `view-image` | `@spectershell/dsh-harness-codex/image` | `view_image`. Requires a vision-capable model. |
| `surface` | `@spectershell/dsh-harness-codex/surface` | Filters inherited host tools via `ctx.tools.names().restrictable`. |
| `skill-filesystem` | `@deepseek-ai/dsh-skill-filesystem` | Registers this package's `skills/` directory as a skill root. Mounted in Codex mode, Codex strict mode, and Codex Creator. |
| `tool-skill` | `@deepseek-ai/dsh-tool-skill` | Exposes `skill`. Mounted in Codex mode, Codex strict mode, and Codex Creator. |
| `tool-cordis` | `@deepseek-ai/dsh-tool-cordis` | Exposes `cordis_inspect_list` and `cordis_inspect_query`. Codex Creator only. |
| `tool-plugin-manager` | `@deepseek-ai/dsh-plugin-manager/tools` | Plugin management tools. Codex Creator only; active when `profileContext` exists. |
| `tool-plugin-market` | `@deepseek-ai/dsh-plugin-market/tools` | Plugin market tools. Codex Creator only; active when `profileContext` exists. |
| `tool-subagent-control` | `@deepseek-ai/dsh-tool-subagent-control` | Subagent control and messaging (`list_agents`, `send_message`, `wait_agent`). Mounted in all four presets. |
| `tool-subagent` | `@deepseek-ai/dsh-tool-subagent` | Spawns subagents (`subagent`, `list_subagent_models`). Mounted in all four presets. |
| `tool-subagent-fork` | `@deepseek-ai/dsh-tool-subagent` | Forks subagents (`subagent_fork`). Mounted in all four presets. |
| `compaction` | `cordis:group` | Codex-style local compaction (`@spectershell/dsh-harness-codex/compaction`) and `/compact`, isolating `compaction`. Mounted in all four presets. |
| `tool-registry-ptc` | `@deepseek-ai/dsh-tool-registry-ptc` | Routes all preset tools through `run_code`. Codex PTC only. |

### surface

In **Codex strict mode** (`codex-strict`), the surface row hides every restrictable host tool outside its `allow` list:

```yaml
- id: surface
  name: '@spectershell/dsh-harness-codex/surface'
  config:
    allow: [exec_command, write_stdin, apply_patch, update_plan, view_image, skill, web_search]
```

Keep the five Codex tools and `skill` in `allow`. If a profile registers a tool with a colliding name, the preset's own registration takes precedence.

**Codex mode** (`codex`), **Codex PTC** (`codex-ptc`), and **Codex Creator** (`codex-creator`) use a `deny` list that hides only built-ins duplicated by Codex tools:

```yaml
- id: surface
  name: '@spectershell/dsh-harness-codex/surface'
  config:
    deny: [read, write, edit, glob, grep, read_image, bash, pwsh, todo_write]
    allow: [exec_command, write_stdin, apply_patch, update_plan, view_image]
```

Host and third-party plugin tools outside that `deny` list remain visible, and `allow` keeps the five Codex tools exposed.

### project-instructions

Project instructions follow Codex's lookup rules: inside each directory, `AGENTS.override.md` takes precedence over `AGENTS.md`, followed by any configured `fallbackFilenames`. Files load from the project root down to the working directory within the byte budget:

```yaml
- id: project-instructions
  name: '@spectershell/dsh-harness-codex/instructions'
  config:
    maxBytes: 32768
    projectRootMarkers: [.git]
    fallbackFilenames: []
```

## Sandbox and approvals

Commands execute under the session's DSH sandbox policy. When a command is blocked, the model can retry with `sandbox_permissions: "require_escalated"` and a `justification`, prompting the user to approve that single call outside the sandbox.

## Windows

`exec_command` and `write_stdin` run on Windows using PowerShell for command execution, `node-pty` / ConPTY for `tty: true` sessions, and standard pipes for non-TTY calls. Matching Codex, Windows enforces a 10,000 ms minimum initial `yield_time_ms`.
