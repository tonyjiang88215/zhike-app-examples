export type EventVerificationConfig = {
  appId: string;
  tenantKey: string;
  verificationToken: string;
  encryptKey?: string;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const rejected = () => new Error('feishu_event_rejected');

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw rejected();
  return value as Record<string, unknown>;
}

function equal(left: unknown, right: string): boolean {
  if (typeof left !== 'string' || left.length !== right.length) return false;
  let different = 0;
  for (let index = 0; index < left.length; index++) different |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return different === 0;
}

async function decrypt(encrypted: string, secret: string) {
  const bytes = Uint8Array.from(atob(encrypted), char => char.charCodeAt(0));
  if (bytes.length < 32 || bytes.length % 16 !== 0) throw rejected();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  const key = await crypto.subtle.importKey('raw', digest, 'AES-CBC', false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: bytes.slice(0, 16) }, key, bytes.slice(16));
  return object(JSON.parse(decoder.decode(plaintext)));
}

async function verifySignature(raw: Uint8Array, headers: Headers, secret: string) {
  const timestamp = headers.get('x-lark-request-timestamp');
  const nonce = headers.get('x-lark-request-nonce');
  if (!timestamp || !/^\d{10}$/.test(timestamp) || !nonce || !/^[A-Za-z0-9_-]{1,128}$/.test(nonce)
    || Math.abs(Date.now() - Number(timestamp) * 1000) > 300_000) throw rejected();
  const prefix = encoder.encode(timestamp + nonce + secret);
  const signed = new Uint8Array(prefix.length + raw.length);
  signed.set(prefix);
  signed.set(raw, prefix.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', signed));
  const expected = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (!equal(headers.get('x-lark-signature'), expected)) throw rejected();
}

export async function verifyFeishuDelivery(raw: Uint8Array, headers: Headers, config: EventVerificationConfig) {
  if (!raw.length || raw.length > 128 * 1024) throw rejected();
  const envelope = object(JSON.parse(decoder.decode(raw)));
  let body = envelope;
  if (config.encryptKey) {
    if (typeof envelope.encrypt !== 'string') throw rejected();
    body = await decrypt(envelope.encrypt, config.encryptKey);
    // 飞书的地址校验使用 challenge 和 Token。业务投递必须同时验证原始字节签名。
    if (body.type !== 'url_verification' || headers.has('x-lark-signature')) {
      await verifySignature(raw, headers, config.encryptKey);
    }
  } else if (Object.hasOwn(envelope, 'encrypt')) throw rejected();

  if (body.type === 'url_verification') {
    if (!equal(body.token, config.verificationToken) || typeof body.challenge !== 'string'
      || !body.challenge || body.challenge.length > 1024) throw rejected();
    return { kind: 'challenge' as const, challenge: body.challenge };
  }
  const header = object(body.header);
  if (body.schema !== '2.0' || header.app_id !== config.appId || header.tenant_key !== config.tenantKey
    || !equal(header.token, config.verificationToken) || typeof header.event_id !== 'string'
    || !/^[A-Za-z0-9_-]{1,128}$/.test(header.event_id) || typeof header.event_type !== 'string') throw rejected();
  return { kind: 'event' as const, eventId: header.event_id, eventType: header.event_type, event: object(body.event) };
}
