import { CatalogRecordsError } from '../domain/catalog-records.js';

type Kv = { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> };
const maximum = 8 * 1024 * 1024;
const chunkSize = 48 * 1024;
async function digest(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
}
/** 仅为成员自己的待核对状态分片；正式产品与后台执行始终在 Record/ImportJob。 */
export async function writeCatalogPending(kv: Kv, key: string, value: unknown) {
  const text = JSON.stringify(value), bytes = new TextEncoder().encode(text);
  if (bytes.length > maximum) throw new CatalogRecordsError('本次核对内容超过 8 MiB，请减少本次项目数。');
  if (bytes.length <= chunkSize) return kv.set(key, text);
  const hash = await digest(text);
  let parts = 0;
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(bytes.length, start + chunkSize);
    while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--;
    await kv.set(`${key}:${hash}:${parts++}`, new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, end)));
    start = end;
  }
  // 不可变分片全部成功后才切引用；失败不能暴露半份核对内容。
  await kv.set(key, JSON.stringify({ format: 'catalog-pending-v1', hash, parts, bytes: bytes.length }));
}
export async function readCatalogPending<T>(kv: Kv, key: string): Promise<T | null> {
  const raw = await kv.get(key);
  if (raw === null) return null;
  const value = JSON.parse(raw);
  if (value?.format !== 'catalog-pending-v1') return value as T;
  if (!/^[a-f0-9]{64}$/.test(value.hash) || !Number.isSafeInteger(value.parts) || value.parts < 1 || value.parts > 200 || !Number.isSafeInteger(value.bytes) || value.bytes > maximum) throw new CatalogRecordsError('待核对内容引用不完整，请重新读取资料。');
  let text = '';
  for (let i = 0; i < value.parts; i++) {
    const part = await kv.get(`${key}:${value.hash}:${i}`);
    if (part === null) throw new CatalogRecordsError('待核对内容不完整，请重新读取资料。');
    text += part;
    if (new TextEncoder().encode(text).length > maximum) throw new CatalogRecordsError('待核对内容超过预算。');
  }
  if (new TextEncoder().encode(text).length !== value.bytes || await digest(text) !== value.hash) throw new CatalogRecordsError('待核对内容已变化，请重新读取资料。');
  return JSON.parse(text) as T;
}
