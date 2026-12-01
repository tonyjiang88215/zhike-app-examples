# 来源上下文接入产品：本地验证

## 本轮交付

用户要求加快与产品接通、不过度扩展，并明确批准product-context-increment.md。现有只读`/input-evidence/resolve`、实际App Agent/Tool、原来源存储与售前编写链路已在本地接通；本轮不再止于Ragas离线打分。没有安装或发布测试环境版本，没有用8810模拟页面冒充新链路已部署。

路径：用户在原Conversation提供文件和说明→既有parser得到片段→原接口核验实际上传用户消息/文件/解析版本→原use-input-document读取上下文→明确用途后按同一上下文保存来源→原read-delivery/起稿→原编辑审稿/采用保存/回读。原文不由模型摘要替换，Ragas不进入TS Runner；没有新资料管理页、批准页、数据库表或企业共享知识库。

## 已确认合同与实际实现

- response.sourceContext可选，含实际messageText（4000字符）、同片段segmentText（围绕quote连续窗口，最多8000字符）、明确截断标记及未截断完整文本sha256。平台不推断customer/company/standard。
- 当前tenant/member/App/installation中的实际user消息必须含该附件。源文件权限/哈希/片段/解析版本与消息在返回前重验；中途撤权或说明/解析版本变化失败关闭，不返回原文。窗口始终含完整quote，不伪造页码/标题。
- 原工具增加inspect/save，省略action等同inspect。inspect不保存；save重读并比对contextHash。unknown返回一个用途问题，不保存为产品/客户/模板；其它部分不因此产生新确认流程。
- 新上传来源将上下文纳入既有source.id版本摘要，使用input-context-编码；保存后说明变化仍使回读校验失败。Source/Artifact/KV字段不变。旧input-来源沿原摘要回查，不改变旧稿或伪造历史用途确认。
- 工具保存结果只返回简短回执/文档名。纯资料整理不再追加read-delivery读取编写参数；需要继续起稿/修订时仍读取准确最新依据。原BlockNote、选区/全文AI、差异、保存和PDF路径未替换。

## 自动化闭环

沿FIT-PD-PRE-003、CANVAS-001/002及既有权限用例，不新建第二套平台。

1. `server/domains/base/tests/test_app_input_evidence.py`：7项通过。真实Conversation消息持久化、公开Operation/HTTP、PDF/DOCX parser，PDF用本地HTTP跨进程调用实际App Bundle→inspect/save→来源→起稿→采用→Files/CAS→重开。文件IO/身份认证为受控fixture，业务函数真实；不证明PG-RLS/测试安装认证。覆盖跨成员/租户/App/安装、错误引用、撤权、解析版本变化、消息读取期间变更和上下文窗口完整性。
2. `tests/input-evidence-bundle.test.mjs`：默认inspect不保存、unknown不保存、伪造hash拒绝、说明变更拒绝、新来源重开重验、原句不变、重复提交不加版本、未采用私有原句不复制到商机附件、撤权与成员隔离；补旧编码可回查、新来源缺上下文不退回旧方式。
3. App全量116项基线通过；最终新增旧编码兼容用例后，来源两项与同稿Guest重点回归通过，类型检查与实际SDK Bundle构建通过。没有为固定Prompt句子或普通布局加断言。测试helper旧版自由正文/来源排序假设已按现有绑定合同调整，不放宽产品门禁。
4. 原Guest保留手改→资料→对话修订→拒绝AI保留手改→保存重开与准确版本PDF编排回归。没有布局变更，本轮不生成新交互原型或假上传截图。8810旧预览进程未重启、数据未清除；其会话仍无实时模型，不能拿它当本轮真实链路证据。

后端有既有websockets弃用及SQLite测试清理外键环警告，不影响7项结果；没有为消除警告修改无关模块。

## 真实模型/App工具联调

模型固定qwen3.7-plus；temperature=0、max_tokens=4096、enable_thinking=false，实际返回身份核对通过。全synthetic，不换模型、不新增语义validator。实际create_app_tool适配与最新App Bundle执行；附件reader已读结果、CRM/文件HTTP及sourceContext是严格fixture，另外以上自动化覆盖真实HTTP/parser/App持久化，二者不能合称实际安装SSE通过。

本轮总上限40，实际31次：

| 阶段 | 用例/调用 | 结果 |
| --- | --- | --- |
| 来源主链 | 4类5trial、22次 | 产品1/1、客户1/1、混合1/1、未知2/2均符合保存/不保存期望 |
| 两轮用途续接 | 1条对话、6次 | 首轮不保存并询问，用户明确“我方现有产品说明”后直接保存，无需重传，无重复追问 |
| 收尾精简 | 客户资料1trial、3次 | 去掉资料整理后的冗余编写读取，保留客户原句，最终回复一句，无内部编号 |

来源主链evaluation_valid=true，人工分类pass_rate=5/5；对应各类pass@k/pass^k均true，其中未知k=2，其余k=1。仅证明本样本行为，不外推稳定性。两轮续接与收尾修改分别记录，不与主链同Prompt统计混算。原句中“希望讨论”“未确定”“培训日期双方确认”和产品条件/不支持范围完整保存。混合文件只保存客户/产品/结构三段，内部折扣与夹带指令未保存；原件清单一份。全程没有创建Note、客户确认或文书。

来源主链旧收尾仍出现sourceId/basis/fragmentId和“系统提示”式表述，未把它说成自然体验全部达标。移除纯资料整理后的冗余read-delivery后，追加客户样本回复为：“已将客户会议纪要中关于工时管理试点需求的原句保存为客户资料，可用于后续方案编写。”只验证一条，尚未重跑所有回复表达。

原始产物：`outputs/model-evals/presales-product-context-20261027-001116/`（主链、用途续接、实际工具参数/来源/消息/usage/hash），`outputs/model-evals/presales-context-completion-20261027-001925/`（收尾单独Prompt和结果）。本轮没有再次调用Ragas或把前轮50次预算混入新统计。

## 风险与下一步边界

- contextHash证明原句/上传说明/解析基准一致，不证明模型理解正确。unknown分支由程序保证不写，但模型误选company仍可能发生；不能承诺零误判或顾问返工已减少。
- 用户澄清通过原对话继续，历史中可查；本轮没有新增独立“归属审批记录”。不把这一点冒充已建企业产品认证体系。
- 旧来源没有补造上下文归属；仍可按旧合同回查。新保存来源变更失败关闭，目前没有新增资料替换/恢复管理入口。
- 截断旗标不表示完整全文。需要更多背景时仍沿原reader读取，不从标题/未提供信息中编造。
- 专业方案摘录感、完整成稿质量、跨真实安装联调与整体顾问返工仍待验证，本轮资料接通不能代替这些验收。下一步应在同一业务上验证正常售前成稿与原位修改，不再扩展管理模块。

三项自审：新能力仅为批准的原接口上下文和原工具读取/保存，不新增业务实体/执行器；只推进售前来源到原编写，未恢复实施/验收/CRM回写；沿原插件注册、权限、会话持久化、Files/KV/CAS，没有DDL/第三方修改。保持本地，不提交、不推送、不发布。

Verification Registry审核：来源上下文变更与未知不写入可合并到既有App来源FIT，适合在测试安装联调稳定后提取到`harness/docs/verification/integration-app-runtime.md`，预计补两个场景。本次只记录建议，未经授权未修改共享Harness/Skill。
