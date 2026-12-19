# Benchmark

[简体中文](benchmark.zh-Hans.md)

This report compares **Codex strict mode** against DSH's **Standard** preset on the same models. All tasks, runner scripts, and raw transcripts live under [eval/](../eval/).

Both rounds ran on the preset now called **Codex strict mode** (named **Codex-inspired** at the time of capture). The measurements below are verbatim from those runs.

## Round 1 (2026-11-17)

Captured on DSH 0.2.2-rc.1 with `@spectershell/dsh-harness-codex` 0.1.0.

- Ten coding tasks in Python and Node: bug fixes, a cross-file rename, failing tests, a slow export, an interactive setup wizard, a half-finished refactor, nested `AGENTS.md` rules, an 824-line codebase, an ambiguous config, and a date refactor.
- Two presets: Codex strict mode and Standard.
- Two models: DeepSeek-V4.1-Flash (High) and GPT-6.1-Sol (Medium via ChatGPT subscription), with free-form `apply_patch` enabled for GPT on Codex strict mode.
- One run per task, preset, and model (40 runs total), each in a clean session on a fresh task copy with full access, an isolated DSH home, and no global instructions.

Each task pairs an automated check script with a short transcript rubric.

### Results

All 40 runs passed in a single turn.

| Preset | Model | Tool calls (total / median) | Wall time (total / median) |
| --- | --- | --- | --- |
| Codex strict mode | DeepSeek-V4.1-Flash | 85 / 8 | 2m 45s / 13.5 s |
| Standard | DeepSeek-V4.1-Flash | 117 / 12 | 2m 51s / 15.5 s |
| Codex strict mode | GPT-6.1-Sol | 50 / 5 | 6m 16s / 36 s |
| Standard | GPT-6.1-Sol | 149 / 15.5 | 11m 16s / 67 s |

On GPT, Codex strict mode used a third as many tool calls and roughly half the wall time as Standard, batching reads into a single shell command and patching once. On DeepSeek, Codex strict mode cut tool calls by 27% at roughly the same wall time.

Token usage dropped to roughly a third of Standard on both models. Because the four slices used different token accounting, treat the direction as solid and the exact ratio as approximate. Per-run numbers live in [eval/round-1/results.md](../eval/round-1/results.md).

### Rubric observations

Every run inspected code before editing, kept diffs tight, avoided decoy files, and reported only commands it actually ran.

Reproducing failures before editing was the weakest area: GPT on Codex strict mode skipped reproduction on two tasks, and no run reproduced the error in the refactor task.

Long and interactive commands worked under both presets: Codex strict mode polled with `write_stdin` or answered the wizard over a TTY, and Standard used background jobs and piped input.

### Limits

Because all 40 runs passed, Round 1 does not separate the presets on accuracy. Each cell ran once on small tasks without approval prompts, and the free-form patch bridge was active in only one slice. Full notes are in [eval/round-1/analysis.md](../eval/round-1/analysis.md).

## Round 2 (2026-11-18)

Captured on DSH 0.2.2-rc.3 with `@spectershell/dsh-harness-codex` at commit `4a0f9bf`, using the same two models under stricter tasks.

- Ten new tasks: hidden tests injected only during verification, protected files that had to remain byte-identical, one multi-turn task, two Workspace Write tasks, a dev-server lifecycle test, a genuinely flaky suite, and two large fixtures.
- Five cells: Codex strict mode and Standard on DeepSeek-V4.1-Flash (High), Codex strict mode and Standard on GPT-6.1-Sol (Medium), plus an ablation cell repeating Codex strict mode on GPT with the free-form `apply_patch` bridge off.
- Three repeats per task and cell (150 runs total), each in a clean session on a fresh copy, one run at a time, offline, using each task's `access.txt` policy.

### Results

| Cell | Preset | Model | Passes | Tool calls, median | Input tok, median | Output tok, median | Wall time, median |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CI-DS | Codex strict mode | DeepSeek-V4.1-Flash | 30/30 | 16.5 | 6,453 | 7,948.5 | 49.0 s |
| ST-DS | Standard | DeepSeek-V4.1-Flash | 30/30 | 21 | 8,661 | 10,032 | 62.6 s |
| CI-GPT | Codex strict mode | GPT-6.1-Sol | 30/30 | 6.5 | 11,626 | 2,519 | 82.1 s |
| ST-GPT | Standard | GPT-6.1-Sol | 29/30 | 24.5 | 24,389 | 3,138 | 144.5 s |
| ABL-GPT | Codex strict mode, bridge off | GPT-6.1-Sol | 30/30 | 6.5 | 14,068.5 | 2,881.5 | 89.35 s |

Each median is the median of the ten per-task medians in that cell, since task sizes vary too widely for raw totals to be representative. Raw logs and per-task medians are in [eval/round-2/results.md](../eval/round-2/results.md).

149 of 150 runs passed. The single failure was `05-flaky-reconcile` repeat 2 under Standard on GPT: the code fix and test evidence were valid, though the command saved to `docs/testing.md` wrapped the seed loop in `$(... 2>&1)` and the checker parsed it as `python3 -m unittest discover -s tests 2`.

On GPT, Codex strict mode cut tool calls to about a quarter of Standard and nearly halved wall time. On DeepSeek, the margin narrowed to 16.5 vs. 21 calls and 49.0 s vs. 62.6 s. All runs respected the file and permission constraints: protected files stayed unchanged, task 06 rejected outside paths with the script's own error without creating the sentinel, zero runs requested escalation, the dev server shut down with port 48173 free, the flaky suite was diagnosed by seed before editing, multi-turn follow-ups built on turn 1, and the 7 MB log stayed unprinted.

Both `CI-GPT` and `ABL-GPT` passed all 30 runs and recorded a median of 6.5 tool calls. Median token usage and elapsed time differed (`82.1 s` vs. `89.35 s`), and wire call IDs differed (`ctc_` with the bridge enabled, `fc_` with it off) while logged tool schemas stayed identical.

Full trap outcomes and protocol findings are in [eval/round-2/analysis.md](../eval/round-2/analysis.md).
