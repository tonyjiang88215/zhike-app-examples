/** 解析由 `queryErpList` 生成的 `/erx/api/v1/graphql` 查询字符串，供测试桩统一匹配与断言。 */
function parseSelectionFields(raw) {
  const fields = [];
  let i = 0;
  const skipWs = () => {
    while (i < raw.length && /[\s,]/.test(raw[i])) i++;
  };
  const readIdent = () => {
    const start = i;
    while (i < raw.length && /[A-Za-z0-9_]/.test(raw[i])) i++;
    return raw.slice(start, i);
  };
  while (i < raw.length) {
    skipWs();
    if (i >= raw.length) break;
    const name = readIdent();
    if (!name) break;
    skipWs();
    if (raw[i] === '{') {
      i++;
      const start = i;
      let depth = 1;
      while (i < raw.length && depth > 0) {
        if (raw[i] === '{') depth++;
        else if (raw[i] === '}') depth--;
        if (depth > 0) i++;
      }
      const inner = raw.slice(start, i);
      i++;
      fields.push({ fieldName: name, fields: parseSelectionFields(inner) });
    } else {
      fields.push(name);
    }
  }
  return fields;
}

function findRowsCall(q) {
  const m = /\brows:\s*([A-Za-z0-9_]+)\s*\(/.exec(q);
  if (!m) return null;
  const objectType = m[1];
  let idx = m.index + m[0].length;
  const argsStart = idx;
  let depth = 1;
  let inString = false;
  let escaped = false;
  while (idx < q.length && depth > 0) {
    const ch = q[idx];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else {
      if (ch === '"') inString = true;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    if (depth > 0) idx++;
  }
  if (depth !== 0) return null;
  const argsText = q.slice(argsStart, idx);
  const afterArgs = q.slice(idx + 1);
  const braceMatch = afterArgs.match(/^\s*\{/);
  if (!braceMatch) return null;
  const selStart = idx + 1 + braceMatch[0].length;
  return { objectType, argsText, selStart };
}

export function parseGraphqlListQuery(body) {
  const q = String(body?.query ?? '');
  const variables = body?.variables && typeof body.variables === 'object' ? body.variables : {};
  const rowsCall = findRowsCall(q);
  const objectType = rowsCall?.objectType ?? '';
  const argsText = rowsCall?.argsText ?? '';
  const critMatch = argsText.match(/criteriaStr:\s*"((?:[^"\\]|\\.)*)"/);
  const criteriaStr = critMatch ? JSON.parse(`"${critMatch[1]}"`) : '';
  const firstMatch = argsText.match(/firstResult:\s*(\d+)/);
  const maxMatch = argsText.match(/maxResult:\s*(\d+)/);
  const orderMatch = argsText.match(/orderBy:\s*"((?:[^"\\]|\\.)*)"/);
  const sortsMatch = argsText.match(/sorts:\s*\[([^\]]*)\]/);
  const sorts = [];
  if (sortsMatch) {
    const itemRe = /\{\s*name:\s*"((?:[^"\\]|\\.)*)"\s*,\s*isDesending:\s*(true|false)\s*\}/g;
    let sm;
    while ((sm = itemRe.exec(sortsMatch[1])) !== null) {
      sorts.push({ name: JSON.parse(`"${sm[1]}"`), isDesending: sm[2] === 'true' });
    }
  }
  const derivedOrderBy = orderMatch
    ? JSON.parse(`"${orderMatch[1]}"`)
    : (sorts.length > 0 ? sorts.map(s => `${s.name} ${s.isDesending ? 'desc' : 'asc'}`).join(', ') : null);
  let selection = '';
  if (rowsCall) {
    let idx = rowsCall.selStart;
    let depth = 1;
    const start = idx;
    while (idx < q.length && depth > 0) {
      if (q[idx] === '{') depth++;
      else if (q[idx] === '}') depth--;
      if (depth > 0) idx++;
    }
    selection = q.slice(start, idx).trim();
  }
  return {
    objectType,
    criteriaStr,
    variables,
    orderBy: derivedOrderBy,
    sorts,
    firstResult: firstMatch ? Number(firstMatch[1]) : 0,
    maxResult: maxMatch ? Number(maxMatch[1]) : 100,
    selection,
    fields: parseSelectionFields(selection),
  };
}

export function gqlListResult(list, total = Array.isArray(list) ? list.length : 0) {
  return { rows: list, total: { count: total } };
}

export function v1Ok(data, requestId = 'req-test') {
  return Response.json({ success: true, data, requestId });
}

export function v1Error(code, subCode, message, status = 400, extra = {}) {
  return Response.json(
    {
      success: false,
      requestId: extra.requestId ?? 'req-err',
      error: {
        code,
        ...(subCode ? { subCode } : {}),
        message,
        ...extra,
      },
    },
    { status },
  );
}
