/**
 * 企企 ERP 联调环境的**单一事实来源**。
 *
 * 换联调环境时只改这个文件；其余代码一律从这里 import，不得再写字面量。
 * 四个常量描述同一个环境的四面：
 * - `ERP_ENVIRONMENT_KEY`：写入 LinkSet 外部身份 / 人员映射时的环境键；
 * - `ERP_IDENTITY_URL`：OAuth 凭据兑现后读租户身份（tenant_id / tenant_name）；
 * - `ERP_API_ORIGIN`：业务 API（/v2/list、/v2/add、/v2/update、/v2/delete），
 *   目录、客户主档与 Webhook 订阅（`objectType: 'WebHookDef'`）都在这里。
 * - `ERP_WEB_ORIGIN`：浏览器打开企企单据详情时使用的环境级 Web 入口；它与租户
 *   `cluster_id` 不是同一个概念。域名由 App 模板/部署配置，路径由运行时 identity 动态生成。
 *
 * 测试环境主机名构词规则（`ERP_ENVIRONMENT_KEY` 就是主机前缀，已用 DNS 核对）：
 *   <env>-idps.e7link.com/idps/userinfo
 *   <env>-openapi.e7link.com
 *
 * **地址一律用 https，不要改成 http。** 平台 App 出口层（runner 的 workerd loader）规则是
 * `url.protocol === "https:"` 无条件放行，`http:` 必须精确命中宿主部署的出口例外清单
 * （环境变量 `INTEGRATION_APP_RUNNER_EGRESS_EXCEPTIONS`，App 自己声明不了）。
 * 而且即便过了这层，public-https capability 还要求**解析出的地址是公网地址**，
 * 因此目的地在内网时无论 http/https 都绕不过平台配置 —— 当前这套 `test-clm-*` 两个主机
 * 都解析到公网 ALB（`52.82.x` / `69.234.x`），不存在该问题。
 *
 * 变更记录：
 * - 2026-09-15 由 `release-tx-1` 切到 `release-db-aws-1`，并把 http origin 改为 https。
 * - 2026-09-16 企企侧 Webhook（WebHookDef）从 baseapp 服务迁到 OpenAPI，
 *   原 `ERP_WEBHOOK_MANAGEMENT_URL`（`baseapp` 主机）**已删除**，订阅管理改走 `ERP_API_ORIGIN`。
 * - 2026-09-16 换成 `test-clm-*` 域名（企企侧调整命名：`<env>-<service>.e7link.com`），
 *   环境键随之改为 `test-clm`。老域名的 `openapi` 解析到内网地址、被平台出口拒，
 *   新域名两个主机都在同一个公网 ALB 上，阻塞消除。
 * - 2026-10-10 本地安装接入“标准环境-2026用户大会”，使用 77hub 标准环境地址。
 *   production 是企企侧环境键；不表示 App 已发布到智客生产环境。
 * Developer Console 侧的 OAuth Provider 必须指向同一个环境，否则 token 跨环境使用会被拒。
 */
/**
 * 已持久化 LinkSet 的身份键：人员、部门和客户映射均按此值精确查询。
 * 同一 ERP 环境发布升级时必须保持稳定；修改后旧映射不会迁移或删除，但新版本将查不到它们，
 * 会导致人员授权失败和客户 ERP 数据无法读取。确需切换环境时，应先核对并显式迁移映射。
 */
export const ERP_ENVIRONMENT_KEY = 'production';
export const ERP_IDENTITY_ISSUER = 'https://idps.77hub.com/idps';
export const ERP_IDENTITY_URL = 'https://idps.77hub.com/idps/userinfo';
export const ERP_API_ORIGIN = 'https://openapi.77hub.com';
export const ERP_WEB_ORIGIN = 'https://app2.77hub.com';

/**
 * 让运行中的产物自证用的是哪套环境。
 * 排查「改了代码但行为没变」时，先在日志里看这一条：主机名不对就是产物没更新，
 * 主机名对上了才说明问题在服务侧。只含主机名，不含凭据。
 */
export function describeEnvironment() {
  return {
    environmentKey: ERP_ENVIRONMENT_KEY,
    identityIssuerHost: new URL(ERP_IDENTITY_ISSUER).hostname,
    identityHost: new URL(ERP_IDENTITY_URL).hostname,
    apiHost: new URL(ERP_API_ORIGIN).hostname,
  };
}
