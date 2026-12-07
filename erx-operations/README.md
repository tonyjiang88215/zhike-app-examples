# 企企 ERX 经营工作台（`erx-operations`）

这是面向**纯 ERX 平台基线**（无本地 CRM `Account` / `Opportunity` / `Contact` / `Note` / `Activity` 对象、无跨库 `LinkSet` 客户映射、**零配置开箱即用**）的系统级内置应用标准示例，与原有的 CRM+ERP 协同示例 `built-in-apps/qiqi-erp` 并存对照。

应用自身**零运行时依赖（`dependencies` 为空）、零设置页门槛（直接采用企企标准预置项目利润方案 `EXNMX562C4600CJ`）**，通过 `@77-zhike/app-sdk/server` 内置的平台级企企 ERP `/erx/api/v1` 原语完成免 `target` 换票、单层 JSON 信封请求与单据免登直跳：

- `getQiqiErpSession()` / `createQiqiErpClient()`：按当前登录成员身份换取绑定 `urn:q7link:erx:api`（`erx:api`）受众的短期个人 Bearer Token 及同源 `{ externalTenantId, externalUserId, apiOrigin }`，并通过原生 `/erx/api/v1/*` 客户端方法（`graphql`、`queryReport`、`getObject`、`createObject` 等）发起参数化请求，同一次调用内自动合并并发换票，跨调用不驻留令牌，应用层无需声明 `target`、无需硬编码环境域名、无需拷贝本地 OpenAPI 子包。
- `createQiqiErpLaunchUrl({ objectType, objectId })`：按单据类型与 ID 实时换取一次性短期免登跳转链接（支持 `Customer`、`ArContract`、`Project`、`Reimburse`、`Receipt`、`Timesheet`）。

## 核心场景与模块

1. **「企业经营」主页面（`operating-workbench`）**
   - **全局经营总览**：开箱自动读取企企标准预置「项目利润」报表（`EXNMX562C4600CJ`，多组织租户自动按 `Project.financialOrgId` 注入财务组织条件并支持重编码消歧），汇总收入、总成本、毛利与交付进度，并实时聚合企企正向应收合同（`ArContract`）按原币分桶的合同总额、已回款、待回款与收款计划逾期雷达（外币不跨币种硬加）。
   - **单客户四维经营实时穿透**：直接以企企 `Customer.id` 为主键实时读取单客户的「经营概况 / 项目与交付 / 合同与回款 / 成本与投入」四个页签（仅保留前端会话内 60 秒轻量去重，无跨天陈旧缓存），并支持一键免登打开企企原始单据。
   - **经营分析助手与深度报告**：内置 `operating-analyst` 对话助手，以及固定三章（`盈利结构与贡献` / `回款与结算条件` / `交付与投入`）的 `operating-report-analyst` 深度报告生成能力；实单核查支持对企企 `contracts`、`settlements`、`receipts` 做正反证核对（`check=refute`），并可通过个人令牌发布 HTML 报告文档。
2. **「项目工作台」主页面（`project-workbench`）**
   - 按当前成员获权范围读取企企项目目录、阶段里程碑与甘特排期、任务交付、工时填报与收支明细，内置 `project-assistant` 项目问答与单据免登穿透。
3. **Workspace 级只读 AI Actions（`subjectTypes: []`）**
   - 提供 `customer-business`、`operating-analysis`、`project-analysis`、`project-evidence` 四个只读工具，供平台主对话助手在零 CRM 对象前提下直接检索企企客户、合同回款与项目交付事实。

## 所需权限与隔离模型

本应用**零 `Workspace Connection`、零 `Workspace Scopes`、零 `App Settings` 读写**（完全不使用 `ZHIKE_API_TOKEN`），仅需以下最小 **User Scopes**（由 `ZHIKE_CURRENT_USER_TOKEN` 按当前登录成员权限执行）：

- **必选**：`integrations.token.exchange`（用于企企个人 OpenAPI 换票与单据免登直跳）
- **按需（导出 HTML 经营报告文档时）**：`documents.read`、`documents.create`、`documents.compose`

所有业务缓存（经营地图、项目利润报表分片、项目执行详情）均严格按 `(apiOrigin, externalTenantId, workspaceMemberId, externalUserId)` 写入个人隔离 KV，绝不跨成员共享财务报表数据，也绝不持久化任何个人 `accessToken`。

## 本地验证

在本目录执行：

```bash
npm run typecheck
npm test
```

`tests/bundle-build.test.mjs` 会在临时目录注入测试绑定并调用真实的 `buildAppBundle` 编译器，自动校验零外部依赖、零设置页扩展、TypeScript `JsonValue` 服务端参数契约、零 CRM 扩展槽位与客户端零令牌泄漏。
