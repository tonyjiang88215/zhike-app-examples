/**
 * 企企 ERP 侧记录"我们（智客）"时使用的**外部系统身份**。三个字段成组出现，缺一不可：
 * `externalSystemCode` + `externalObjectType` + `externalObjectId`。
 *
 * 2026-09-16 由企企开发确认：
 * - 标准对象接口下这三个是**必填**（`/v2/add` 缺失会回 `{"externalSystemCode":"必填",…}`）；
 * - ERP 对 **`(externalObjectType, externalObjectId)` 有唯一约束**，取值必须成对稳定；
 * - WebHookDef（订阅配置）**不是映射关系**，取值固定即可。
 *
 * 两类记录的差别：
 * - **业务记录**（Customer / PublicContact）：`externalObjectId` 是智客侧记录 ID —— 这才是映射关系，
 *   所以同一个 ERP 实体只对应一条智客记录；
 * - **配置记录**（WebHookDef）：不是映射关系，用工作区 ID 作固定值，见 `subscriptions.ts`。
 *
 * 三者必须与 ERP 侧登记的一致：`externalSystemCode` 换成别的值，ERP 会把我们当成"另一个外部系统"，
 * 于是两边数据一致性关系断裂（`reverse.ts` 的防回环判断也依赖它）。
 */
export const ERP_EXTERNAL_SYSTEM_CODE = 'zhike-qiqi-customer-sync';

export const ERP_EXTERNAL_OBJECT_TYPE = {
  account: 'ZhikeAccount',
  contact: 'ZhikeContact',
  webhook: 'ZhikeWebhook',
  preproject: 'ZhikeOpportunityPreproject',
} as const;

export type ErpExternalIdentity = {
  externalSystemCode: string;
  externalObjectType: string;
  externalObjectId: string;
};
