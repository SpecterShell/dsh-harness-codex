# Free-form 补丁

[English](freeform.md)

Codex 向 GPT 模型暴露的 `apply_patch` 是带 Lark 语法约束的自定义工具，模型直接输出原始补丁文本。DSH 原生只发 JSON 函数工具，因此本预设默认把补丁放在名为 `input` 的 JSON 字符串字段里。

`freeform-patch` 行可以在任意 OpenAI Responses API 路由上，对规则命中的服务商和模型启用 Codex 的 Lark 语法格式。

## 设置

```yaml
- id: freeform-patch
  name: '@spectershell/dsh-harness-codex/freeform'
  config:
    enabled: false
    rules:
      - provider: openrouter
        model: openai/gpt-*
      - provider: openai-codex
      - model: gpt-6*
    codexCatalog: false
```

每条规则可指定 `provider`、`model` 或两者。省略字段表示匹配任意值，`*` 作为通配符。

在 `enabled: true` 的前提下，`codexCatalog: true` 会对 `prompts/codex/models.json` 中的全部模型启用桥接，并沿用 Codex 的最长前缀匹配（例如 `openai/gpt-6.1-sol` 命中 `gpt-6.1-sol`）。

修改行配置或使用实时设置表单的步骤见 [configuration.zh-Hans.md](configuration.zh-Hans.md)。

### ChatGPT 订阅

[dsh-codex-subscription](https://www.npmjs.com/package/dsh-codex-subscription) 注册的服务商名为 `openai-codex`：

```yaml
rules:
  - provider: openai-codex
```

### OpenRouter

先将 OpenRouter 路由设为 `api: openai-responses` 与 `baseURL: https://openrouter.ai/api/v1`，再匹配目标模型：

```yaml
rules:
  - provider: openrouter
    model: openai/gpt-*
```

建议先拿单个模型验证，部分网关会拒绝自定义语法工具。

### 其他 Responses 端点

部分服务商直接提供了 Codex 接入指南（例如 [z.ai 文档](https://docs.z.ai/devpack/tool/codex)）。按 `api: openai-responses` 添加路由后显式匹配即可：

```yaml
rules:
  - provider: zai
    model: glm-5.3
```

`codexCatalog` 仅覆盖 `prompts/codex/models.json` 中收录的模型名，未收录的模型需要手写规则。

## 工作原理

会话历史保持统一：DSH 照常把每次 `apply_patch` 调用存为 `{"input": "<patch>"}`。桥接只转换发往服务商的请求和收到的响应，因此同一会话可随时在 GPT 与其他模型之间切换。

只有同时满足「来自本预设的 Agent」「命中规则」「路由使用 Responses API（`openai-responses`、`openai-codex-responses` 或 `azure-openai-responses`）」三个条件的请求会被转换，其他预设不受影响。

如果模型绕开语法约束仍用 JSON 包装了补丁，入库前会自动解包。

## 注意事项

DSH 目前尚未提供公开的自定义工具 Schema 接口，桥接通过修改 DSH 内部 pi-ai 适配器的两个方法实现（已在 DSH `0.3.0-rc.4`、`0.4.0-alpha.3` 与 `0.4.0-rc.1` 的 `@deepseek-ai/dsh-llm-pi-ai` 上验证）。若后续 DSH 版本改动了这两个方法，桥接会打印告警并回退为普通 JSON 函数工具。

ChatGPT 订阅路由已经实测通过，Azure Responses 路由尚未实测。

模型流式输出带 JSON 包装的补丁时，流式预览可能短暂出现外层包装，持久化记录不受影响。

## 关闭

在设置页关闭自由格式 `apply_patch` 开关，或在配置中设 `enabled: false`、移除该行。没有预设启用桥接后，适配器会立即恢复原状。
