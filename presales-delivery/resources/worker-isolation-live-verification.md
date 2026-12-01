# 无 CRM Worker 的本地真实联验

日期：2026-10-27。仅本机「企企智客体验营」，沿用已安装的 App revision14 / generation10 和已批准权限。账号保留用户批准的本地安装管理员与原销售角色；本轮没有新增权限或更新安装，没有提交、推送或发布共享环境。

## 修复结果

- Worker 的 Base 装配排除账号/工作空间开通 HTTP 入口及 Admin；原身份、角色、有效权限、商业服务与必需生命周期 pipeline 保留。Main 默认开通入口及 CRM 语义初始化失败门禁保持。
- 全量 CRM factory 改为仅显式 CRM profile 才导入。实际标准 Worker 启动日志中的 `platform` 清单无 `crm.*` / `savior.crm.*`；新增依赖图守卫，误带 CRM manifest 或声明依赖时直接拒绝。这里验证的是业务插件装配图，不把 Main 正常装配 CRM 描述为 Worker 装配 CRM。
- 新增 Base `20261027_0210_app_doc_queue`，仅为原两类任务修改系统默认队列，并注册现有 Scheduler deployment/binding。无 schema、表、列或 RLS 变化。保留 0207 的默认时限所有权标记，不修改自定义路由、商业合同、payload、旧 intent/dispatch。
- 真实负例发现资料 lease validator 抛出 `TaskExecutionLeaseLostError` 时原适配返回通用 500；先改测试使用真实异常复现，再映射为受控资料取消错误。实际签名错误返回 401、失效租约返回 403，均未产生新结果或模型用量。

## 实际执行方式与边界

使用仓库原 `savior-worker --worker-profile platform --queue platform.app-documents.v1 --name local-app-documents --concurrency 1`。本机 deployment 为 `app-documents-v1`，实例为 `local-app-documents-20261027`，诊断端口 18135。旧 Main 定向资料执行脚本在没有在途任务后停止。

为避免处理其他本地历史积压，通用 Scheduler 循环继续关闭。验证夹具只对 UI 产生的新信封调用原 Scheduler intake / dispatch；不加载 Main、不执行 task、不调用 `_runner.run`、不取消或伪造后端完成状态。两条任务均由常驻标准 Worker 从 PostgreSQL Procrastinate 队列自行领取，原统一执行包装负责身份、商业准入、租约、心跳和回执。不能据此声称通用调度循环也已完成常驻联验。

Worker 经原受信 HTTP 调用 Main 的资料/PDF owning 服务；身份与实时租约仍由 Main 重验，资料模型沿注册 AgentRunService 执行。Main 内的 CRM 功能为正常宿主能力，不进入该 Worker 的业务依赖图。

## 真实 App 闭环

| 动作 | 持久化证据 | 结果 |
|---|---|---|
| 在对话的“添加资料”上传模拟企业 MD | preparation `01M5Y7EZXY68AS8AJ0N9N1Q6XH`；backend `5205540` | task run 与 PG job 均 `succeeded`，执行约 3.27 秒 |
| 独立整理并自动采用 | 不可变整理结果，5 个程序解析段落 | 产品能力、否定边界保留；页面显示 5 份资料全部可使用 |
| 查看资料与重开 | App 已保存来源引用、原件及解析版本可回查 | 新资料未自动改稿；原稿仍关联原 4 份资料；重开未重复模型 |
| 原编辑器只改标题，保存第 5 版 | artifact `doc-10-0` | 前四版完全不变，正文呈现结构和业务文字相同，原 sourceIds 相同 |
| 原按钮保存并导出 PDF | document job `01M5Y7GNTJJDE9YP78RARMRAS7`；backend `5205541` | 同一 Worker 执行，task run / PG job 均 `succeeded`，约 6.55 秒 |
| 自动就绪、预览、下载 | App PDF index 绑定第 5 版 artifact、sourceHash 与 pdfHash | 正常打开 blob 预览入口，正常下载同一存储 bytes；文件检查 5 页 |

上传的是明确标注模拟、归属为我方产品的 MD；本轮没有扩大真实客户资料范围。整理过程中可以继续打开原方案并编辑，未占用主对话模型工作。新增资料未自动关联到旧稿，界面明确显示“当前稿未关联”。

首次 backend `5205539` 因 Main 运行配置与 Worker 声明配置中的签名值不同而失败，保留原失败事实。对齐本机声明配置与运行中的 Main 身份后，通过原“重试整理”产生新任务并成功；没有关闭签名校验或授予新权限。没有把首次失败说成一次成功。

## 身份、租约、计量

- 两类任务的请求人和执行人为原当前成员，tenant 与原 App 范围一致；lease owner 均为 `local-app-documents-20261027`，有执行起点、心跳和完成时间。
- 两个 intent 的商业准入均为 `accepted`，模式仍为 `tenant_required` / revision1；没有商业跳过原因。
- 资料真实 Qwen 调用只有 1 次 generation，`ai.model_usage` / `ai.background` 审计为 confirmed，责任成员已解析。真实模型 quota lease 为 background，有实际 token 与正常释放时间。
- 用量确认后的原 `billing.settle_credit_usage` 信封已持久化。因通用调度循环仍关闭，其状态为 pending_intake；本轮不声称已经完成积分结算，也不启动无关 Billing 队列。
- 错签名和失效租约的真实 HTTP 负例前后，模型用量、整理结果与 PDF 关联账本保持不变。中途撤权、跨成员/安装与文件版本变化边界继续由原资料自动化覆盖。

## PDF 实物核对

产物：`output/pdf/presales-worker-isolation-20261027/售前方案-第5版.pdf`。

SHA256：`6b1d51e28d8d76a7572a917d057357f4a4664997b3d1ba0f47bb4bb501be0b5c`。

下载文件与附件服务 bytes 一致；冻结 HTML 与实际第 5 版确定性编译完全一致；130 个文字单元无遗漏。提取只排除每页底部 40pt 的页码区，明确等价处理 PDF 字形 `⻆` / `角`。实际逐页检查 5 页，表格行、重复表头、流程 SVG 和列表可读；末页仍有较多留白，本轮未改排版或业务正文。PDF 路径不调用生成模型。

证据在同目录的 `verification.json`、`version-verification.json`、`worker-ledger-verification.json` 和 page-1..5.png；浏览器截图位于 `.artifacts/presales-delivery-app/worker-isolation-20261027/`。本地运行配置、原始日志与备份含环境信息，保留私有，不作为提交产物。

## 验证与可能出错点

- 自动化入口：`server/tests/scheduler/test_worker_runtime.py`、`test_app_document_queue_migration.py`、Base `test_workspace_semantic_pack_manifest.py`、Main 两条工作空间开通回归、`test_input_material_preparation.py`。实际 Base 图不再由探针替代；原 shared.default 拒绝仍保留。
- 最终组合 56 项全部通过（91.96 秒），Ruff 与 `git diff --check` 通过。较早组合有一次既有 Worker 生命周期测试关闭超时，单独重跑和最终整组重跑通过，未将其隐藏或改成跳过；测试专用 JWT 短密钥 warning 保留。本轮没有更改前端合同或安装包，不重复运行前端全量检查。
- 签名配置漂移：本次已在真实链路复现并修正；回归步骤为正常上传、原入口重试、实际 Worker→Main 202，错签名必须 401。
- 租约失效：真实异常类型已纳入自动化；真实已终结任务再次带失效 lease 调用为 403，不能发布或计量。
- 队列没有正确部署：实际路由必须同时具有专用 queue 与 active deployment/binding；PG 后端和 task run 都必须 succeeded，不能仅看 UI/HTTP 200。
- 资料重开重复分析或自动改稿：重开后资料可用、用量仍只有 1 次，新资料不自动改正文；版本和来源集合实物对照通过。
- PDF 错版本或改内容：冻结源码精确比较、原四版不变、130 单元完整和 index hash 同时验证，不能以文件可打开代替同稿核对。
- 数据影响：执行前保存两类完整 task catalog、部署绑定、域版本和 10 条历史 dispatch 路由 before image，已有完整库归档保留；迁移后其他域版本与历史派发投影不变，事后再次只读比对 10 条通过。没有修改 CRM 字段、动态或权限。

三项自审：只修复已批准的 Worker 依赖与执行路由，无新业务实体/知识库/审批；没有扩大售前方案主线；保留插件、caller-owned transaction、RLS、权限、租约和审计，未绕过第三方依赖或迁移机制。

Registry 审核：继续复用原资料与文档 FIT；建议将实际平台依赖图、专用队列及身份/租约/审计闭环提取为一个稳定 Worker FIT，目标为 `harness/docs/verification/` 现有能力文件及相应 feature-map 索引，范围限上述已验边界。尚未获得共享沉淀确认，本轮只在 change 与此报告记录，不修改共享 Harness、Skill 或 CLI。
