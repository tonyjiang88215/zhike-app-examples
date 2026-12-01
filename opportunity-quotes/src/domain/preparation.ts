/** 尚未形成报价的当前成员任务；需求正文和附件保留在平台会话，不复制消息。 */
export type QuotePreparation = { schemaVersion: 1; scenario: string; /** 每轮需求更新的随机版本；不是递增序号或KV锁。 */ revision: string; opportunityId: string; /** 开始准备时旧单份草稿的摘要；null表示当时没有草稿。采用不得覆盖后来变化的工作。 */ previousDraftHash: string | null; updatedAt: string; /** 先登记采用依据，再写草稿；未知返回重试回读原结果。 */ adoption?: { operationKey: string; requestHash: string; targetHash: string } };

export async function preparationHash(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
