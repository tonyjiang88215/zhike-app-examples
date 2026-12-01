# 新交互分阶段实施与验证

2026-10-27，在 `/Users/tommickey/.codex/worktrees/presales-delivery-app/TruthLoop` 的 `feat/presales-delivery-app-foundation` 实施用户已批准的方案和三项合同增量。按新交互组织工作；不提交、不推送、不发布，不更新真实 App 安装，不启动迁移，不修改后台任务范围。工作树原有暂存/未暂存/未跟踪内容保留，任务开始快照在 `.artifacts/presales-new-interaction-20261027/baseline/`。

## 实现结果

1. 首屏为“起草售前方案”：要求可空、沿用原附件和语音入口，唯一提交动作实际启动起稿。资料、标准按需打开；返回保留同一 Root、Composer、输入和附件。成稿后正文与助手独立滚动，窄屏切换视图。
2. 提交先保存在 Host 当前成员/安装/商机/会话作用域。上传或独立资料任务未就绪时等待；就绪后重新授权并准备上下文，使用同一 userMessageId，重复回调不重复发送。后台只继续整理资料，关闭 App 时不无人值守起稿。未上传完成的 File 无法跨页面复原，重开明确要求取消等待并重新添加，原文字保留。
3. 资料沿原 Task/Artifact/Agent 自动整理；已知用途片段可复用，不明确部分留待补充或跳过。产品、客户、标准、内部资料分别保留原文角色。整理到新标准不会自动切换采用标准；显式提供/采用才更新本次标准。旧稿与旧标准内容保留。
4. 新批注模式继续使用 BlockNote/ProseMirror。选文浮层箭头只加入草稿，评论可空；原位编号、悬停原文/意见、编辑/删除/语音、取消/保存与主输入区引用同步。编辑和删除不执行模型或改正文。编号保存到会话草稿，删除不复用旧编号。
5. 主输入区一次发送冻结全部选文、各条意见和全局要求，附件沿原 Conversation 输入。批量 `annotations` 的 document scope 只携带全文基准，不授权全文修改；工具逐条返回 `annotationEdits`，首次触及范围冻结，提交按同一 proposalRevision 返回替换集合。Host 只改实际锚点，再走原差异审阅与明确采用；源码补丁保留选区外的空白、强调写法和手改。无法精确映射的复杂 Markdown 不猜位置，保留原稿和批注，提示选完整块。
6. 客户与商机记录菜单提供起草入口；客户仅有一个可见商机时直接进入，多个时选择。只继承当前商机沟通与关联客户公共沟通，排除其他商机专属记录；自动分页每类最多5页、本次最多60条沟通，界面说明覆盖上限，业务事实保留原有 partial/hasMore 状态。
7. 当前商机/客户的对象原附件自动受理，解析未就绪时显示等待，可暂不引用。记录附件仍由 CRM Record Files 按当前成员记录可见性和有效关系鉴权，Base 使用注入的拥有方适配，不反向依赖 CRM。受理、执行、发布前与回读重验授权/原件摘要/解析版本；个人上传仍要求 owner 且拒绝 reference_required。App 另拒绝把相邻商机附件挂入本商机。内部 SHA256.txt 版本附件按现有保留命名规则排除，避免递归整理。
8. 既有编辑、核对批注、差异取舍、来源保护、版本保存/重开与准确版本 PDF 保留。批注是 Host 装饰和会话草稿，不写 Markdown、版本或 PDF。

## 自动化证据

最终：App 144项、Core 86项、后端26项、SDK14项通过，共270项。Core另1项真实模型回放按既有开关跳过。本轮不运行真实模型调用。

- App 完整回归：见 `.artifacts/presales-new-interaction-20261027/app-tests-final.txt`，包括真实 Toolchain Bundle/Guest、两批注统一处理并保存、未保存手改、版本、PDF 同稿/保存失败阻断。
- Core：见 `core-tests-final.txt`，覆盖任务受理/恢复/去重、上传期间提交、旧上传无法假恢复、编号恢复与编辑保号、真实编辑器选文收集/编辑删除、重复句定位、重叠/失效拦截、块替换及源码范围外逐字保持。
- Base/CRM：见 `server-tests-final.txt`，实际 Artifact/Task 持久化、重复受理、记录附件授权适配、撤权前后、旧个人文件门禁及旧请求序列化/hash兼容；复用 CRM 原有 Record Files 权限测试。
- SDK：见 `sdk-tests-final.txt`，同源生成物、公共类型、严格请求/响应、批量互斥/重复编号和真实仓库外 npm tarball 构建。
- App 与 Core TypeScript 检查通过；`generate-components.mjs --check`、`git diff --check`通过。

模型、CRM/COS HTTP 或权限投影替身只用于验证程序合同，不证明模型语义质量。Base 持久化使用隔离 SQLite，CRM 复用拥有方测试；本轮未连接真实 PG、CRM 租户或模型，未把历史真实环境结果冒充新交互实测。真实 PG/已安装 App 跨成员端到端联调保留为后续环境验收项。

## 浏览器检查

本地入口 `http://127.0.0.1:8827/`；真实 App Bundle、Guest、Core Composer/Runtime、NativeDOM/ScrollViewport/SplitLayout 和 DocumentEditor。模型与 CRM 为明确标识的本地替身，初稿由模拟资料直接准备，只验交互，不据此声称真实模型已起稿。此服务保留运行。

已检查桌面与390px窄屏：首屏单次动作、标准打开返回不丢输入；真实选文→空评论加入→编号1编辑保存→第二处编号2→主输入区两条一致；窄屏方案/对话切换。截图位于 `.artifacts/presales-new-interaction-20261027/start-desktop.png`、`start-mobile.png`、`annotations-desktop.png`、`annotations-mobile.png`。

## 可能出错点与复核办法

| 风险 | 对应验证/操作 |
|---|---|
| 等待中刷新、双击、重复就绪导致丢输入或重复执行 | runtime.test + Composer.presentation；刷新同一作用域，确认同一 userMessageId，未上传文件要求重加 |
| 批注误改重复句、手改后猜位置、扩大全文权限 | session.test + sourcePatch + document-edit.test；手改后旧锚点必须拒绝，采用前正式稿不变 |
| 评论保存误触发模型或进入正文/PDF | DocumentEditor.test + 浏览器编号保存；保存版本仍未触发，导出仅用 Markdown |
| 新资料到达覆盖未保存手改或悄悄换标准 | presales-canvas / prepared-materials-bundle；正文保持，标准需显式采用 |
| 对象附件借个人权限旁路或跨商机污染 | Base 资料测试 + CRM Record Files + App 相邻商机反例；撤权后原名/原文不回传 |
| 上传原件未解析、超过读取上限 | 等待/暂不引用与覆盖说明；支持Word/PDF/MD/TXT，超过既有容量明确失败，不假称完整 |
| 旧候选/保存失败仍导出旧PDF | 原 Guest PDF 回归；保存失败不发排版，新导出匹配准确文书版本 |

## 三项自审与后续资产建议

三个阶段均按：范围内是否出现多余实体/机制、是否偏离售前新交互、是否违反插件/权限/事务/测试范式逐项检查。无新表、无新Scope、无新Agent工具；增量集中于已批准的共享组件合同和资料来源形态。旧默认模式与原工具保持兼容。

可提取稳定 FIT-PD-START-001、FIT-PD-ANNOTATION-001、FIT-PD-CONTEXT-001 到现有 `harness/docs/verification/` 的 Integration App/编辑器与对象附件能力文件，减少后续重复设计和权限回归遗漏；拟仅提取业务闭环与风险边界，不增加 Skill、Tool 或 CLI。按治理约定需用户另行确认，本轮未修改共享 Registry 或共享范式。
