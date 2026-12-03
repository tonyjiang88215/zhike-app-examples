/**
 * 智客标准逻辑地址，与企企环境地址分开维护。
 *
 * 这两个文件是 `src/` 里**唯二**允许出现绝对主机名的地方，`tests/erp-environment.test.mjs`
 * 有守卫测试强制这一点。智客地址跨环境固定，由 Runtime 路由到当前主服务；
 * 企企的环境地址在 environment.ts 中配置，其余代码一律 import。
 */
/** Runtime 识别此逻辑 origin；使用产品公网域名会绕过内网路由。 */
export const ZHIKE_API_ORIGIN = 'https://api-clm.77hub.com';
/** 产品 OpenAPI 基址：所有 `/v1/...` 业务接口（records / webhooks / objects…）都挂在这里。 */
export const ZHIKE_OPEN_API_BASE = `${ZHIKE_API_ORIGIN}/v1`;
