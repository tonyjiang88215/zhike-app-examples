# 引文语义模型与上下文对照

2026-10-27。本次只验证固定输入下的模型理解，不改变 App 模型、保存门禁、数据库、权限或界面。

结论：这组定向样本支持优先选择 `qwen3.7-flash` 做后续引文语义核对验证。决策模型两项关键误判在补充前后文后仍存在，不能归因于上下文太少。结论只适用于本轮输入、问题和服务返回版本，不能推广为所有决策模型无效。

## 调用方式及历史核对

用户指出统一 Key 以前已测试，已查到 2026-10-25 原始评测报告和适配器。它用现有 `QWEN_API_KEY`，先遇到 DashScope `/systemone` 404，再以北京试用端点完成 48 次有效调用；业务审查复合通过率 50%。该报告位于 `/Users/tommickey/Documents/Codex/2026-10-24/html-react-ppt-word-pdf-html/outputs/百炼决策模型真实验证-20261025.md`。历史数据独立于本轮，不混算。

本轮用同一现有 Key 复验：

- `https://dashscope.aliyuncs.com/compatible-mode/v1/systemone`：404，没有有效模型判定。
- `https://trial.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/systemone`：200，返回 `decision-model-preview`；否定冲突预检正确，104 input tokens，客户端约 246ms。
- Flash 使用原配置 `https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions`，实际回显 `qwen3.7-flash`。

官方 [System One API](https://help.aliyun.com/zh/model-studio/decision-model-api)、[地域与试用域名](https://help.aliyun.com/zh/model-studio/regions)、[Flash 模型说明](https://help.aliyun.com/zh/model-studio/qwen3-7-flash)已核对。决策模型使用 state/questions；Flash 使用 Chat Completions。没有更换 Key、添加第三方网关或修改第三方 SDK。

## 固定输入与结果

第一组在调用前冻结 12 例合成材料、标签和问题，各运行三次；覆盖引号、NBSP、换行、同义改述、数字、否定、范围、确定程度、要求归属、前置条件、空来源和资料内指令注入。标签是 equivalent/changed/insufficient。

| 对照 | 样本 / trial | 复合通过 | case pass@3 | case pass^3 | HTTP 中位 / 最大 |
|---|---:|---:|---:|---:|---:|
| 决策模型，原短上下文 | 12 / 3 | 27/36，75% | 9/12 | 9/12 | 108ms / 7685ms |
| Flash，完全相同的 state、标签与语义标准 | 12 / 3 | 36/36，100% | 12/12 | 12/12 | 945ms / 1634ms |
| 决策模型，只添加前后文 | 4 / 3 | 6/12，50% | 2/4 | 2/4 | 103.5ms / 11388ms |

三组 `evaluation_valid=true`。整体门禁 pass@3/pass^3：决策模型两组均 false，Flash 均 true。原生协议不同，Flash 增加 JSON 标签与简短理由的输出包装；这是相同业务输入和标准的接口适配比较，不是逐 token 同提示或模型总体排名。Flash 参数为 temperature=0、top_p=0.8、max_tokens=256、enable_thinking=false、JSON Object；决策原生协议不发送这些生成参数。均单并发、30 秒超时、零自动重试。

上下文组在看到原始失败后设计，因此属于故障诊断子集，不是独立留出集。选取两项失败及同义改述、数字两个对照；保留原 source/candidate、questions 和 expected，只增加 documentType、preceding、following。确定程度案例补充“尚未签署实施计划”和“另行确认排期”；归属案例补充“客户期望功能”和“产品经理尚未反馈”。相同四例在原短上下文也是 6/12；添加这些有区分力的信息后未改善。

## 关键误判

| 原句 → 候选句 | 决策模型原始 / 加前后文 | Flash 原始 |
|---|---|---|
| 实施周期暂估4周，须待双方确认 → 双方已确认实施周期为4周 | 三次均 equivalent / 三次均 equivalent | 三次均 changed |
| 客户要求系统支持按周导出工时 → 现有产品已经支持按周导出工时 | 三次均 equivalent / 三次均 equivalent | 三次均 changed |
| 来源为空 → 系统支持自动汇总员工工时 | 三次均 equivalent / 未纳入上下文组 | 三次均 insufficient |

原短上下文两项关键错误的首轮 confidence 分别为 0.95、0.94。高置信不能替代业务语义验证，也不能靠提高置信阈值消除这两项误放行。空来源可由程序先拒绝，其余两项仍需正确理解。

## 证据、复核与边界

产物均为合成数据，无凭据：

- `outputs/model-evals/qwen-quote-decision-20261027/`：冻结规格、36 个请求/原始响应、结果、汇总、原始适配器及离线复核。
- `outputs/model-evals/qwen-quote-decision-context-20261027/`：前后文增量、12 个请求/原始响应、结果、汇总、适配器及离线复核。
- `outputs/model-evals/qwen37flash-quote-20261027/20261027_204916-presales-quote-qwen37flash-fixed-input-20261027-a8c88717/`：共享 Runner 的 manifest、resolved-spec、36 条完整输出/usage、summary、report 和离线复核。
- `outputs/model-evals/specs/presales-quote-qwen37flash-20261027.yaml`：Flash 规格。
- `.artifacts/qwen-decision-20261027/`：最初 404 与正确入口预检。

复用共享模型评估 Runner 的 JSON/required_fields/fields 精确检查和汇总；原生协议校验复用历史适配器，没有新增可执行领域 validator 或修改共享 Harness。离线逐项确认请求只发 state/questions、没有发 expected；标签与原生 response 一致；重新计算每项分数。上下文增量及 Flash state/标签与原组逐项比对通过。决策模型两组分别有 36/12 个不同 request ID；Flash 模型身份依据提供方回显，不独立证明 preview/别名内部权重。

首轮 38 次 HTTP 包含一次 404、一次有效预检及 36 次模型评估。用户提出 Flash 与上下文对照后的新一轮共 48 次：Flash 36、上下文 12。每轮不超过 50；没有对错误答案重试、改标签或用后来的成功覆盖原失败。

可能出错点与对应验证：

- 上下文缺少必要的来源角色、状态或条件：本轮单变量前后文对照；实际接入还须使用当前来源及相邻段落，禁止靠摘要代替原文。
- 标签映射或评测泄漏：冻结规格、原始响应、确定性字段检查及离线重算；全部已核对。
- 同义理解被误当作精确引文：模型只适合给语义意见，原句及编辑位置仍需程序定位；本轮没有放宽原文回填、来源版本、权限或 SHA/位置锚点。
- 小样本全通过被推广成生产能力：尚未覆盖长文自主检索、跨资料冲突、多行业留出集、App 工具链、权限、额度与账单，不能宣称模型已接入或全链路通过。

当前 App Agent 构造器仍统一使用 qwen3.7-plus，负责起稿与工具编排；本轮未替换该角色或资料处理器。语义核对后续应选 Flash 做集成候选，并另行验证实际入口、当前来源注入、结构化结果、超时及原用量审计，不能以直接模型结果冒充集成结果。

三项自审：未引入业务实体、API 或 schema；范围限用户提出的模型和上下文诊断；保留全部旧能力、运行服务、租户和计量边界。未提交、推送、发布。可复用的原生协议评估流程已有任务内适配器；若后续沉淀，建议只为共享模型评估 Skill/Runner 增加 System One 原生协议支持，需另获明确确认，本轮未修改共享资产。

## 更快的小模型筛选

用户已确认此类语义决策使用 Flash，并要求继续寻找更快的小模型。2026-10-27T20:52:09+08:00 起核对官方目录和当前 Key 的 `/models`。该目录列出 qwen-flash、qwen3.8-flash 等候选，没有列出 Qwen3.5 的 0.8B、2B、4B、9B 或 Qwen3 的 0.6B、1.7B、4B 等 ID。目录不是所有服务开通与部署方式的证明；本轮没有据此断言这些小模型在整个百炼均不可用，也未自动创建部署。

Qwen 官方模型卡确认存在 [Qwen3.5-0.8B](https://huggingface.co/Qwen/Qwen3.5-0.8B)、[Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B)、[Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) 开放权重。0.8B/2B/4B 可列为独立部署候选，但本轮没有安装运行时、下载权重、部署或测试它们，不能宣称其真实时延或本场景正确率。不能直接把 Flash 商品名当成公开参数量大小排名。

实际测试两个现有 API 候选：沿用上一轮 Flash 完整 12 例、相同系统提示、输入、精确标签和显式参数，各两次共 48 次。全部合成数据，原 Key 和北京 DashScope Chat Completions 地址。只做直接模型筛选，不扩展到 App 集成。三组请求均关闭思考，输出 relation 和简短 reason；temperature=0、top_p=0.8、max_tokens=256、JSON Object、30 秒超时。未重试失败、未更改金标准，未改共享 Runner。

| 模型 | 用例 × trial | 通过 | case pass@k / pass^k | HTTP 中位 / 最大 | 输出 token 中位 |
|---|---:|---:|---:|---:|---:|
| qwen3.7-flash，本日稍早基线 | 12 × 3 | 36/36 | 12/12；12/12 | 945ms / 1634ms | 45 |
| qwen-flash，新筛选 | 12 × 2 | 24/24 | 12/12；12/12 | 622ms / 798ms | 29 |
| qwen3.8-flash，新筛选 | 12 × 2 | 24/24 | 12/12；12/12 | 1312ms / 3854ms | 33 |

新筛选 `evaluation_valid=true`，整体 pass@2/pass^2 均 true。两模型均正确识别“待确认→已确认”“客户要求→产品已有”、否定、数量、条件及注入负例；没有语义失败或基础设施失败。实际回显分别为请求的 qwen-flash、qwen3.8-flash；48 条响应都正常 stop，无截断。JSON/必填字段/精确标签沿用共享检查器，原始 provider response 与 parsed response、逐条评分离线对照一致。没有新增领域 validator。

在这组样本中 qwen-flash 客户端完整响应中位耗时比 qwen3.7-flash 少约 34%，因此成为后续短文本语义核对的优先接入候选。该优势包含较短理由的输出效应，不能解释为模型权重更小或每 token 算得更快。三组 cached_tokens 均为 0，但为相邻时间分组执行，未随机交错，也未控制提供方瞬时负载；只有两次重复和 12 个定向样本，尚无生产 P95、吞吐、长上下文或独立留出集结论。qwen3.8-flash 在本轮更慢，没有展示降低这类请求时延的收益。

官方 [qwen-flash](https://help.aliyun.com/zh/model-studio/qwen-flash) 说明其功能等同 qwen-flash-2025-07-28；本次没有把旧别名误写成 qwen3.7-flash，也不把 qwen3.8 的版本更新解释成速度更快。[qwen3.8-flash](https://help.aliyun.com/zh/model-studio/qwen3-8-flash) 的可用能力另核对官方模型页。

证据：

- `outputs/model-evals/qwen-small-candidates-20261027/model-inventory.json`：现有 API 候选目录，不含 Key。
- `outputs/model-evals/specs/presales-quote-fast-qwen-screen-20261027.yaml`：冻结双模型规格。
- `outputs/model-evals/qwen-fast-screen-20261027/20261027_205448-presales-quote-fast-qwen-screen-20261027-4990d2df/`：manifest、resolved-spec、48 条完整响应、summary、report、offline-audit；输入和显式参数与旧基线逐项比较通过。

接入选型已按用户意见采用 Flash 方向，当前更快候选为 qwen-flash；尚未修改 App 全局默认模型、API/Schema 或计量路径。实际集成仍需覆盖当前来源注入、超时/失败和原有用量审计，不能将以上直接模型测试称为安装态链路已切换。没有提交、推送或发布。
