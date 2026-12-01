import { defineToolRenderer, Destinations, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { Typography, ZhikeLink } from '@77-zhike/app-sdk/ui';
import { formatMoney } from '../../domain/quote.js';
import type { quoteFacts } from '../../server/quote-action-output.js';
type QuoteDocumentFacts = ReturnType<typeof quoteFacts>;
import { QuoteMiniCard } from '../components/QuoteMiniCard.js';

type Result = { status: string; reused?: boolean; quote?: QuoteDocumentFacts; planId?: string; version?: { recordId: string; savedAt: string }; questions?: string[] };
function QuoteDocument({ result }: ToolRendererProps<Result>) {
  if (!result.quote) return null;
  const destination: Record<string, string> | null = result.planId ? { planId: result.planId } : result.version ? { recordId: result.version.recordId } : null;
  if (!destination) return <Typography.Caption>报价引用不完整，请重新查询。</Typography.Caption>;
  if (result.reused) return <ZhikeLink destination={Destinations.appPage('quote-document-view', { params: destination })}><Typography.Caption>方案内容未变化，查看已有方案 →</Typography.Caption></ZhikeLink>;
  return <QuoteMiniCard title={result.quote.title}
    status={result.version ? '已保存版本 · 不代表已发送' : '未保存方案 · 尚未采用或发送'}
    summary={`含税 ${formatMoney(result.quote.totalCents, result.quote.currency)} · ${result.quote.lines.length}项`}
    destination={Destinations.appPage('quote-document-view', { params: destination })}
    actionLabel={result.version ? '查看报价单' : '查看方案'} />;
}
export default defineToolRenderer({ key: 'quote-document', Renderer: QuoteDocument });
