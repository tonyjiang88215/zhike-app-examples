import { useEffect, useState } from 'react';
import { definePage, Destinations, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM, Stack, Typography, ZhikeLink } from '@77-zhike/app-sdk/ui';
import quoteDocument from '../../../server/functions/quote-document.server';
import { CustomerDocument } from '../../components/CustomerDocument.js';
import type { PublicDocument } from '../../../domain/quote.js';
import styles from '../../workbench.css?inline';
function DocumentPage({ params }: PageProps) {
  const [result, setResult] = useState<{ saved: boolean; document: PublicDocument } | null>(null), [error, setError] = useState('');
  useEffect(() => {
    let active = true; setResult(null); setError('');
    quoteDocument({ ...(params.planId ? { planId: params.planId } : {}), ...(params.recordId ? { recordId: params.recordId } : {}) })
      .then(value => { if (active) setResult(value as unknown as { saved: boolean; document: PublicDocument }); }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : '报价读取失败。'); });
    return () => { active = false; };
  }, [params.planId, params.recordId]);
  if (error) return <Typography.Body>{error}</Typography.Body>;
  if (!result) return <Typography.Caption>正在读取准确报价资料…</Typography.Caption>;
  return <Stack gap="medium">
    <Typography.Caption>{result.saved ? '已保存版本 · 查看不会切换工作草稿' : '未保存方案 · 预览不会替换当前工作草稿'}</Typography.Caption>
    <NativeDOM label="完整报价单" styles={styles}><div className="quote-app"><CustomerDocument document={result.document} saved={result.saved} /></div></NativeDOM>
    <ZhikeLink destination={Destinations.appPage('quote-editor', { params: params.planId ? { planId: params.planId } : { recordId: params.recordId!, fromDocument: '1' } })}>进入App编辑并核对保存</ZhikeLink>
  </Stack>;
}
export default definePage({ name: '报价单', variant: 'full', showInNavigation: false, Page: DocumentPage });
