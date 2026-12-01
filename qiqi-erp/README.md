# 企企ERP标准 App

这是产品仓库管理的企企ERP Integration App 标准源。它承载默认关闭、管理员显式开启的客户双向同步（客户新增与名称变更，不包含自动删除及自定义字段），部门/人员映射，以及客户详情中的合同、开票和回款经营视图。同一 App 内新增客户经营 Page，复用安装身份、客户映射与工作空间连接。智客客户和商机仍由智客维护，企企合同、项目和财务事实仍以企企ERP为准。

人员映射支持“按规则匹配”：管理员选择姓名、手机号、邮箱中的一项或多项，先只读预览两端在职登录人员的唯一候选，逐项确认后才建立并回读 Link；部门按唯一名称精确匹配。重名、规则冲突、未找到和已有映射不会自动覆盖，原手工映射入口保持不变。

客户实施项目可在 `create-zhike-app` 新版本发布后运行 `npm create zhike-app -- --template 77erp [app-slug]`。未指定 slug 时会生成随机的新 slug；CLI 仍通过现有 Developer 授权和 App 创建/复用流程建立独立绑定。模板由本目录在 npm 打包时生成，不单独维护第二套业务源码。

## 当前边界

- 同一 App 的「项目工作台」Page 按 ERP 项目查看近况记录、阶段交付、成果提交要求、任务工时偏差、执行汇报与独立收支来源。项目页以唯一「AI 助手」入口服务企业内部项目经理与管理者：在同一会话持续追问进展、延期和累计工时，回答中按需显示读数、图表、明细与原地展开的依据；周会要点也直接在回答中整理。页面阶段和期间作为默认背景，追问可明确改变范围，当前项目保持独立。收起再开保留本次对话与输入，历史、新对话、停止和状态复用 SDK。该路径尚未 push 或上线；本地验证的 Host、模型、Runner 为真实链路，ERP 为明确合成资料，不能代替真实 ERP 权限验收。目录按 30 条分页，搜索和统计限本页，项目业务读取只有 `/v2/list`，未接任务、汇报、工时或成果写回。实现口径与目标环境门禁见 [项目工作台说明](project-workbench.md)，本次局部设计及证据边界见 [项目 AI 对话收尾记录](../../designs/qiqi-project-workbench/project-conversation-finish-notes.md)。

- 客户经营 Page 的目录、沟通、笔记和待办使用正式 Open API 按安装授权读取；管理员在本 App Settings 的“客户经营”页配置已有记录的关联索引。引用不授予权限，保存和读取时都会核对客户身份及动态关联。详情中的企企合同与回款复用现有读取器。实现与迁移验收见 [客户经营模块说明](customer-operations.md)。

- 源码由此前独立的本地 `qiqi-integration` 项目导入；`.zhike/` 绑定、Connection、Secret、`node_modules/` 和 `dist/` 均没有导入。
- `src/server/erp/environment.ts` 当前使用企企标准环境的 IDPS/OpenAPI 地址，本地安装用于核验“标准环境-2026用户大会”租户；`production` 仅是企企环境键，不表示智客生产发布。`src/server/platform-endpoints.ts` 保持平台固定 OpenAPI origin，由本地 Runner 转发到本地服务。安装到另一个 Workspace/企企环境前，必须显式核对这些地址、Developer Console OAuth Provider、Scope 和客户/人员/部门映射；代码不会迁移任何原安装的连接或 Link。
- 当前客户经营金额只统计符合现有状态/财务组织条件的正向应收合同 `ArContract`，不混入供应商侧的应付合同 `ApContract`。多币种不直接相加；无项目合同仍按合同独立展示。
- 三张经营卡与合同明细共用同一客户读取状态；主动刷新后同步更新，失败时清除旧金额并可重试。明细按20份合同翻页，支持按合同或项目搜索、按回款状态筛选。读取使用当前绑定的企企个人身份，不回退 Workspace Connection。
- 商机预立项提供记录操作、Section/Dialog 和“立项状态”Widget。配置默认空，管理员完成配置后，普通成员也可以使用当前绑定的企企个人身份保存 `Project` 草稿；使用 `Save-As-Draft` 请求头，并回读客户、负责人、单据类型、草稿状态和外部身份。身份不可用或关联客户不可见时拒绝写入，不回退 Workspace Connection。Section 和 Widget 须在 Record Page 布局显式放置。
- “项目成本”Tab 与“报销成本”Widget 读取当前个人可见的项目报销明细，以精确项目 ID、费用分类及币种归集原币含税金额，分别展示已生效成本和待生效报销。分页不完整或字段异常时拒绝展示部分合计；不同币种不相加，不覆盖采购、对公报销和工时成本。预立项只创建草稿，不代为提交审批；生产业务效果仍需在目标租户验证。

## 本地验证

在本目录执行 `npm ci`、`npm test` 和 `npm run typecheck`。企企 OAuth2 请求客户端位于 `packages/qiqi-openapi/`，通过 `file:` 安装为 `@77-zhike/qiqi-openapi@0.1.0`，服务端直接 `import` 包根入口。SDK 的 `src/toolchain/allowed-packages.json` 允许该精确版本的服务端静态打包；不再生成 `src/server/vendor/`，也不需要 vendor 生命周期脚本。未获准包、版本、子路径、运行端及间接依赖仍会被拒绝，名单不能通过 App 配置扩展。

本仓库源码刻意不含 `.zhike/project.json`，因此直接运行 `npm run build` 会被 CLI 的 Project Binding 校验拒绝。应在新生成的独立项目中验证真实 Bundle，或只在本地用临时、虚构的绑定做构建检查并随后清理。`npm run upload` 会修改绑定的 Developer App，不属于只读验证；未经确认目标不要执行。

项目结构、模板化交付与业务门禁见 [变更设计](../../openspec/changes/built-in-qiqi-erp-app/design.md)。

### 2026-10-10 源码合并与 prod 同步

已合回 `qiqi-preproject` 本地验证中遗漏的合同页签布局、商机预立项操作、立项状态和报销成本 Widget、费用查询及单据跳转实现。保留已发布的 SDK 包白名单构建方式与客户同步配置弹窗修复。Runner 外部 HTTPS 能力使用平台固定的 15 秒预算，并继续受本次调用剩余 deadline、并发、网络和字节限制约束；App 不能修改预算。

built-in 全部 246 项测试通过；prod 独立项目全部 243 项测试通过。相差的 3 项是依赖仓库 Host Runtime 的客户同步 Dialog 集成测试，已在 built-in 中通过。两处类型检查、源码校验及 Bundle 构建通过；built-in 构建使用临时虚构绑定，完成后已删除。Runner Capability/HTTPS 的 17 项测试（含真实 workerd）通过。这些结果验证代码与运行时合同，不代替生产租户的业务回测。

### 1010 合同页签呈现预览

`src/app/contract-payment-view.tsx` 组合 SDK 的 Table、Button、StatusBadge、Grid、Form 与受控 HTML/style，提供金额右对齐、合同编号/名称层次、回款进度及逾期天数。搜索和状态筛选只影响明细行，顶部指标保持当前客户完整汇总；每份合同仍独立一行，保留原有单据跳转及刷新调用。表格格线、表头和滚动由 SDK Host 管理，不使用任意 CSS、DOM 事件或样式表。

该呈现需要支持受控 HTML/style 的 1010 SDK 和 Host 配套交付，旧 Host 会拒绝新标签或属性。251 项企企回归、类型检查和真实 Bundle 校验/构建通过；同一呈现组件已在 Browser Worker + Desktop Host 的只读快照预览中检查搜索、筛选、无项目、空数据、主题和窄屏。预览没有连接 ERP 或业务数据库，尚未更新生产 App 版本。

## 收款工作流节点

标准 App 源码已内置“指定收款单首次生效”Trigger 与“查询合同回款状态”Step，位于 `src/app/blocks/`。SDK 按约定发现并写入 App Manifest，无需另装示例 App；`77erp` 模板随标准源打包包含这两个节点及其服务端实现。已生成的独立实施项目和已安装的固定版本不会自动更新。

Trigger 必须指定收款单 ID，注册独立 WebHookDef 并校验约定头和 SHA1 签名；事件键按租户、收款单、首次生效固定，由平台去重。复用当前明文回调配置，不支持非空 encryptKey。工作流停用或 App 受控卸载只清理自身订阅。

Step 配置智客客户 ID、企企应收合同 ID，并绑定 Trigger 的 receiptId 和 externalTenantId。执行从可信客户记录取得在用负责人，复用客户和人员 Link，通过负责人企企身份读取精确 Receipt 与 ArContract；没有当前前台用户时也可执行。实时读取不复用经营概览缓存。仅支持同一客户、单合同、相同币种及两位小数的正向回款；输出部分回款、已结清、不适用或未映射。空查询、权限和数据错误不产生结清结果。

`probe-receipt-workflow` Server Function 通过当前成员身份进行有限字段只读探测；用于现场确认 Receipt/合同数据，不注册订阅或写入业务单据。生效是 ERP 单据状态，不证明银行到账。

真实联调尚未完成。当前验证状态、指定测试范围、正常登录脚本和待决事项见 [收款工作流实施记录](../../openspec/changes/qiqi-erp-receipt-workflow-verification/implementation-notes.md)。固定版本安装需按正常版本发布及邀请升级路径更新，不能直接应用 Development Manifest。不得把 App 单测、平台通用 E2E 或人工签名回调认定为企企真实业务闭环。


客户详情的“客户经营”Tab已从当前源码移除旧“问智客”按钮，仍保留经营数据、合同与回款、刷新及单据跳转。独立“客户经营”Page的总览、客户、单项合作仍使用DirectorAssistant打开平台智客，本轮未迁移为自定义App Agent。源码调整未重新发布已安装App。

## 独立经营 Action（2026-10-21 开发实现）

提供`customer-business`、`project-analysis`、`project-evidence`和`operating-analysis`，不依赖页面或App Agent。智客客户沿现有Link定位ERP客户，项目按准确ID、精确编号、精确名称、模糊候选定位；有客户范围时按真实Project.customerId先限制再读取。完整目录上限1000项、同次Reader最多30页，未完成不认定唯一，候选保留totalCandidates/hasMore。四项Action交付前重验Link与人员绑定，不以名称合并、不自动修关联。

经营项目数据先与当前ERP人员目录求交；跨客户合同资金最多核验两位客户已有个人经营缓存，缺失保持未知，不刷新或回退共享合同金额。结果保留knownSubtotal/missingCount及组合snapshot，不能称为完整全局应收、合同总额或排名。结果60KiB门禁，超限失败关闭。

客户/项目/经营摘要保持简练；项目链接进入`project-workbench`并携带`readOnly=1`，仅关闭该入口挂载后的共享刷新，读取权限仍重新校验。经营链接进入隐藏只读`operating-report`，准确保留范围、维度、筛选及snapshot；失效不回退全局。原页面默认行为保持。真实ERP联调按用户要求暂停，本节表示开发实现，非线上验收或发布完成；证据见`openspec/changes/unified-app-ai-capabilities/implementation-notes.md`。
