# 企企ERP App 代码导读

## 1. 从哪里开始看

建议按“产品入口 → Server Function → 业务领域 → 外部客户端”的顺序阅读：

```text
src/app/extensions/*                 产品里的设置、Widget、Section、Tab
        ↓ invokeServerFunction
src/server/functions/*.server.ts    App Runtime 的受信入口与参数边界
        ↓
src/server/business-view.ts         客户经营聚合
src/server/preproject.ts            商机预立项与项目关联
src/server/mappings/*               人员、部门、客户 Link
        ↓
src/server/erp-api.ts               Workspace/个人企企客户端分流
src/server/erp/*                    企企目录、标准字段配置、`/idps/userinfo` 客户端封装与查询模型
```

App 代码不直接修改智客产品逻辑。产品 Host 只负责根据 App manifest 投影 Settings、Widget、Section、Tab 和 Dialog；所有企企业务逻辑留在 `built-in-apps/qiqi-erp`。

## 2. 前端扩展

### 2.1 设置

`src/app/extensions/settings/extension.tsx` 提供四组设置：

- 客户同步：默认关闭的 Switch；启用后才显示同步状态。
- 部门映射：手工映射与按名称规则预览。
- 人员映射：手工映射与姓名/手机号/邮箱组合规则预览。
- 项目协同：预立项开关及标准 Project 字段配置。

规则匹配 Dialog 只做选择和预览。真正的唯一性、租户、停用状态、已有 Link 与并发复验都在 Server Function 再做一次，不能信任前端预览结果。

### 2.2 客户详情

- `src/app/customer-business-widgets.tsx`：共用三张经营 Widget 的加载、刷新和错误态。
- `src/app/extensions/qiqi-contract-payment-tab/extension.tsx`：合同与回款 Tab，激活时读取。
- `src/app/extensions/qiqi-service-profile/extension.tsx`：服务业类型与规模的效果型 Widget。

三张 Widget 共用同一经营快照请求和短缓存，但缓存键包含当前 Workspace Member，不能让两个企企人员复用对方结果。

### 2.3 商机详情

- `src/app/extensions/qiqi-opportunity-preproject/extension.tsx`：Overview Section 与 Host Dialog。
- `src/app/extensions/qiqi-opportunity-project-cost/extension.tsx`：右侧项目成本 Tab。

Section 不写死在左栏或 Overview。它声明为标准 `record-section`，由 Workspace 的 Record Page 布局决定放入 `overview.sections`。Dialog 只在管理员启用并配置标准 Project 字段后开放提交。

## 3. 两种执行身份

核心入口位于 `src/server/erp-api.ts`：

```text
getQiqiClientForWorkspace()
  用途：后台客户同步、安装配置、映射目录
  身份：Installation 的 Workspace Connection

getQiqiClientForCurrentUser()
  用途：客户/商机页面的用户读取和显式操作
  身份：当前 Workspace Member 对应的企企人员
```

个人客户端按以下顺序建立：

1. `getCurrentUser()` 取得平台恢复的当前成员，不接收前端传入用户 ID。
2. 读取 Workspace Connection 的企企租户身份。
3. `resolvePersonnel()` 用当前成员和当前企企租户解析唯一人员 Link。
4. `createDirectory().getLoginPerson()` 精确复验该人员可登录且未停用。
5. 若 Workspace OAuth 本身就是该企企人员，可复用当前 token；否则调用 `personal-token-exchange.ts` 的正式代授权适配器。
6. 使用新 token 再读 `userinfo`，同时核对 `tenant_id` 和 `user_id`。
7. 任一步失败都终止，不回退 Workspace 身份。

Workspace Connection 必须在 Developer Console 选择 OIDC。平台仍用标准 OAuth Authorization Code 流程建立连接，但额外托管 Provider 返回的 `id_token`；App 只在服务端通过 `connection.idToken` 使用它，不把 ID token 当作企企 OpenAPI access token。

`personal-token-exchange.ts` 使用 Workspace 管理员 ID token 调用企企 IDPS `POST /admin/user-token`，请求体只包含已复验的企企人员 `userId`。返回的个人 `access_token` 只进入本次 Server Function 的 client 闭包，随后还要通过 `userinfo` 二次核对租户和人员；不写 KV、Link、Settings、日志或返回值。401/403/404、超时、非法信封均转换为稳定错误码并 fail closed。

平台支持 OIDC 之前建立的旧 Connection 可能只有 access/refresh token；只有缺少 ID token 时才需要管理员重连。当前本地验证 Connection 已具备 ID token，无需再次重连。普通 OAuth Connection 保持原行为，不会被强制要求 `id_token`。

## 4. 客户经营聚合

`src/server/business-view.ts` 的工作顺序：

1. 用智客客户 recordId 解析精确 Customer Link。
2. 以当前个人企企客户端查询 Customer、Project、ArContract 及相关经营数据。
3. 校验返回数据仍属于映射客户，拒绝跨客户结果。
4. 按合同状态、项目关系、组织和回款计划聚合合同、开票、回款与逾期。
5. 返回稳定的业务快照给 Widget 与 Tab，前端不直接解释企企原始字段。

这样做的目的，是让 Overview 和 Tab 使用同一口径，同时把企企响应解析集中在服务端。

## 5. 预立项

`src/server/erp/preproject-config.ts` 管理 Installation 级配置，键为 `qiqi:preproject:v1`。保存采用 revision 条件写入，避免两个管理员互相覆盖。只允许标准字段：

- `billTypeId`
- `businessTypeId`
- `categoryId`
- `projectProperties`
- `ownerDeptId`
- 可选 `webEditTemplateId`

`src/server/preproject.ts` 负责业务闭环：

1. 管理员门禁和输入校验。
2. 读取商机及关联客户，解析客户 Link。
3. 按外部引用查询既有 Project，避免重复创建。
4. 没有既有项目时调用 `createObject('Project', { data, saveAsDraft: true, ignoreWarning: true })` 创建 `BillStatus.draft` 草稿。
5. 响应超时或结果未知时只回查，不盲目第二次新增。
6. 回读必须同时匹配客户、单据类型、业务类型、草稿状态和外部身份。
7. 最后建立精确 Opportunity/Project Link；Link 失败后的下一次请求只补 Link。

当前写入仍限定 Workspace Admin。页面可见不等于有权代表销售人员写企企；在平台提供记录级 caller 授权前不能直接放开。

## 6. 映射与同步

`src/server/mappings/` 把智客实体和企企实体通过 App 自有 Link 关联：

- 人员：`member/User`
- 部门：`team/Department`
- 客户：`account/Customer`
- 商机项目：`opportunity/Project`

规则匹配只负责生成候选，不能通过名称直接替代 Link。保存时必须再次确认：当前 App、当前 Workspace、当前企企租户、目标未占用、双方仍有效、revision 未变化。

客户同步默认关闭。后台事件只在持久开关和两端订阅都完整时处理；关闭先阻断业务事件，再清理订阅，保留已有客户 Link。

## 7. 企企 `/erx/api/v1` 客户端封装

`src/server/erp/client.ts` 基于 `@77-zhike/app-sdk/server` 的 `createQiqiErpClient` 与 `queryQiqiErpList` 封装企企交互：

- 由平台 SDK 原生解析单层 JSON 信封（`success/data/error/requestId`）并脱敏错误。
- `client.ts` 保留对 IDPS `/idps/userinfo` 的租户、路由集群与人员身份核对（`readTenantIdentity`、`readTenantRoutingIdentity`、`readUserIdentity`）。
- 列表查询统一通过 SDK `queryQiqiErpList`（参数化 `$var: Object!` + `bindVars` + `variables`）调用 `/erx/api/v1/graphql`，禁止单引号字面量拼接。
- 只接受 HTTPS origin、手动拒绝重定向、限制响应体和超时。
- 错误摘要会去除 token、Authorization、Secret 和 URL。

## 8. 测试阅读顺序

建议优先看：

1. `tests/personal-token-exchange.test.mjs`：ID token 换取个人 access token 的请求、错误和响应边界。
2. `tests/qiqi-current-user-client.test.mjs`：个人身份、`userinfo` 二次核对与零回退。
3. `tests/business-cache-identity.test.mjs`：跨人员缓存隔离。
4. `tests/business-view-runtime.test.mjs`：客户经营真实字段与聚合。
5. `tests/preproject-flow.test.mjs`：草稿、幂等、超时和 Link 恢复。
6. `tests/preproject-settings.test.mjs` / `preproject-options.test.mjs`：配置边界。
7. `tests/member-rule-mapping.test.mjs` / `member-rule-runtime.test.mjs`：人员规则。
8. `tests/team-rule-mapping.test.mjs` / `team-rule-runtime.test.mjs`：部门规则。

自动化通过只证明受控合同成立；是否能读取真实数据仍要分别验证 Connection、企企对象权限、目录可用性、个人 token 和目标人员权限。
