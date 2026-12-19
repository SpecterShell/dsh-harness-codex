# 工具

[English](tools.md)

本预设包暴露五个 Codex 工具，名称、参数与输出约定沿用 Codex，并针对 DSH 的运行时与审批系统做了适配，面向 Codex 训练过的模型可以直接调用。Codex PTC 在 `run_code` 内访问它们，Codex Creator 还会附带 DSH 插件开发工具。

## exec_command

在新进程中执行 Shell 命令并返回输出。等待窗口结束时命令仍在运行的，返回会话 ID，进程继续在后台运行。

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `cmd` | string | 必填 | 要执行的 Shell 命令。 |
| `workdir` | string | 当前工作目录 | 命令的工作目录。 |
| `tty` | boolean | `false` | 设为 `true` 时分配 PTY（Windows 上走 `node-pty`/ConPTY）；省略或为 `false` 时使用标准管道。 |
| `yield_time_ms` | number | 10000 | 返回前的等待时间。POSIX 限制在 250 到 30000 ms，Windows 限制在 10000 到 30000 ms。 |
| `max_output_tokens` | number | 10000 | 输出 token 预算，超出的数值会被封顶。 |
| `sandbox_permissions` | string | `use_default` | 设为 `require_escalated` 时，经用户批准后在沙箱外重试。仅在部署启用了命令沙箱时出现。 |
| `justification` | string | 无 | 面向用户的一句话说明，配合 `require_escalated` 必填。 |

每次调用都启动独立进程：`cd`、环境变量导出和 Shell 函数不会带到下一次调用。输出按增量收集，同一会话的多次回复不会重复或丢字节，单进程上限 1 MiB。每次回复按 token 预算采用 Codex 的首尾截断格式。

### 示例

#### 快速命令

在等待窗口内结束的命令直接返回退出码和输出。

输入

```json
{
  "cmd": "git status --short"
}
```

输出

```text
Wall time: 0.1200 seconds
Process exited with code 0
Original token count: 3
Output:
 M src/app.ts
```

#### 命令仍在运行

超过等待窗口仍在运行的命令返回会话 ID，继续在后台运行。

输入

```json
{
  "cmd": "for i in 1 2 3; do echo tick $i; sleep 4; done",
  "yield_time_ms": 250
}
```

输出

```text
Wall time: 0.2500 seconds
Process running with session ID 15893
Original token count: 6
Output:
tick 1
```

进程退出后，下一次轮询返回 `Process exited with code N`，不再附带会话 ID。

### 特殊情况

- 每次调用进程隔离，`cd` 和导出变量不会泄漏到后续调用。
- 取消首次 `exec_command` 等待会终止进程；取消 `write_stdin` 轮询则会保留后台进程继续运行。

## write_stdin

轮询运行中的会话以读取新输出，或向 `tty: true` 启动的会话发送输入。

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `session_id` | number | 必填 | 运行中的 `exec_command` 返回的会话 ID。 |
| `chars` | string | 空 | 要写入会话的字节，传空字符串表示仅轮询。 |
| `yield_time_ms` | number | 250 | 返回前的等待时间。写入上限 30000 ms；空轮询限制在 5000 到 300000 ms。 |
| `max_output_tokens` | number | 10000 | 输出 token 预算。 |

会话归属于启动它的 Agent，其他 Agent 无法访问。非 TTY 会话关闭 stdin：写入普通文本会返回 `stdin is closed`，单独发送 `Ctrl-C`（`\u0003`）则会终止进程。已结束的会话保留最后一批输出供最后一次轮询，之后回收。单个 Agent 最多同时持有 64 个会话，超限时终止最早的会话；Agent 销毁或预设卸载时会清理所有残留会话。

回复格式与 `exec_command` 相同，仅包含自上次回复后产生的新输出。

### 示例

#### 轮询直到退出

用空 `chars` 轮询上面的会话，拿到剩余输出和退出码。

输入

```json
{
  "session_id": 15893,
  "chars": "",
  "yield_time_ms": 10000
}
```

输出

```text
Wall time: 8.0000 seconds
Process exited with code 0
Original token count: 12
Output:
tick 2
tick 3
```

#### 向 TTY 会话写入

以 `tty: true` 启动的会话可以接收输入。

输入

```json
{
  "session_id": 31020,
  "chars": "codex\n",
  "yield_time_ms": 5000
}
```

输出

```text
Wall time: 0.3500 seconds
Process exited with code 0
Original token count: 11
Output:
codex hello codex
```

### 特殊情况

- 不属于当前 Agent 或已被回收的会话 ID 会被拒绝。
- `chars` 整个值仅为 `Ctrl-C`（`\u0003`）时，直接终止非 TTY 会话。

## apply_patch

用 Codex 补丁格式创建、修改、移动和删除 UTF-8 文本文件：

```text
*** Begin Patch
*** Update File: src/app.ts
@@
-const old = true
+const old = false
*** End Patch
```

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `input` | string | 必填 | 补丁文本。 |
| `sandbox_permissions` | string | `use_default` | 设为 `require_escalated` 时，经用户批准后在沙箱外重试。仅在部署启用了文件写入沙箱时出现。 |
| `justification` | string | 无 | 面向用户的一句话说明，配合 `require_escalated` 必填。 |

支持 `*** Add File`、`*** Update File`、`*** Delete File` 和 `*** Move to:`。整份补丁先做完校验再开始落盘，校验不通过时不会改动任何文件。进入写入阶段后按顺序执行，遇到第一个失败即停止且不回滚，并在报告中列出已完成的操作：

```text
Success. Updated the following files:
A src/util.ts
M src/app.ts
```

部分失败时，报告依次列出已完成操作、失败操作及补丁行号，以及未执行的操作。

本包自带 Codex 补丁解析器与文本更新器的 TypeScript 移植，底层对接 DSH 文件系统服务与沙箱：保留 UTF-8 BOM，源文件各行保持原有行尾（CRLF、LF 或单独 CR），新增或替换行沿用文件首个行尾，模糊匹配命中的上下文保留文件原写法，拒绝空补丁，`*** End of File` 插入在文件真正的末尾行之后。开启 free-form 桥接后，匹配的 GPT 路由会收到 Codex 的 Lark 语法工具形式，详见 [freeform.zh-Hans.md](freeform.zh-Hans.md)。

## update_plan

替换会话在待办面板中展示的计划。

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `plan` | array | 必填 | 有序步骤列表，每项含 `step` 文本和 `status`（`pending`、`in_progress` 或 `completed`）。 |
| `explanation` | string | 无 | 可选的计划变更说明。 |

返回 `Plan updated`。计划写入 DSH 待办投影，因此在待办面板中可见，也会随会话重放保留。

### 示例

#### 更新计划

输入

```json
{
  "plan": [
    { "step": "检查失败的测试", "status": "completed" },
    { "step": "修复缺陷", "status": "in_progress" },
    { "step": "运行测试", "status": "pending" }
  ]
}
```

输出

```text
Plan updated
```

### 特殊情况

- 允许多个步骤同时处于 `in_progress`，与 Codex 的运行时处理一致。

## view_image

读取本地图片文件并附加到对话中，供支持视觉的模型查看。

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 必填 | 图片文件的本地路径。 |

支持 PNG、JPEG、WebP 和 GIF，受部署的大小与像素上限约束；不支持图片输入的模型会被拒绝。图片发生缩放时，回复会附带缩放比例，方便换算原图坐标。工具将图片作为附件返回，并附带如下文本：

```text
<path>/tmp/diagram.png</path>
<type>image</type>
<content>
image/png image, 96x96 px, 356 bytes
</content>
```

### 示例

#### 查看图片

输入

```json
{
  "path": "/tmp/workspace/diagram.png"
}
```

输出

```text
<path>/tmp/workspace/diagram.png</path>
<type>image</type>
<content>
image/png image, 96x96 px, 356 bytes
</content>
```

### 特殊情况

- 文件缺失、非图片内容或超出部署限制时，会返回具体拒绝原因。
