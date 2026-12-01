# 企企ERP集成 App

本项目由 `npm create zhike-app -- --template 77erp` 生成，业务源码来自产品仓库中的 `built-in-apps/qiqi-erp` 标准 App。你可以在该项目中按客户实施要求二次开发；生成后的项目与标准源独立。

## 安装前配置

1. 在 `src/server/erp/environment.ts` 填入同一企企环境的环境键、IDPS、OpenAPI 和 Web 地址；在 `src/server/platform-endpoints.ts` 填入当前智客环境 API 地址。默认 `.invalid` 占位不可用于真实请求。
2. 在 `src/server/erp/customer-defaults.ts` 核对目标企企租户的客户类型及分类；未确认前不要启用客户写入。安装后由管理员在 App「设置 → 项目协同」中选择目标租户的标准 Project 单据类型、业务类型、项目分类、项目属性与负责部门，再开启商机预立项；新安装默认关闭。
3. 在 Developer Console 把企企 Workspace Connection 配置为 **OpenID Connect (OIDC)**，填写对应环境的 Authorization URL、Token URL、Client ID/Secret 和回调地址；平台会确保包含 `openid` scope，并要求 Token Response 返回 `id_token`。在安装 Workspace 中完成 Connection 与客户、部门、人员映射。`.zhike/project.json` 只保存当前 App 身份和平台地址，不保存 Secret。
4. 先以只读查询核对目标租户合同、项目、开票、收款口径，再由管理员在设置页显式开启客户双向同步。模板默认关闭，开启前须验证两端 Webhook 权限、客户分类、人员映射与回调。当前客户标准同步范围为双方客户新增与名称变更、精确 Link；不自动删除客户，也不做租户自定义字段同步。客户、商机属于智客；项目及财务事实以企企ERP为准。

客户经营数据只在客户详情的 Overview Widget 和“合同与回款”Tab 呈现，不包含独立的客户经营 Page。预立项使用标准 `Project` 对象、预立项单据/业务类型，并只保存 `BillStatus.draft` 草稿；具体类型 ID 与租户标准必填字段须由实施人员配置和验证，自定义字段和审批流程由 fork 项目实现。当前模板的草稿创建限定工作区管理员；若交付给销售人员使用，必须先实现并验证记录级操作者授权，不能只凭商机页面可见或 App 安装权限放开写入。商机 App Section 需要在 Record Page 的 `overview.sections` 中显式放置。右侧“项目成本”Tab 当前只展示精确关联的预立项身份与单据类型，未验证目标租户成本维度前只显示空态，不生成金额。

用户触发的客户/商机读取通过当前智客成员的人员 Link 解析企企身份。Workspace access token 只有在 `userinfo.user_id` 与该人员完全一致时才能复用；其他人员由标准源使用 Workspace OIDC 的 ID token 调用企企 IDPS `POST /admin/user-token` 换取短期个人 access token，并再次核对 `userinfo.tenant_id/user_id`。任一步失败都不得回退 Workspace 身份。平台支持 OIDC 前建立且缺少 ID token 的旧 Connection 需要管理员重连；已具备 ID token 的 Connection 无需重复连接。

## 收款工作流节点

本模板包含两个标准 Workflow 节点：

- “指定收款单首次生效”Trigger：配置企企收款单 ID；工作流启用时注册独立订阅，校验回调签名并按租户及单据去重，停用或 App 受控卸载时清理自身订阅。智客须配置可由企企访问的 HTTPS Workflow 回调入口；仅支持明文回调配置。
- “查询合同回款状态”Step：配置智客客户和企企应收合同 ID，并绑定 Trigger 输出的 `receiptId`、`externalTenantId`。它按客户在用负责人的企企身份实时查询，输出“部分回款”“已结清”“单据当前不适用”或“客户或负责人未映射”；权限、查询和金额错误使执行失败。

可在“部分回款”“已结清”出口连接智客通知节点，组成收款单生效后的回款提醒。节点仅处理同一客户、单合同、相同币种及两位小数的正向回款；ERP 单据生效不证明银行到账。安装后须核对真实 Receipt/ArContract 字段与负责人权限，并验证 ERP 事件、工作流执行和提醒结果，再交付使用。客户双向同步开关不负责启用这些工作流。

## 开发验证

执行 `npm install`、`npm test`、`npm run typecheck`、`npm run build`。企企请求客户端位于本项目 `packages/qiqi-openapi`，按 `file:` 依赖安装；服务端直接导入 `@77-zhike/qiqi-openapi@0.1.0` 的包根入口，由支持白名单的 SDK 静态合并到 Bundle，不生成 vendor 源码。白名单属于 SDK，不是 App 自报的权限；Node builtin、CommonJS、动态 import、未获准间接依赖和路径越界仍禁止。

`npm run upload`、`npm run dev` 和真实企企写入会改变目标环境，执行前确认 App 绑定、Connection、租户和数据范围。本模板不会复制标准源原有的安装、Connection、Link、凭据或租户绑定。
