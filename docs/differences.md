# Differences from Codex

[简体中文](differences.zh-Hans.md)

This preset tracks [OpenAI Codex](https://github.com/openai/codex) at commit [fc20a543](https://github.com/openai/codex/tree/fc20a54317edd6c76c6c40687d05274c69691051). Because it runs inside DeepSeek Harness with DSH's agent loop, sandbox, and approval UI, several details differ by design.

## exec_command and write_stdin

- The `shell` and `login` options are omitted because DSH's `ctx.shell` service owns shell selection (PowerShell on Windows, bash on POSIX) and startup flags.
- On Windows, `tty: true` sessions run through `node-pty` / ConPTY, non-TTY calls run through standard pipes, and the minimum initial `yield_time_ms` is 10,000 ms (matching Codex).
- `prefix_rule` and `with_additional_permissions` are omitted because DSH approvals have no matching mechanism.
- `require_escalated` runs that single command under DSH's `danger-full-access` mode after user approval, which is DSH's closest equivalent to unsandboxed execution.
- On non-TTY sessions, stderr appears after stdout because DSH returns the two streams separately.
- Output tokens are estimated as `ceil(bytes / 4)`, matching Codex, since DSH's token meter operates on full messages.
- Sessions belong strictly to the agent that spawned them, so another agent sharing the preset cannot access them.
- Sending bare Ctrl-C (`\u0003`) to a non-TTY session via `write_stdin` terminates the process via DSH's shell service. Codex sends `SIGINT`.

## apply_patch

By default, `apply_patch` uses a JSON `input` parameter. You can enable Codex's Lark-grammar free-form format per provider or model; see [freeform.md](freeform.md).

Because this package ports Codex's patch parser and text updater directly, file mutations match Codex: UTF-8 BOMs and per-line endings survive, fuzzy context matches preserve file spelling, empty patches are rejected, and `*** End of File` appends after the true last line. Three presentation details differ:

- `apply_patch` returns DSH's structured commit object and renders the reply from it. Successful updates print Codex's `Success. Updated the following files:` block with `A`, `M`, and `D` lines using resolved paths. Partial failures print completed, failed, and unexecuted sections in order.
- The DSH Web UI renders applied edits in a diff card (with a free-form tag when bridged) and falls back to plain reply text when diff metadata is absent.
- Sandbox and approval refusals use DSH's wording (`Patch rejected before any change (N problems): ...` for filesystem denials, and `the user rejected writing this patch without the sandbox` when escalation is declined).

## update_plan and view_image

- `update_plan` allows multiple `in_progress` steps, matching Codex's runtime handler.
- `view_image` accepts only `path`; DSH has no equivalent to Codex's optional `detail` and `environment_id` fields.

## Prompts

All four presets share the same persona row. Catalog GPT models receive their exact Codex prompt, unlisted OpenAI-family models receive Codex's fallback prompt, and all other models receive [prompts/original.md](../prompts/original.md).

By default, `persona` sets `complete: true` and replaces inherited prompt sections. It also strips DSH self-development contexts (`harness:source` and `app:web-surface`) in `codex`, `codex-strict`, and `codex-ptc`. `codex-ptc` sets `complete: false` so PTC transport instructions and the tool SDK render below the Codex prompt, and `codex-creator` sets `suppressHarnessContext: false` so DSH plugin development contexts stay available.

Upstream Codex prompts occasionally mention Codex-specific features such as hosted web search that are absent in DSH.

## Codex PTC

`codex-ptc` routes every Codex tool and delegation helper through `run_code`. Because the PTC transport accepts only `run_code` directly, `freeform-patch` stays disabled.

## Instructions and context

- DSH loads two user-level instruction roots (`~/.dsh/AGENTS.md` and the shared agents home). Codex reads a single home directory and checks `AGENTS.override.md` there.
- User and project instructions arrive as separate system-reminder messages, with `--- project-doc ---` starting the project message. Codex merges them into one `# AGENTS.md instructions` block.
- Project instructions load regardless of workspace trust and re-read on every step. Codex skips untrusted projects and reloads only when environment selection changes.
- Both Codex and this preset enforce a 32 KiB project budget by default (configurable via settings); DSH also applies a 32 KiB cap to user-level files.
- When the byte budget lands inside a multi-byte UTF-8 character, this preset stops before that character so no replacement glyph appears.
- Local compaction keeps the newest original user messages within 20,000 tokens plus one summary, replacing earlier summaries and preserving leading system and developer messages in place.
- Automatic compaction runs at step boundaries at 90% of the context window. The prompt that started the current turn arrives after the summary. Automatic runs that would fail to shrink context are skipped; manual `/compact` always runs.
- Tool surface filtering follows each preset's configuration. `codex-strict` hides every restrictable host tool outside `allow`. `codex`, `codex-creator`, and `codex-ptc` hide only the built-ins duplicated by Codex tools. See [configuration.md](configuration.md).
