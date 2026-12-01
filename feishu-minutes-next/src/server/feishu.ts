const api = 'https://open.feishu.cn/open-apis';
const maxBytes = 120 * 1024;

async function request(path: string, accessToken: string | null, body?: object, method = body ? 'POST' : 'GET'): Promise<string> {
  const response = await fetch(api + path, {
    method,
    headers: { ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...(body ? { 'content-type': 'application/json; charset=utf-8' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  }).catch(() => { throw new Error('feishu_request_unavailable'); });
  return readFeishuResponse(response);
}

export async function readFeishuResponse(response: Response) {
  if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('feishu_response_too_large');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new Error('feishu_response_too_large');
  const text = new TextDecoder().decode(bytes);
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? 'feishu_permission_denied' : 'feishu_request_failed');
  return text;
}

function envelope<T>(text: string) {
  let body: { code?: unknown; data?: T } | null;
  try { body = JSON.parse(text); } catch { throw new Error('feishu_response_invalid'); }
  if (body?.code === 2091005) throw new Error('feishu_permission_denied');
  if (body?.code !== 0) throw new Error('feishu_request_failed');
  return body;
}

function data<T>(text: string): T {
  const value = envelope<T>(text).data;
  if (!value) throw new Error('feishu_request_failed');
  return value;
}

export type FeishuRequest = (path: string, body?: object) => Promise<{ text: string; scanRef: string | null }>;

function parseIdentity(text: string) {
  const identity = data<{ open_id?: unknown; tenant_key?: unknown }>(text);
  if (typeof identity.open_id !== 'string' || !/^ou_[A-Za-z0-9_-]{1,128}$/.test(identity.open_id)
    || typeof identity.tenant_key !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(identity.tenant_key)) {
    throw new Error('feishu_identity_invalid');
  }
  return { openId: identity.open_id, tenantKey: identity.tenant_key };
}

export async function readIdentity(accessToken: string) {
  return parseIdentity(await request('/authen/v1/user_info', accessToken));
}

export async function readIdentityWithRequest(send: FeishuRequest) {
  return parseIdentity((await send('/authen/v1/user_info')).text);
}

export const feishuOpenIdPattern = /^ou_[A-Za-z0-9_-]{1,128}$/;
export const feishuTenantKeyPattern = /^[A-Za-z0-9_-]{1,128}$/;
export const feishuAppIdPattern = /^cli_[a-zA-Z0-9]{1,100}$/;

export async function fetchTenantToken(appId: string, secret: string) {
  const result = envelope(await request('/auth/v3/tenant_access_token/internal', null, {
    app_id: appId, app_secret: secret,
  })) as { tenant_access_token?: unknown };
  if (typeof result.tenant_access_token !== 'string' || !result.tenant_access_token) {
    throw new Error('feishu_response_invalid');
  }
  return result.tenant_access_token;
}

export async function readTenantKey(accessToken: string) {
  const result = data<{ tenant?: { tenant_key?: unknown } }>(await request('/tenant/v2/tenant/query', accessToken));
  const key = result.tenant?.tenant_key;
  if (typeof key !== 'string' || !feishuTenantKeyPattern.test(key)) throw new Error('feishu_identity_invalid');
  return key;
}

export async function sendConnectionCard(accessToken: string, openId: string, url: string, uuid: string) {
  const message = data<{ message_id?: string }>(await request('/im/v1/messages?receive_id_type=open_id', accessToken, {
    receive_id: openId,
    msg_type: 'interactive',
    uuid,
    content: JSON.stringify({
      header: { title: { tag: 'plain_text', content: '连接我的飞书' }, template: 'blue' },
      elements: [
        { tag: 'div', text: { tag: 'lark_md', content: '在智客应用的连接页完成本人连接，再回到原记录继续预约或导入。' } },
        { tag: 'action', actions: [{ tag: 'button', text: { tag: 'plain_text', content: '连接飞书' }, type: 'primary', url }] },
      ],
    }),
  }));
  if (!message.message_id) throw new Error('feishu_response_invalid');
}

export async function lookupFeishuMembers(accessToken: string, mobiles: string[], emails: string[]) {
  type ContactMatch = { user_id?: string; mobile?: string; email?: string; status?: {
    is_activated?: boolean; is_exited?: boolean; is_frozen?: boolean; is_resigned?: boolean; is_unjoin?: boolean;
  } };
  const result = data<{ user_list?: ContactMatch[] }>(await request('/contact/v3/users/batch_get_id?user_id_type=open_id',
    accessToken, { mobiles, emails, include_resigned: false }));
  if (!Array.isArray(result.user_list)) throw new Error('feishu_response_invalid');
  return result.user_list;
}

type DirectoryUser = { open_id?: string; name?: string; mobile?: string; email?: string; enterprise_email?: string;
  status?: { is_activated?: boolean; is_exited?: boolean; is_frozen?: boolean; is_resigned?: boolean; is_unjoin?: boolean } };

function activeDirectoryUser(user: DirectoryUser | undefined) {
  if (!user?.open_id || !feishuOpenIdPattern.test(user.open_id) || !user.name?.trim()) return null;
  const status = user.status;
  if (status && (status.is_activated === false || status.is_exited || status.is_frozen || status.is_resigned || status.is_unjoin)) return null;
  return { openId: user.open_id, name: user.name.trim(), mobile: user.mobile ?? '', email: user.enterprise_email ?? user.email ?? '' };
}

export async function readDirectoryUser(accessToken: string, openId: string) {
  const result = data<{ user?: DirectoryUser }>(await request(`/contact/v3/users/${encodeURIComponent(openId)}?user_id_type=open_id`, accessToken));
  return activeDirectoryUser(result.user);
}

export async function readDirectoryUsers(accessToken: string, openIds: readonly string[]) {
  const path = '/contact/v3/users/batch?user_id_type=open_id';
  const maxBatchSize = 50;
  // Runner 同时限制公网请求 URL 的长度，长 ID 需要提前拆批。
  const maxUrlLength = 2048;
  const users: NonNullable<ReturnType<typeof activeDirectoryUser>>[] = [];
  const readBatch = async (batch: string[], batchPath: string) => {
    const result = data<{ items?: DirectoryUser[] }>(await request(batchPath, accessToken));
    const people = new Map((result.items ?? []).flatMap(user => {
      const person = activeDirectoryUser(user);
      return person ? [[person.openId, person] as const] : [];
    }));
    for (const id of batch) {
      const person = people.get(id);
      if (person) users.push(person);
    }
  };
  let batch: string[] = [];
  let batchPath = path;
  for (const id of new Set(openIds)) {
    const param = `&user_ids=${encodeURIComponent(id)}`;
    if (batch.length === maxBatchSize || api.length + batchPath.length + param.length > maxUrlLength) {
      await readBatch(batch, batchPath);
      batch = [];
      batchPath = path;
    }
    batch.push(id);
    batchPath += param;
  }
  if (batch.length) await readBatch(batch, batchPath);
  return users;
}

export async function readDirectoryScope(accessToken: string, cursor?: string) {
  const query = new URLSearchParams({ page_size: '20', user_id_type: 'open_id', department_id_type: 'open_department_id' });
  if (cursor) query.set('page_token', cursor);
  const result = data<{ user_ids?: string[]; department_ids?: string[]; has_more?: boolean; page_token?: string }>(
    await request(`/contact/v3/scopes?${query}`, accessToken),
  );
  return { users: (result.user_ids ?? []).filter(id => feishuOpenIdPattern.test(id)), departments: result.department_ids ?? [],
    next: result.has_more ? result.page_token ?? null : null };
}

export async function readDepartmentUsers(accessToken: string, department: string, cursor?: string) {
  const query = new URLSearchParams({ department_id: department, department_id_type: 'open_department_id', user_id_type: 'open_id', page_size: '20' });
  if (cursor) query.set('page_token', cursor);
  const result = data<{ items?: DirectoryUser[]; has_more?: boolean; page_token?: string }>(
    await request(`/contact/v3/users/find_by_department?${query}`, accessToken),
  );
  return { items: (result.items ?? []).flatMap(user => { const person = activeDirectoryUser(user); return person ? [person] : []; }),
    next: result.has_more ? result.page_token ?? null : null };
}

export async function readChildDepartments(accessToken: string, department: string, cursor?: string) {
  const query = new URLSearchParams({ department_id_type: 'open_department_id', page_size: '20', fetch_child: 'true' });
  if (cursor) query.set('page_token', cursor);
  const result = data<{ items?: { open_department_id?: string; name?: string }[]; has_more?: boolean; page_token?: string }>(
    await request(`/contact/v3/departments/${encodeURIComponent(department)}/children?${query}`, accessToken),
  );
  return { items: (result.items ?? []).flatMap(item => item.open_department_id ? [{ id: item.open_department_id, name: item.name ?? '' }] : []),
    next: result.has_more ? result.page_token ?? null : null };
}

export async function reserveMeeting(accessToken: string, topic: string, endsAt: number, ownerId?: string) {
  const { reserve } = data<{ reserve?: { id?: string; meeting_no?: string; url?: string } }>(
    await request('/vc/v1/reserves/apply?user_id_type=open_id', accessToken, {
      end_time: String(Math.floor(endsAt / 1000)),
      ...(ownerId ? { owner_id: ownerId } : {}),
      meeting_settings: { topic, meeting_initial_type: 1, auto_record: true },
    }),
  );
  if (!reserve?.id || !/^\d{1,30}$/.test(reserve.id) || !reserve.meeting_no || !/^\d{9}$/.test(reserve.meeting_no)
    || reserve.url !== `https://vc.feishu.cn/j/${reserve.meeting_no}`) throw new Error('feishu_response_invalid');
  return { reserveId: reserve.id, meetingNo: reserve.meeting_no, url: reserve.url };
}

export async function cancelMeeting(accessToken: string, reserveId: string) {
  envelope(await request(`/vc/v1/reserves/${encodeURIComponent(reserveId)}`, accessToken, undefined, 'DELETE'));
}

export function minuteToken(source: string) {
  const value = source.trim();
  if (/^[A-Za-z0-9]{24}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const token = /^\/minutes\/([A-Za-z0-9]{24})\/?$/.exec(url.pathname)?.[1];
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && token
      && (url.hostname === 'feishu.cn' || url.hostname.endsWith('.feishu.cn'))) return token;
  } catch { /* 无效来源统一使用固定错误。 */ }
  throw new Error('feishu_minute_source_invalid');
}

export async function searchMinutes(accessToken: string, ownerOpenId: string, query: string, pageToken?: string) {
  const day = 86_400_000;
  const offset = 8 * 3_600_000;
  // 按北京时间包含今天和前六天；日内翻页保持相同查询范围。
  const today = Math.floor((Date.now() + offset) / day) * day - offset;
  return searchMinutesInWindow(accessToken, ownerOpenId, {
    createdFrom: today - 6 * day,
    createdThrough: today + day - 1000,
    query,
    pageToken,
  });
}

type MinuteSearchWindow = {
  // 妙记创建时间的起止边界，使用 Unix 毫秒时间戳。
  createdFrom: number;
  createdThrough: number;
  query?: string;
  pageToken?: string;
};

function minuteSearch(ownerOpenId: string, options: MinuteSearchWindow) {
  if (!feishuOpenIdPattern.test(ownerOpenId)) throw new Error('feishu_identity_invalid');
  const { createdFrom, createdThrough, query, pageToken } = options;
  const startTime = new Date(createdFrom);
  const endTime = new Date(createdThrough);
  if (!Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || createdFrom > createdThrough) {
    throw new Error('feishu_minute_search_window_invalid');
  }
  const params = new URLSearchParams({ page_size: '15', user_id_type: 'open_id' });
  if (pageToken) params.set('page_token', pageToken);
  const body = {
    filter: { owner_ids: [ownerOpenId], create_time: {
      start_time: startTime.toISOString(), end_time: endTime.toISOString(),
    } },
    sorter: 'create_time_desc',
    ...(query ? { query } : {}),
  };
  return { path: `/minutes/v1/minutes/search?${params}`, body };
}

type SearchItem = { token?: unknown; display_info?: unknown };
type SearchResult = { items?: SearchItem[]; has_more?: boolean; page_token?: string };

function minuteItems(items: SearchItem[]) {
  return items.flatMap(item => {
    if (typeof item?.token !== 'string' || !/^[A-Za-z0-9]{24}$/.test(item.token)) return [];
    const display = typeof item.display_info === 'string'
      ? item.display_info.replace(/<[^>]*>|&lt;\/?(?:b|em|strong)&gt;/gi, '').trim() : '';
    const label = display.split(/\s+(?:关键词|所有者|开始时间|时长)[:：]/, 1)[0]?.trim().slice(0, 160);
    // 搜索卡片的展示时间仅供选择；归档仍从转写页眉取会议时间。
    const startedAt = /(?:^|\s)开始时间[:：]\s*(\d{4}[.-]\d{2}[.-]\d{2} \d{2}:\d{2})(?::\d{2})?/.exec(display)?.[1];
    const duration = /(?:^|\s)时长[:：]\s*((?:\d{1,3}\s*(?:小时|分钟?|秒)\s*){1,3})/.exec(display)?.[1]?.trim();
    return [{ source: item.token, label: label || '飞书妙记', ...(startedAt ? { startedAt } : {}), ...(duration ? { duration } : {}) }];
  });
}

export async function searchMinutesInWindow(accessToken: string, ownerOpenId: string, options: MinuteSearchWindow) {
  const { path, body } = minuteSearch(ownerOpenId, options);
  const result = data<SearchResult>(await request(path, accessToken, body));
  const items = minuteItems(Array.isArray(result.items) ? result.items : []);
  return { items, nextPage: result.has_more && typeof result.page_token === 'string' ? result.page_token : null };
}

export async function searchMinutesWithRequest(send: FeishuRequest, ownerOpenId: string, options: MinuteSearchWindow) {
  const { path, body } = minuteSearch(ownerOpenId, options);
  const { text, scanRef } = await send(path, body);
  const result = data<SearchResult>(text);
  if (!Array.isArray(result.items) || typeof result.has_more !== 'boolean'
    || (result.has_more && !(typeof result.page_token === 'string' && result.page_token.trim()))) {
    throw new Error('feishu_discovery_page_invalid');
  }
  const items = minuteItems(result.items);
  if (items.length !== result.items.length) throw new Error('feishu_discovery_page_invalid');
  return { items, nextPage: result.has_more ? result.page_token! : null, scanRef };
}

export function transcriptRecordingTime(transcript: string): { startsAt: string; endsAt: string | null } | null {
  const header = transcript.split('\n', 1)[0]?.trim() ?? '';
  // 只使用中国飞书导出正文的录制页眉。妙记创建时间不等于会议开始时间。
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) CST\s*\|\s*(?:(\d{1,3})\s*小时\s*)?(?:(\d{1,2})\s*分钟?\s*)?(?:(\d{1,2})\s*秒)?$/.exec(header);
  if (!match || !match.slice(3).some(Boolean)) return null;
  const clock = `${match[1]}T${match[2]}`;
  const offset = 8 * 3600_000;
  const started = Date.parse(`${clock}+08:00`);
  if (!Number.isFinite(started) || new Date(started + offset).toISOString().slice(0, 19) !== clock) return null;
  const [, , , hours, minutes, seconds] = match;
  const duration = (Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0)) * 1000;
  return { startsAt: new Date(started).toISOString(), endsAt: duration ? new Date(started + duration).toISOString() : null };
}

export async function readMinuteMetadata(source: string, accessToken: string, expectedOwnerOpenId?: string) {
  return readMinuteMetadataWithRequest(async path => ({ text: await request(path, accessToken), scanRef: null }),
    source, expectedOwnerOpenId);
}

async function readMinuteMetadataWithRequest(send: FeishuRequest, source: string, expectedOwnerOpenId?: string) {
  const token = minuteToken(source);
  const { minute } = data<{ minute?: { token?: string; title?: string; owner_id?: string } }>(
    (await send(`/minutes/v1/minutes/${token}?user_id_type=open_id`)).text,
  );
  if (minute?.token !== token || typeof minute.title !== 'string') throw new Error('feishu_response_invalid');
  if (expectedOwnerOpenId && minute.owner_id !== expectedOwnerOpenId) throw new Error('feishu_minute_owner_mismatch');
  return { token, title: minute.title.slice(0, 500) };
}

export async function readMinuteTranscript(source: string, accessToken: string, expectedOwnerOpenId?: string) {
  return readMinuteTranscriptWithRequest(async path => ({ text: await request(path, accessToken), scanRef: null }),
    source, expectedOwnerOpenId);
}

export async function readMinuteTranscriptWithRequest(send: FeishuRequest, source: string, expectedOwnerOpenId?: string) {
  const { token, title } = await readMinuteMetadataWithRequest(send, source, expectedOwnerOpenId);
  const transcript = (await send(
    `/minutes/v1/minutes/${token}/transcript?need_speaker=true&need_timestamp=true&file_format=txt`,
  )).text;
  if (transcript.trimStart().startsWith('{')) {
    let json: unknown;
    try { json = JSON.parse(transcript); } catch { /* 转写正文也可能以花括号开头。 */ }
    if (json && typeof json === 'object' && 'code' in json) {
      if (json.code === 2091005) throw new Error('feishu_permission_denied');
      throw new Error('feishu_request_failed');
    }
  }
  if (!transcript.trim()) throw new Error('feishu_transcript_empty');
  return { token, title, transcript };
}

export async function readMinute(source: string, accessToken: string) {
  const { title, transcript } = await readMinuteTranscript(source, accessToken);
  return { title, preview: transcript.slice(0, 12000), totalCharacters: transcript.length };
}
