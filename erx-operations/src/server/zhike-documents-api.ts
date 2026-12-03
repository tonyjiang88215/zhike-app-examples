import { ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';
import { ZHIKE_OPEN_API_BASE } from './platform-endpoints.js';

function currentUserToken() {
  return (globalThis as { ZHIKE_CURRENT_USER_TOKEN?: string }).ZHIKE_CURRENT_USER_TOKEN ?? ZHIKE_CURRENT_USER_TOKEN;
}

/** 按当前成员个人令牌保存私有 HTML 经营分析报告文档；严禁回退机器 Token，不触碰任何 CRM 对象。 */
export async function createHtmlReportDocument(document: unknown): Promise<{
  artifactId: string;
  title: string;
  summary: string;
  created: boolean;
}> {
  const userToken = currentUserToken();
  if (!userToken) {
    throw new Error('report_current_user_required');
  }
  const response = await fetch(`${ZHIKE_OPEN_API_BASE}/documents/html-reports`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${userToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(document),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { code?: string } | null;
    throw new Error(body?.code ?? 'report_document_publish_failed');
  }
  return await response.json() as { artifactId: string; title: string; summary: string; created: boolean };
}
