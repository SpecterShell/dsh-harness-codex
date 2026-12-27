# @spectershell/dsh-harness-codex

[![CI](https://github.com/SpecterShell/dsh-harness-codex/actions/workflows/ci.yml/badge.svg)](https://github.com/SpecterShell/dsh-harness-codex/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@spectershell/dsh-harness-codex)](https://www.npmjs.com/package/@spectershell/dsh-harness-codex)

[English](README.md)

面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 Agent 预设包，在 Linux、macOS 和 Windows 上复现 OpenAI Codex 的工作流。Agent 通过 Shell 读取和搜索代码，用 `apply_patch` 修改文件，每条命令都在独立进程里执行。工具沿用 Codex 的约定，并针对 DSH 的运行时和审批机制做了适配，方便 GPT 模型按熟悉的模式工作；其他模型共用同一套工具，并配有单独编写的提示词。

## 安装

```sh
dsh plugin --profile web add @spectershell/dsh-harness-codex
```

安装完成后重启 DSH，新建会话时即可选择 **Codex mode**、**Codex strict mode**、**Codex PTC** 和 **Codex Creator**。要求 DSH `>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-alpha.3 <0.5.0-0` 和 Node.js 24.9 及以上版本。

## 功能

### 预设

| 预设 | 说明 |
| --- | --- |
| **Codex mode** | Codex 工具集加上不冲突的宿主工具。<ul><li>隐藏与 Codex 重复的内置工具（`read`、`write`、`edit`、`glob`、`grep`、`read_image`、`bash`、`pwsh`、`todo_write`）</li><li>其他宿主工具和第三方插件工具正常保留</li><li>带有 `skill` 以及子 Agent 委派与消息工具</li></ul> |
| **Codex strict mode** | 默认仅暴露五个 Codex 工具、`skill` 和子 Agent 委派工具。<ul><li>五个 Codex 工具，外加加载内置技能的 `skill` 工具</li><li>隐藏 profile 中其他插件注册的工具（可在 `surfaceAllow` 中额外放行）</li><li>带有子 Agent 委派与消息工具</li></ul> |
| **Codex PTC** | 通过 `run_code` 调用同一套 Codex 工具。<ul><li>模型只能直接调用 `run_code`，其余 Codex 工具和子 Agent 工具（`subagent`、`subagent_fork`）在程序内调用</li><li>persona 设置 `complete: false`，让 PTC 传输说明和工具 SDK 排在提示词之后，同时继续隐藏 DSH 自开发运行时上下文</li><li>free-form 补丁桥保持关闭，因为 PTC 只允许直接调用 `run_code`</li></ul> |
| **Codex Creator** | 在 Codex mode 的工具集基础上加入 DSH 插件开发工具。<ul><li>增加 `cordis_inspect_list` 和 `cordis_inspect_query` 用于运行时检查</li><li>profile 提供插件上下文时启用插件管理和插件市场工具</li><li>保留 DSH 自开发运行时上下文（`suppressHarnessContext: false`）</li></ul> |

四个预设都会正常加载用户级和项目级的 `AGENTS.md`。

### 工具

| 工具 | 说明 |
| --- | --- |
| `exec_command` | 在独立进程中运行命令（POSIX 用 bash，Windows 用 PowerShell）。返回输出，命令未结束时返回会话 ID。 |
| `write_stdin` | 轮询运行中的会话输出，或向 TTY 会话（`tty: true`）发送输入。 |
| `apply_patch` | 按 Codex 补丁格式修改 UTF-8 文本文件。 |
| `update_plan` | 更新待办面板中展示的计划。 |
| `view_image` | 将本地图片作为附件传给支持视觉的模型。 |

参数细节与示例见 [docs/tools.zh-Hans.md](docs/tools.zh-Hans.md)。Codex mode、Codex strict mode 和 Codex Creator 还会暴露 `skill`。

### 技能

本包附带改编自 OpenAI Codex 的 `review-agent` 技能，按 Apache License 2.0 授权（见 [NOTICE](NOTICE)）。Codex mode、Codex strict mode 和 Codex Creator 通过 DSH 文件系统技能提供方挂载 [skills/](skills/) 目录，模型可在需要审阅代码时按需加载。Codex PTC 不挂载技能行，因为 PTC 只接受直接调用 `run_code`，在程序里读取的技能文本只会变成普通程序输出。Codex 自带的其他技能（生图、OpenAI 产品文档、TUI 状态栏）依赖 DSH 中不存在的运行时能力，因此未做移植；ChatGPT 订阅生图功能已由 `dsh-codex-subscription` 提供。

### 提示词

persona 会根据当前模型 ID 选择系统提示词。目录内的 GPT 模型直接读取 `prompts/codex/models.json` 中对应的 Codex 提示词，目录外的 OpenAI 系列模型使用 Codex 兜底提示词，其他模型使用 [prompts/original.md](prompts/original.md)。

| 文件 | 适用范围 |
| --- | --- |
| [prompts/original.md](prompts/original.md) | 所有非 OpenAI 模型 |
| [prompts/codex/prompt.md](prompts/codex/prompt.md) | 目录之外的 OpenAI 系列模型 |
| [prompts/codex/gpt-5.5.md](prompts/codex/gpt-5.5.md) | `gpt-5.5` |
| [prompts/codex/gpt-5.6-sol.md](prompts/codex/gpt-5.6-sol.md) | `gpt-5.6-sol`、`gpt-5.6-terra`、`gpt-5.6-luna`、`codex-auto-review`、`gpt-daybreak-blue-latest` |
| [prompts/codex/gpt-6-astra.md](prompts/codex/gpt-6-astra.md) | `gpt-6-astra`、`gpt-6.1-terra` |
| [prompts/codex/gpt-6-luna.md](prompts/codex/gpt-6-luna.md) | `gpt-6-luna` |
| [prompts/codex/gpt-6-sol.md](prompts/codex/gpt-6-sol.md) | `gpt-6-sol` |
| [prompts/codex/gpt-6.1-sol.md](prompts/codex/gpt-6.1-sol.md) | `gpt-6.1-sol` |
| [prompts/codex/gpt-6.2-sol.md](prompts/codex/gpt-6.2-sol.md) | `gpt-6.2-sol`、`gpt-6.2-astra` |
| [prompts/codex/gpt-6.3-astra.md](prompts/codex/gpt-6.3-astra.md) | `gpt-6.3-astra` |
| [prompts/codex/gpt-daybreak-red-latest.md](prompts/codex/gpt-daybreak-red-latest.md) | `gpt-daybreak-red-latest` |
| [prompts/codex/compact-prompt.md](prompts/codex/compact-prompt.md) | 上下文压缩提示词 |
| [prompts/codex/compact-summary-prefix.md](prompts/codex/compact-summary-prefix.md) | 压缩摘要前缀 |

目录文件从固定版本的 Codex 仓库提取，更新方式见 [CONTRIBUTING.md](CONTRIBUTING.md)。

### 指令文件

项目指令按 Codex 的查找顺序加载：同一目录下 `AGENTS.override.md` 优先于 `AGENTS.md`，从项目根目录向下读到工作目录，总计不超过 32 KiB（UTF-8 字节）。用户级指令继续由 DSH 加载，项目级文件会在每一步开始前重新读取。

### Free-form 补丁

Codex 向 GPT 模型提供带 Lark 语法约束的自定义工具形式 `apply_patch`。只要路由使用 OpenAI Responses API（包括 ChatGPT 订阅、OpenRouter 及其他兼容端点），本包都可以复现这种线协议格式。该功能默认关闭，详见 [docs/freeform.zh-Hans.md](docs/freeform.zh-Hans.md)。

### 上下文压缩

每个预设都用本地的 Codex 规则压缩引擎替换了 DSH 默认引擎。估算上下文接近模型窗口的 90% 时，历史会被整理为一段摘要加上 20,000 token 以内的最新原始用户消息。`/compact` 使用同一套逻辑。如果自动压缩无法缩小上下文体积会直接跳过，摘要失败时原上下文保持不变。

云端压缩属于服务商插件的职责（例如 [dsh-codex-subscription](https://github.com/WSL043/dsh-codex-subscription)），不包含在本包中。

## 设置

设置表单位于 DSH 设置页以及「插件」中本插件的详情页，涵盖 free-form 补丁规则、工具白名单和项目指令字节预算。保存后立即生效，无需重启。诊断用 JSON 接口挂载在 `/codex/settings.json`。各字段说明见 [docs/configuration.zh-Hans.md](docs/configuration.zh-Hans.md)。

## 文档

- [工具](docs/tools.zh-Hans.md)
- [配置](docs/configuration.zh-Hans.md)
- [Free-form 补丁](docs/freeform.zh-Hans.md)
- [上下文压缩](docs/compaction.zh-Hans.md)
- [与 Codex 的差异](docs/differences.zh-Hans.md)
- [基准测试](docs/benchmark.zh-Hans.md)
- [更新日志](CHANGELOG.md)

## 开发

```sh
pnpm install
pnpm build
pnpm test
```

运行测试需要本机安装 DSH（例如 `npm install -g @deepseek-ai/dsh@0.3.0-rc.5` 或 `@deepseek-ai/dsh@0.4.0-alpha.3`，或通过 `DSH_PACKAGE_ROOT` / `DSH_NATIVE_ANCHOR` 指向其他安装位置）。本地链接测试环境和评测说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[Apache-2.0](LICENSE)。随包附带的 Codex 内容归属见 [NOTICE](NOTICE)。
