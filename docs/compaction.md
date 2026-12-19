# Compaction

[简体中文](compaction.zh-Hans.md)

Long sessions need compaction to stay inside the model's context window. This preset replaces DSH's default engine with a local Codex-style engine: the compacted context carries the newest original user messages that fit in a fixed budget, followed by a single summary message.

![Compaction](figures/compaction.svg)

In the diagram above, five user messages (U1 to U5) and three assistant steps (A1 to A3 with tool results R1 to R3) compact down to the leading system and developer messages, the user messages that fit the budget, and one summary. The assistant steps and tool results are dropped.

## How it works

Automatic compaction runs before a step once estimated context reaches 90% of the model's window. You can also run `/compact` at any time.

The engine asks the model to summarize the compactable range using Codex's compaction prompt, then rebuilds the active surface:

1. Leading system and developer messages stay in place.
2. The newest original user messages fitting within 20,000 tokens are kept in chronological order. Text counts as UTF-8 bytes divided by four; a message crossing the boundary keeps its head and tail with a `…N tokens truncated…` marker.
3. One summary message, prefixed with Codex's summary prefix, is appended after the kept user messages.

Tool results, assistant steps, and earlier summaries inside the compacted range are dropped so only the latest summary remains. Token counts are estimates because DSH's token meter measures whole messages.

## Failure behavior

If automatic compaction would fail to shrink the context, it is skipped until new content arrives. A failed or cancelled summary leaves the context unchanged, and a failed session save reports its error without recording a false completion. Manual `/compact` always runs.

Original events stay in the session log. Compaction updates only the surface projected for future requests, preserving every original message, summary, and replacement event in history.

## Settings

Compaction exposes no user settings; its 90% trigger ratio and 20,000-token user-message budget follow Codex's defaults. Cloud compaction for ChatGPT subscriptions belongs to provider plugins and stays outside this package.
