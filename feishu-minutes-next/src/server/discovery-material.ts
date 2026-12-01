import { kv } from '@77-zhike/app-sdk/server';
import { hash, idempotentWriteRetryWindowMs, installationRequest } from './crm.js';
import { readMinuteTranscriptWithRequest, type FeishuRequest } from './feishu.js';
import { normalizeMinuteTranscript } from './minute-transcript.js';

export type DiscoveryFile = { fileId: string; name: string; mimeType: string };

/** 文件只上传一次；执行者是 App，所有者是经飞书身份及 Link 复核的成员。 */
export async function prepareDiscoveryFile(member: string, source: string, send: FeishuRequest,
  ownerOpenId: string, chargeOutbound: () => boolean): Promise<DiscoveryFile> {
  const key = `feishu-discovery-material:${await hash(JSON.stringify([member, source]))}`;
  const saved = await kv.get(`${key}:file`);
  if (saved) return JSON.parse(saved) as DiscoveryFile;
  const minute = await readMinuteTranscriptWithRequest(send, source, ownerOpenId);
  const text = normalizeMinuteTranscript(minute.transcript);
  const bytes = new Blob(['\ufeff', text], { type: 'text/plain' });
  const claim = { hash: await hash(text), createdAt: Date.now() };
  await kv.setIfAbsent(key, JSON.stringify(claim));
  const frozen = JSON.parse((await kv.get(key))!) as typeof claim;
  if (frozen.hash !== claim.hash || Date.now() - frozen.createdAt >= idempotentWriteRetryWindowMs) {
    throw new Error('feishu_discovery_material_reconciliation_required');
  }
  if (!chargeOutbound()) throw new Error('feishu_discovery_outbound_budget');
  const form = new FormData();
  form.set('file', bytes, `飞书妙记-${minute.token}.txt`);
  const file = await installationRequest<DiscoveryFile>(`/files?ownerMemberId=${encodeURIComponent(member)}`, form, `${key}:upload`);
  if (!file.fileId || !file.name || file.mimeType !== 'text/plain') throw new Error('feishu_discovery_upload_invalid');
  await kv.setIfAbsent(`${key}:file`, JSON.stringify(file));
  return JSON.parse((await kv.get(`${key}:file`))!) as DiscoveryFile;
}
