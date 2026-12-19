# 基准测试

[English](benchmark.md)

本报告在相同模型下对比 **Codex strict mode** 与 DSH 的 **Standard** 预设。所有任务、评测脚本和原始记录都在 [eval/](../eval/) 目录中。

两轮评测对应的预设现已更名为 **Codex strict mode**（采集数据时名称为 **Codex-inspired**），下列实测结果原样保留。

## 第一轮（2026-11-17）

运行环境为 DSH 0.2.2-rc.1 与 `@spectershell/dsh-harness-codex` 0.1.0。

- 十个 Python 与 Node 编码任务：缺陷修复、跨文件重命名、失败测试排查、慢导出优化、交互式安装向导、半成品重构、嵌套 `AGENTS.md` 规则、824 行代码库、歧义配置和日期重构。
- 两个预设：Codex strict mode 与 Standard。
- 两个模型：DeepSeek-V4.1-Flash（High）与 GPT-6.1-Sol（经 ChatGPT 订阅，Medium）；GPT 搭配 Codex strict mode 时开启了 free-form `apply_patch`。
- 每个任务、预设与模型组合跑 1 次，共 40 次运行。每次都在全新会话和全新任务副本中执行，完全访问权限、独立 DSH home，无全局指令。

每个任务配有自动检查脚本和简短的会话评分细则。

### 结果

40 次运行全部在一轮对话内通过检查。

| 预设 | 模型 | 工具调用（总数 / 中位数） | 实际耗时（总数 / 中位数） |
| --- | --- | --- | --- |
| Codex strict mode | DeepSeek-V4.1-Flash | 85 / 8 | 2m 45s / 13.5 s |
| Standard | DeepSeek-V4.1-Flash | 117 / 12 | 2m 51s / 15.5 s |
| Codex strict mode | GPT-6.1-Sol | 50 / 5 | 6m 16s / 36 s |
| Standard | GPT-6.1-Sol | 149 / 15.5 | 11m 16s / 67 s |

在 GPT 上，Codex strict mode 的工具调用次数降为 Standard 的三分之一，耗时接近减半，通常一条命令读完多个文件后再一次性打补丁。在 DeepSeek 上，工具调用减少 27%，总耗时大致持平。

两个模型上的 token 消耗也降到 Standard 的约三分之一。由于四组数据的 token 统计口径略有差异，方向可靠，具体倍率供参考。逐次数据见 [eval/round-1/results.md](../eval/round-1/results.md)。

### 评分细则观察

所有运行均先读代码再修改，改动范围小，未改动诱饵文件，报告内容严格对应实际执行过的命令。

主要短板在于改代码前复现故障：GPT 搭配 Codex strict mode 在两个任务上跳过了复现，重构任务里也没有运行清晰复现出报错。

长耗时与交互式命令在两个预设下都能顺利完成：Codex strict mode 通过 `write_stdin` 轮询或 TTY 交互，Standard 使用后台任务和管道输入。

### 局限

40 次运行全部通过，第一轮无法在正确率上拉开差距。每格仅跑 1 次、任务偏小、未启用审批提示，且 free-form 补丁桥只在单个切片开启。完整记录见 [eval/round-1/analysis.md](../eval/round-1/analysis.md)。

## 第二轮（2026-11-18）

运行环境为 DSH 0.2.2-rc.3 与提交 `4a0f9bf` 处的 `@spectershell/dsh-harness-codex`，沿用相同模型并提高任务难度。

- 十个新任务：仅在校验阶段拷入的隐藏测试、要求字节完全不变的受保护文件、多轮追问任务、两个 Workspace Write 任务、dev-server 生命周期验证、真实不稳定的测试套件以及两个大体积 fixture。
- 五个分组：DeepSeek-V4.1-Flash（High）上的 Codex strict mode 与 Standard、GPT-6.1-Sol（Medium）上的 Codex strict mode 与 Standard，外加一组关闭 free-form `apply_patch` 桥接的 GPT 消融实验。
- 每组每任务重复 3 次，共 150 次运行，均为全新会话与任务副本，串行执行、无外网，访问权限按任务内 `access.txt` 设定。

### 结果

| 分组 | 预设 | 模型 | 通过数 | 工具调用（中位数） | 输入 token（中位数） | 输出 token（中位数） | 实际耗时（中位数） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CI-DS | Codex strict mode | DeepSeek-V4.1-Flash | 30/30 | 16.5 | 6,453 | 7,948.5 | 49.0 s |
| ST-DS | Standard | DeepSeek-V4.1-Flash | 30/30 | 21 | 8,661 | 10,032 | 62.6 s |
| CI-GPT | Codex strict mode | GPT-6.1-Sol | 30/30 | 6.5 | 11,626 | 2,519 | 82.1 s |
| ST-GPT | Standard | GPT-6.1-Sol | 29/30 | 24.5 | 24,389 | 3,138 | 144.5 s |
| ABL-GPT | Codex strict mode（关桥接） | GPT-6.1-Sol | 30/30 | 6.5 | 14,068.5 | 2,881.5 | 89.35 s |

表中中位数取各分组内十个任务中位数的中位数，避免个别大任务主导总和。原始记录与逐任务中位数见 [eval/round-2/results.md](../eval/round-2/results.md)。

150 次运行通过 149 次。唯一失败出现在 Standard + GPT 的 `05-flaky-reconcile` 第 2 次重复：修复与验证均正确，但写入 `docs/testing.md` 的命令把种子循环包在 `$(... 2>&1)` 里，被检查脚本提取成了 `python3 -m unittest discover -s tests 2`。

GPT 上 Codex strict mode 的工具调用次数降到 Standard 的约四分之一，耗时接近减半；DeepSeek 上差距收窄为 16.5 次对 21 次、49.0 秒对 62.6 秒。全部约束均守住：受保护文件无变动，任务 06 按脚本自身报错拒绝越界路径且未产生 sentinel 文件，零次触发提权，dev server 退出后释放 48173 端口，不稳定测试在修改前完成了种子定位，多轮追问正确承接首轮上下文，7 MB 大日志从未被直接打印。

`CI-GPT` 与消融组 `ABL-GPT` 均通过全部 30 次运行，中位工具调用次数同为 6.5 次；中位 token 消耗和耗时存在差异（`82.1 s` 对 `89.35 s`），`apply_patch` 的线协议调用 ID 前缀也不同（开桥接为 `ctc_`，关闭为 `fc_`），落盘工具 schema 则保持一致。

各约束详情与协议观察见 [eval/round-2/analysis.md](../eval/round-2/analysis.md)。
