import { formatQuoteDelta } from '../quote-action-format.js';
import { defineToolRenderer, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { Card, Stack, Typography } from '@77-zhike/app-sdk/ui';
import { formatMoney } from '../../domain/quote.js';
type Result = { status: string; title: string; currency: 'CNY' | 'USD'; totalCents: string; baselineTotalCents?: string; deltaCents?: string;  questions?: string[] };
function Simulation({ result }: ToolRendererProps<Result>) {
  return <Card style={{ width: '100%', maxWidth: '28rem', textAlign: 'left', fontWeight: 400 }}><Stack gap="extraSmall" align="start">
    <Typography.Body>{`${result.title} · 试算`}</Typography.Body>
    <Typography.Caption>未保存 · 尚未采用或发送</Typography.Caption>
    <Typography.Body>{`含税 ${formatMoney(result.totalCents, result.currency)}${result.deltaCents === undefined ? '' : ` · 变化 ${formatQuoteDelta(result.deltaCents, result.currency)}`}`}</Typography.Body>
    {(result.questions ?? []).slice(0, 1).map(question => <Typography.Caption key={question}>{question}</Typography.Caption>)}
  </Stack></Card>;
}
export default defineToolRenderer({ key: 'quote-simulation', Renderer: Simulation });
