# Free-form patches

[简体中文](freeform.zh-Hans.md)

Codex exposes `apply_patch` to GPT models as a custom tool constrained by a Lark grammar, so the model emits raw patch text directly. DSH natively sends JSON function tools, so this preset's `apply_patch` defaults to accepting the patch inside a JSON string field named `input`.

The `freeform-patch` row enables Codex's Lark-grammar format for providers and models matched by its rules on any OpenAI Responses API route.

## Settings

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

Each rule can specify `provider`, `model`, or both. An omitted field matches any value, and `*` acts as a wildcard glob.

When `enabled: true`, setting `codexCatalog: true` matches every model listed in `prompts/codex/models.json` using Codex's longest-prefix lookup (so `openai/gpt-6.1-sol` matches `gpt-6.1-sol`).

See [configuration.md](configuration.md) for changing rows or editing the live settings form.

### ChatGPT subscription

[dsh-codex-subscription](https://www.npmjs.com/package/dsh-codex-subscription) registers the `openai-codex` provider:

```yaml
rules:
  - provider: openai-codex
```

### OpenRouter

Configure your OpenRouter route with `api: openai-responses` and `baseURL: https://openrouter.ai/api/v1`, then match the models you want:

```yaml
rules:
  - provider: openrouter
    model: openai/gpt-*
```

Test a single model first, since some gateways reject custom grammar tools.

### Other Responses endpoints

Some providers document Responses API setup for Codex directly (for example, the [z.ai guide](https://docs.z.ai/devpack/tool/codex)). Add the route with `api: openai-responses` and match it explicitly:

```yaml
rules:
  - provider: zai
    model: glm-5.3
```

`codexCatalog` covers only model slugs present in `prompts/codex/models.json`, so unlisted models need explicit rules.

## How it works

Session history is unchanged: DSH continues to persist every `apply_patch` call as `{"input": "<patch>"}`. The bridge translates only the wire request sent to the provider and the response coming back, so a session can switch freely between GPT and other models at any turn.

Translation activates only for requests from agents using this preset whose rule matches and whose route uses a Responses API (`openai-responses`, `openai-codex-responses`, or `azure-openai-responses`). Other presets stay untouched.

If a model wraps the patch in JSON despite the grammar, the bridge unwraps it before storing the call.

## Caveats

Because DSH does not yet expose a public custom-tool schema API, the bridge patches two methods on DSH's internal pi-ai adapter (verified against `@deepseek-ai/dsh-llm-pi-ai` in DSH `0.3.0-rc.4`, `0.4.0-alpha.3`, and `0.4.0-rc.1`). If a future DSH release changes those methods, the bridge logs a warning and falls back to the standard JSON function tool.

The ChatGPT subscription route is verified interactively; the Azure Responses route has not been tested live.

While a model streams a JSON-wrapped patch, the streaming preview may briefly show the wrapper before the stored call is normalized.

## Disabling

Turn off the Free-form `apply_patch` toggle in settings, set `enabled: false`, or remove the row. Once no active preset uses the bridge, the adapter returns to its original methods.
