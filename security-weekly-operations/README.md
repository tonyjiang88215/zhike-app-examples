# 安防 / 物业周经营看板（Security Weekly Operations）

面向多项目现场服务型企业（如安防、物业、保洁等）的周经营驾驶舱示例 App。基于 `@77-zhike/app-sdk/server` 原生 `getQiqiErpSession()` 直连企企 `ai-gateway /erx/api/v1/graphql`，通过 4 批参数化聚合查询实时组装老板与部门经理双视角看板，并内置 AI 经营分析助手、跨维共振诊断、周会简报与人工跟进闭环能力。

> **数据与 Schema 脱敏说明**：本案例已彻底移除真实客户品牌、真实终端项目/客户名、真实租户绑定与租户专属字段哈希；内置 `snapshot.json` 仅作为离线单元测试的纯虚构样例数据。

## 核心能力

- **双角色经营驾驶舱**：老板公司页（`weekly-leadership`）与部门经理页（`weekly-operations`），覆盖 **人员、长保项目、临保项目、财务** 四大页签与近 13 周自然周切换。
- **新版 `ai-gateway /erx/api/v1` 实时聚合**：
  - 通过 `getQiqiErpSession()` 以当前登录成员个人身份自动换票（不持久化令牌，缺失个人上下文 fail-closed）。
  - 4 批并发 `/erx/api/v1/graphql` 参数化查询（严格使用 `$var: Object!` + `bindVars`，`criteriaStr` 零单引号字面量），按 `externalTenantId + externalUserId + weekStart` 做 10 分钟 KV 缓存。
  - 单批失败独立隔离且不写入长期缓存，前端显式展示部分指标暂不可用状态。
- **内置 AI 经营分析与跟进闭环**：
  - `weekly-analyst` Agent 提供只读经营依据下钻、经营简报生成、跨维共振诊断与深度评估卡片。
  - 支持在看板右侧直接记录/追加跨周人工跟进（默认填入当前登录人姓名与北京时间今日复查日），按部门持久化至 App Settings 并带乐观锁并发保护。

## 对接实际租户自定义 ERP Schema（配置说明）

所有自定义对象名、自定义字段名与业务分类常量统一收敛在 [`src/server/dashboard/erp-schema.ts`](./src/server/dashboard/erp-schema.ts) 的 `ERP_CUSTOM_SCHEMA` 与 `WEEKLY_OPERATIONS_CONSTANTS` 中：

1. 使用 `ai-gateway /erx/api/v1/meta/objects` 与 `POST /erx/api/v1/meta/fields` 查询目标企企租户的自定义对象和自定义字段 API 名称。
2. 替换 `ERP_CUSTOM_SCHEMA` 中对应的对象名与字段名，并按需调整 `WEEKLY_OPERATIONS_CONSTANTS` 中的项目分类编码和默认部门排序。
3. 无需修改 GraphQL 聚合结构与前端渲染层，即可适配目标租户数据结构。

## 目录结构

| 内容 | 路径 |
| --- | --- |
| 老板公司页 / 部门经理页 | `src/app/pages/weekly-leadership/page.tsx`、`weekly-operations/page.tsx` |
| 四页签驾驶舱、图表与右侧工作台 | `src/app/weekly-dashboard/` |
| 内置 Agent 与只读分析工具 | `src/app/agents/weekly-analyst/` |
| `ai-gateway /erx/api/v1` 客户端与 Schema 映射 | `src/server/dashboard/erp-client.ts`、`erp-schema.ts`、`erp-snapshot.ts` |
| 看板投影、分析、诊断、简报与跟进逻辑 | `src/server/dashboard/` |
| 服务端函数入口 | `src/server/functions/` |
| 单元测试与回归套件 | `tests/*.test.mjs` |

## 本地开发与校验

```bash
npm install
npm test
npm run typecheck
npm run build
npm run validate
```

> 说明：本案例使用了新版 `@77-zhike/app-sdk/server` 的 `getQiqiErpSession()` 等 `/erx/api/v1` 能力；待新版 SDK 正式发布到 npm 后升级 `package.json` 中的 `@77-zhike/app-sdk` 版本即可脱离主仓库直接执行 `tsc --noEmit`。

## 绑定与发布

在目标环境执行 `zhike init` 完成项目绑定（`.zhike/` 仅限本地使用，请勿提交到版本库），并通过环境变量 `ZHIKE_DEVELOPER_API_URL`、`ZHIKE_DEVELOPER_CONSOLE_URL`、`ZHIKE_WORKSPACE_APP_URL` 指向对应环境后运行 `npm run upload`。
