# 与 Codex 的差异

[English](differences.md)

本预设包跟随 [OpenAI Codex](https://github.com/openai/codex) 的 [fc20a543](https://github.com/openai/codex/tree/fc20a54317edd6c76c6c40687d05274c69691051) 提交。由于运行在 DeepSeek Harness 内部并复用 DSH 的 Agent 循环、沙箱和审批界面，部分细节存在刻意差异。

## exec_command 与 write_stdin

- 不暴露 `shell` 和 `login` 参数，因为 DSH 的 `ctx.shell` 统一负责选择 Shell（Windows 用 PowerShell，POSIX 用 bash）和启动参数。
- Windows 下 `tty: true` 会话走 `node-pty`/ConPTY，非 TTY 调用走标准管道，首次 `yield_time_ms` 下限为 10,000 ms（与 Codex 一致）。
- 不提供 `prefix_rule` 和 `with_additional_permissions`，因为 DSH 审批流没有对应选项。
- `require_escalated` 经用户批准后以 DSH 的 `danger-full-access` 模式运行单条命令，这是 DSH 中最接近无沙箱执行的模式。
- 非 TTY 会话中 stderr 排在 stdout 之后，因为 DSH 分别返回两个输出流。
- 输出 token 按 `ceil(bytes / 4)` 估算，与 Codex 一致，因为 DSH 计量器只统计整条消息。
- 会话归属启动它的 Agent，同一预设下的其他 Agent 无法访问。
- 在非 TTY 会话上通过 `write_stdin` 发送单独的 Ctrl-C（`\u0003`）会调用 DSH Shell 服务的终止接口，Codex 则发送 `SIGINT`。

## apply_patch

`apply_patch` 默认采用带 `input` 字段的 JSON 函数形式，可按服务商或模型开启 Codex 的 Lark 语法自由格式，见 [freeform.zh-Hans.md](freeform.zh-Hans.md)。

本包直接移植了 Codex 的补丁解析器和文本更新器，文件修改结果与 Codex 保持一致：保留 UTF-8 BOM 和逐行行尾，模糊匹配保留源文件拼写，拒绝空补丁，`*** End of File` 插入在真正末行之后。三处呈现差异如下：

- 返回 DSH 结构化提交对象并据此渲染文本：成功时打印 Codex 格式的 `Success. Updated the following files:` 块与 `A`/`M`/`D` 行（路径为解析后的路径）；部分失败时按序打印已完成、失败和未执行三段。
- DSH Web 界面将已应用的编辑渲染为差异卡片（走 free-form 桥接时附带标签），缺少 diff 元数据时回退显示纯文本结果。
- 沙箱和审批拒绝沿用 DSH 提示文案（文件系统拒绝以 `Patch rejected before any change (N problems): ...` 开头，用户拒绝提权时返回 `the user rejected writing this patch without the sandbox`）。

## update_plan 与 view_image

- `update_plan` 允许多个步骤同时处于 `in_progress`，与 Codex 运行时处理逻辑一致。
- `view_image` 只接受 `path`，DSH 没有对应 Codex 可选参数 `detail` 和 `environment_id` 的机制。

## 提示词

四个预设共用同一套系统提示词的选择规则：目录内的 GPT 模型拿对应的 Codex 提示词，目录外的 OpenAI 系列模型拿 Codex 兜底提示词，其他模型使用 [prompts/original.md](../prompts/original.md)。

`persona` 默认设置 `complete: true` 替换继承的提示词段落，并在 `codex`、`codex-strict` 和 `codex-ptc` 中剥离 DSH 自开发运行时上下文（`harness:source` 与 `app:web-surface`）。`codex-ptc` 设 `complete: false` 让 PTC 传输说明和工具 SDK 排在 Codex 提示词之后；`codex-creator` 设 `suppressHarnessContext: false` 以保留 DSH 插件开发上下文。

上游 Codex 提示词偶尔会提到托管网页搜索等 Codex 专有功能，DSH 中并无对应内置实现。

## Codex PTC

`codex-ptc` 将所有 Codex 工具与委派工具收口在 `run_code` 内。由于 PTC 传输层只接受直接调用 `run_code`，`freeform-patch` 保持关闭。

## 指令与上下文

- DSH 读取两个用户级指令根目录（`~/.dsh/AGENTS.md` 与共享 agents 目录），Codex 只读单一主目录并在那里优先查 `AGENTS.override.md`。
- 用户级与项目级指令作为两条独立的 system-reminder 消息注入，项目级消息以 `--- project-doc ---` 开头；Codex 会把它们合并进同一个 `# AGENTS.md instructions` 块。
- 项目指令不受工作区信任状态限制，且每一步开始前都会重新读取；Codex 会跳过未信任项目，仅在环境选择变化时重载。
- 两者对项目指令的默认上限均为 32 KiB（本预设可在设置中调整），DSH 还对用户级文件单独套用 32 KiB 限制。
- 字节预算落在多字节 UTF-8 字符中间时，本预设会整齐退回该字符之前，避免出现替换符。
- 本地压缩保留 20,000 token 内最新的原始用户消息并附一条摘要，替换旧摘要，同时原位保留开头的 system 与 developer 消息。
- 自动压缩在上下文达到 90% 的步骤边界触发，本轮用户输入排在摘要之后；无法缩小上下文的自动压缩会直接跳过，手动 `/compact` 始终执行。
- 工具面过滤遵循各预设配置：`codex-strict` 隐藏 `allow` 之外的全部可受限宿主工具，`codex`、`codex-creator` 和 `codex-ptc` 仅隐藏与 Codex 重复的内置工具。见 [configuration.zh-Hans.md](configuration.zh-Hans.md)。
