# Tools

[简体中文](tools.zh-Hans.md)

The presets expose five Codex tools. Their names, parameters, and output conventions follow Codex, with adaptations for DSH's runtime and approval system, so models trained on Codex can call them directly. Codex PTC accesses them through `run_code`, and Codex Creator adds DSH plugin-authoring tools alongside them.

## exec_command

Runs a shell command in a fresh process and returns its output. If the command is still running when the wait window ends, the reply returns a session ID and the process continues in the background.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `cmd` | string | required | Shell command to run. |
| `workdir` | string | turn working directory | Working directory for the command. |
| `tty` | boolean | `false` | Set `true` to allocate a PTY (`node-pty`/ConPTY on Windows); omit or set `false` for standard pipes. |
| `yield_time_ms` | number | 10000 | Wait before yielding output. Clamped to 250 to 30000 ms on POSIX, and 10000 to 30000 ms on Windows. |
| `max_output_tokens` | number | 10000 | Output token budget. Larger values are capped. |
| `sandbox_permissions` | string | `use_default` | Set `require_escalated` to retry outside the sandbox after user approval. Present only when the deployment confines commands. |
| `justification` | string | none | One sentence explaining why escalation is needed; required with `require_escalated`. |

Every call starts an independent process: `cd`, environment exports, and shell functions stay scoped to that call. Output streams incrementally without repeating or dropping bytes, capped at 1 MiB per process. Each reply truncates to its token budget using Codex's head-and-tail format.

### Examples

#### Fast command

A command that finishes within the wait window returns its exit code and output.

Input

```json
{
  "cmd": "git status --short"
}
```

Output

```text
Wall time: 0.1200 seconds
Process exited with code 0
Original token count: 3
Output:
 M src/app.ts
```

#### Command still running

A command that outlives the wait window returns a session ID and keeps running in the background.

Input

```json
{
  "cmd": "for i in 1 2 3; do echo tick $i; sleep 4; done",
  "yield_time_ms": 250
}
```

Output

```text
Wall time: 0.2500 seconds
Process running with session ID 15893
Original token count: 6
Output:
tick 1
```

Once the process exits, the next poll reports `Process exited with code N` with no session ID.

### Special cases

- Two calls share no shell state, so `cd` or exported variables from one call never leak into the next.
- Cancelling the initial `exec_command` wait terminates the process. Cancelling a `write_stdin` poll leaves the background process running.

## write_stdin

Polls a running session for new output, or writes input to a session started with `tty: true`.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `session_id` | number | required | Session ID returned by a running `exec_command` call. |
| `chars` | string | empty | Bytes to send to the session. Pass an empty string to poll. |
| `yield_time_ms` | number | 250 | Wait before yielding. Writes cap at 30000 ms; empty polls clamp to 5000 to 300000 ms. |
| `max_output_tokens` | number | 10000 | Output token budget. |

Sessions belong to the agent that started them, so another agent cannot poll or write to them. Non-TTY sessions close stdin: ordinary text fails with `stdin is closed`, while sending bare `Ctrl-C` (`\u0003`) terminates the process. Finished sessions keep their final output available for one last poll before cleanup. Each agent can hold up to 64 active sessions; exceeding the limit terminates the oldest sessions. Disposing the agent or unloading the preset terminates every remaining session.

Replies use the same envelope as `exec_command`, containing only output produced since the previous reply.

### Examples

#### Poll until exit

Polling the running session above with empty `chars` returns the remaining ticks and the exit code.

Input

```json
{
  "session_id": 15893,
  "chars": "",
  "yield_time_ms": 10000
}
```

Output

```text
Wall time: 8.0000 seconds
Process exited with code 0
Original token count: 12
Output:
tick 2
tick 3
```

#### Write to a TTY session

A session started with `tty: true` accepts keyboard input.

Input

```json
{
  "session_id": 31020,
  "chars": "codex\n",
  "yield_time_ms": 5000
}
```

Output

```text
Wall time: 0.3500 seconds
Process exited with code 0
Original token count: 11
Output:
codex hello codex
```

### Special cases

- Session IDs belonging to another agent or to an already-collected process are rejected.
- Sending bare `Ctrl-C` (`\u0003`) as the entire `chars` value terminates a non-TTY session.

## apply_patch

Creates, updates, moves, and deletes UTF-8 text files using Codex's patch format:

```text
*** Begin Patch
*** Update File: src/app.ts
@@
-const old = true
+const old = false
*** End Patch
```

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `input` | string | required | Patch text. |
| `sandbox_permissions` | string | `use_default` | Set `require_escalated` to retry outside the sandbox after user approval. Present only when the deployment confines file writes. |
| `justification` | string | none | One sentence explaining why escalation is needed; required with `require_escalated`. |

Supported operations are `*** Add File`, `*** Update File`, `*** Delete File`, and `*** Move to:`. The whole patch is verified before any file is written, so a rejected patch touches nothing. Once commits begin, operations execute in order and stop on the first failure without rollback, reporting everything already written:

```text
Success. Updated the following files:
A src/util.ts
M src/app.ts
```

On partial failure, the report lists completed operations first, then the failing operation with its patch line number, then the skipped operations.

This package carries its own TypeScript port of Codex's patch parser and text updater wired to DSH's filesystem service and sandbox. UTF-8 BOMs survive edits, each source line keeps its original ending (CRLF, LF, or lone CR), inserted or replaced lines adopt the file's first line ending, fuzzy context matches keep the original file spelling, empty patches are rejected, and `*** End of File` appends after the true final line. Enabling the free-form bridge sends this tool to matching GPT routes in Codex's Lark-grammar format; see [freeform.md](freeform.md).

## update_plan

Replaces the session's plan displayed in the To-dos panel.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `plan` | array | required | Ordered steps, each with `step` text and `status` (`pending`, `in_progress`, or `completed`). |
| `explanation` | string | none | Optional summary of the plan change. |

Returns `Plan updated`. The plan lives in DSH's todo projection, so it appears in the To-dos panel and survives session replay.

### Examples

#### Update the plan

Input

```json
{
  "plan": [
    { "step": "Inspect the failing test", "status": "completed" },
    { "step": "Fix the bug", "status": "in_progress" },
    { "step": "Run the suite", "status": "pending" }
  ]
}
```

Output

```text
Plan updated
```

### Special cases

- Multiple steps can be `in_progress` at once, matching Codex's runtime handler.

## view_image

Reads a local image file and attaches it to the conversation for vision-capable models.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `path` | string | required | Local path to an image file. |

Accepts PNG, JPEG, WebP, and GIF within the deployment's size and pixel limits, and rejects models without image input support. When an image is downscaled, the reply includes the scale factor so coordinates map back to the original dimensions. The tool attaches the image alongside a text envelope:

```text
<path>/tmp/diagram.png</path>
<type>image</type>
<content>
image/png image, 96x96 px, 356 bytes
</content>
```

### Examples

#### View an image

Input

```json
{
  "path": "/tmp/workspace/diagram.png"
}
```

Output

```text
<path>/tmp/workspace/diagram.png</path>
<type>image</type>
<content>
image/png image, 96x96 px, 356 bytes
</content>
```

### Special cases

- Missing files, non-image payloads, and images exceeding deployment limits fail with an explicit error reason.
