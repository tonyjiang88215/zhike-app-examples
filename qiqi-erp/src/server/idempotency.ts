import { createLink, createLinkSet } from './zhike-api.js';

/** 以平台执行 ID 为根；后缀区分批次中的对象和写操作，不使用 attemptId。 */
export async function writeKey(invocationId: string, ...operation: string[]): Promise<string> {
  if (!invocationId) throw new Error('invocation_id_required');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([invocationId, ...operation])));
  return 'invocation:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function invocationLinks(invocationId: string) {
  if (!invocationId) throw new Error('invocation_id_required');
  return {
    createLinkSet: (async (input, options) => createLinkSet(input, { ...options,
      idempotencyKey: await writeKey(invocationId, 'link-set', input.key, input.externalTenantId, input.externalType),
    })) as typeof createLinkSet,
    createLink: (async (setId, input, options) => createLink(setId, input, { ...options,
      idempotencyKey: await writeKey(invocationId, 'link', setId, input.localId),
    })) as typeof createLink,
  };
}
