# 配置

[English](configuration.md)

本包在 [cordis.patch.yml](../cordis.patch.yml) 中声明了四行 `@deepseek-ai/dsh-agent-preset`，行 id 依次为 `preset-codex-inspired`、`preset-codex-extended`、`preset-codex-ptc` 和 `preset-codex-creator`。预设 `plugins` 列表里的每一行都可以单独覆盖。

## 修改某一行

最直接的方式是使用 DSH Web 界面里的预设编辑器，保存后会直接写入 profile 的 `cordis.patch.yml`。

也可以手写覆盖补丁。针对预设行的覆盖会替换整段 `config`，因此需要从本包的 `cordis.patch.yml` 复制完整预设块，按需改动后放进 profile 补丁：

```yaml
# ~/.dsh/profiles/web/cordis.patch.yml
- id: preset-codex-extended
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    id: codex
    name: Codex mode
    order: 5
    plugins:
      # 复制本包的完整列表并按需修改
```

补丁行 id 与预设 id 的对应关系为：`preset-codex-inspired` 对应 `codex-strict`，`preset-codex-extended` 对应 `codex`，`preset-codex-ptc` 对应 `codex-ptc`，`preset-codex-creator` 对应 `codex-creator`。

修改 `cordis.patch.yml` 后需要重启 DSH，已打开的会话仍沿用旧预设。

如果想在不改 profile 的前提下测试覆盖，可在启动时传入 `--patch`：`dsh --profile web --patch ./my-override.yml`。

## 预设

| 预设 ID | 显示名称 | 组成 |
| --- | --- | --- |
| `codex` | Codex mode | Codex 工具、`skill`、子 Agent 工具，以及所有不冲突的宿主工具。 |
| `codex-strict` | Codex strict mode | 五个 Codex 工具、`skill` 和子 Agent 工具，其余宿主工具隐藏。 |
| `codex-ptc` | Codex PTC | 通过 `run_code` 调用 Codex 工具和子 Agent 工具。 |
| `codex-creator` | Codex Creator | Codex mode 的工具集，加上 Cordis 查询、插件管理和插件市场工具。 |

Codex PTC 在 `persona` 上设置了 `complete: false` 和 `suppressHarnessContext: true`，让 PTC 传输说明和工具 SDK 排在 Codex 提示词之后，同时隐藏 DSH 自开发运行时上下文；由于 PTC 只接受直接调用 `run_code`，`freeform-patch` 保持关闭。Codex Creator 在 `persona` 上设置 `suppressHarnessContext: false`，并在 profile 提供插件上下文时启用插件管理与插件市场工具。

## 设置

宿主入口 `@spectershell/dsh-harness-codex` 在「插件」详情页与 DSH 设置页注册了实时设置表单。保存后直接写入 profile，并在下一次请求、下一步或下一次工具同步时生效，无需重启。

在未挂载宿主入口的环境中（如 headless profile），回退使用 [cordis.patch.yml](../cordis.patch.yml) 中的行配置。

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| 自由格式 apply_patch | 关闭 | 对匹配的请求以 OpenAI Responses 语法工具发送 `apply_patch`，见 [freeform.zh-Hans.md](freeform.zh-Hans.md)。 |
| 跟随 Codex 模型目录 | 关闭 | 开启自由格式 `apply_patch` 后，按前缀匹配 `prompts/codex/models.json` 中收录的全部模型。 |
| 服务商与模型规则 | 空 | 界面提供服务商/模型下拉框与通配符输入框，底层按每行一条存储（`provider:model`、`provider:` 或 `:model`，`*` 为通配符），追加在行配置规则之后。 |
| 保留可见的工具 | 空 | 用逗号或空格分隔的工具名，追加到 `surface` 行的 `allow` 列表。 |
| 项目指令预算 | 32768 | 项目指令文件的 UTF-8 字节预算，范围 1024 到 262144，覆盖 `project-instructions.maxBytes`。 |

开关自由格式补丁会实时更新适配器状态。所有使用该预设的会话（包括已打开的会话）共享这些设置。

## 行清单

| 行 | 插件 | 说明 |
| --- | --- | --- |
| `persona` | `@spectershell/dsh-harness-codex/persona` | 按当前模型选择系统提示词。`complete: false` 保留继承的提示词段落；`suppressHarnessContext` 控制是否剥离 `harness:source` 与 `app:web-surface` 上下文。 |
| `time-context` | `@deepseek-ai/dsh-time-context` | 四个预设共用的当前时间上下文。 |
| `agent-instructions` | `@deepseek-ai/dsh-agent-instructions` | 加载用户级指令文件。 |
| `project-instructions` | `@spectershell/dsh-harness-codex/instructions` | 按 Codex 优先级和 32 KiB 预算加载项目 `AGENTS.md` / `AGENTS.override.md`。 |
| `exec` | `@spectershell/dsh-harness-codex/exec` | 提供 `exec_command` 和 `write_stdin`，支持 POSIX（bash）与 Windows（PowerShell + `node-pty`/ConPTY）。 |
| `patch` | `@spectershell/dsh-harness-codex/patch` | `apply_patch`，移植自 Codex 解析器和文本更新器，保留 BOM、各行行尾及匹配上下文。 |
| `freeform-patch` | `@spectershell/dsh-harness-codex/freeform` | Free-form `apply_patch` 协议桥接，默认关闭，见 [freeform.zh-Hans.md](freeform.zh-Hans.md)。 |
| `update-plan` | `@spectershell/dsh-harness-codex/plan` | `update_plan`，无配置项。 |
| `view-image` | `@spectershell/dsh-harness-codex/image` | `view_image`，要求模型支持视觉输入。 |
| `surface` | `@spectershell/dsh-harness-codex/surface` | 通过 `ctx.tools.names().restrictable` 过滤宿主工具。 |
| `skill-filesystem` | `@deepseek-ai/dsh-skill-filesystem` | 将本包 `skills/` 注册为技能根目录，用于 Codex mode、Codex strict mode 和 Codex Creator。 |
| `tool-skill` | `@deepseek-ai/dsh-tool-skill` | 暴露 `skill` 加载器，用于 Codex mode、Codex strict mode 和 Codex Creator。 |
| `tool-cordis` | `@deepseek-ai/dsh-tool-cordis` | 暴露 `cordis_inspect_list` 和 `cordis_inspect_query`，仅 Codex Creator。 |
| `tool-plugin-manager` | `@deepseek-ai/dsh-plugin-manager/tools` | 插件管理工具，仅 Codex Creator；需要 `profileContext`。 |
| `tool-plugin-market` | `@deepseek-ai/dsh-plugin-market/tools` | 插件市场工具，仅 Codex Creator；需要 `profileContext`。 |
| `tool-subagent-control` | `@deepseek-ai/dsh-tool-subagent-control` | 子 Agent 控制与消息工具（`list_agents`、`send_message`、`wait_agent`），四个预设均有挂载。 |
| `tool-subagent` | `@deepseek-ai/dsh-tool-subagent` | 派生子 Agent（`subagent`、`list_subagent_models`），四个预设均有挂载。 |
| `tool-subagent-fork` | `@deepseek-ai/dsh-tool-subagent` | 分叉子 Agent（`subagent_fork`），四个预设均有挂载。 |
| `compaction` | `cordis:group` | Codex 风格本地压缩（`@spectershell/dsh-harness-codex/compaction`）与 `/compact`，隔离 `compaction`，四个预设均有挂载。 |
| `tool-registry-ptc` | `@deepseek-ai/dsh-tool-registry-ptc` | 将全部工具收口到 `run_code`，仅 Codex PTC。 |

### surface

在 **Codex strict mode**（`codex-strict`）下，`surface` 会隐藏 `allow` 列表之外的所有可受限宿主工具：

```yaml
- id: surface
  name: '@spectershell/dsh-harness-codex/surface'
  config:
    allow: [exec_command, write_stdin, apply_patch, update_plan, view_image, skill, web_search]
```

五个 Codex 工具和 `skill` 需要留在 `allow` 里。如果 profile 里存在同名工具，预设自己注册的版本优先。

**Codex mode**（`codex`）、**Codex PTC**（`codex-ptc`）和 **Codex Creator**（`codex-creator`）使用 `deny` 列表，仅隐藏与 Codex 工具重复的内置工具：

```yaml
- id: surface
  name: '@spectershell/dsh-harness-codex/surface'
  config:
    deny: [read, write, edit, glob, grep, read_image, bash, pwsh, todo_write]
    allow: [exec_command, write_stdin, apply_patch, update_plan, view_image]
```

`deny` 列表以外的宿主工具和第三方插件工具正常保留，`allow` 保护五个 Codex 工具不被遮挡。

### project-instructions

项目指令遵循 Codex 规则：同一目录下 `AGENTS.override.md` 优先于 `AGENTS.md`，其后检查 `fallbackFilenames`。从项目根目录一路读到当前工作目录，受字节预算限制：

```yaml
- id: project-instructions
  name: '@spectershell/dsh-harness-codex/instructions'
  config:
    maxBytes: 32768
    projectRootMarkers: [.git]
    fallbackFilenames: []
```

## 沙箱与审批

命令受会话的 DSH 沙箱策略约束。遇到拦截时，模型可以带 `sandbox_permissions: "require_escalated"` 和 `justification` 重试，由用户确认后在沙箱外执行单次命令。

## Windows

Windows 下 `exec_command` 和 `write_stdin` 同样可用：命令通过 PowerShell 执行，`tty: true` 会话走 `node-pty`/ConPTY，非 TTY 调用走标准管道。与 Codex 一致，Windows 将首次 `yield_time_ms` 下限设为 10,000 ms。
