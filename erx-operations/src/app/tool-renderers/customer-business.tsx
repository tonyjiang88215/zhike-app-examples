import { defineToolRenderer, Destinations, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { Grid, Stack, Typography, ZhikeLink } from '@77-zhike/app-sdk/ui';
import type { projectCustomerBusiness } from '../../server/customer-business-action.js';

type Result = ReturnType<typeof projectCustomerBusiness> | { status: 'needs-selection' | 'not-found' };
const money = (value: number, currency: string) => `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ${currency}`;

function CustomerBusinessRenderer({ result }: ToolRendererProps<Result>) {
  if (result.status !== 'ready') {
    return (
      <Typography.Caption>
        {result.status === 'not-visible'
          ? '当前人员没有可见的企企经营数据。'
          : result.status === 'not-found'
            ? '没有找到匹配的企企客户。'
            : '请先确认要分析的企企客户。'}
      </Typography.Caption>
    );
  }
  return (
    <Stack gap="small">
      <Typography.Title variant="small">{`${result.customer.name} · 回款概况`}</Typography.Title>
      <Typography.Caption>企企 ERP · 合同与回款</Typography.Caption>
      <Grid maxColumns={3} minColumnWidth="small" gap="small">
        <Stack gap="none"><Typography.Caption>合同金额</Typography.Caption><Typography.Body>{money(result.contractAmount, result.currencyCode)}</Typography.Body></Stack>
        <Stack gap="none"><Typography.Caption>已收款</Typography.Caption><Typography.Body>{money(result.receivedAmount, result.currencyCode)}</Typography.Body></Stack>
        <Stack gap="none"><Typography.Caption>待收款</Typography.Caption><Typography.Body>{money(result.outstandingAmount, result.currencyCode)}</Typography.Body></Stack>
      </Grid>
      {result.overdueAmount > 0 && <Typography.Body>已逾期 {money(result.overdueAmount, result.currencyCode)}</Typography.Body>}
      <Typography.Caption>成本来源不完整，不代表完整客户利润。</Typography.Caption>
      <Typography.Caption>
        <ZhikeLink destination={Destinations.appPage('operating-workbench', { params: { customerId: result.customer.recordId } })}>
          在企业经营工作台查看四页签穿透
        </ZhikeLink>
      </Typography.Caption>
    </Stack>
  );
}

export default defineToolRenderer({ key: 'customer-business', Renderer: CustomerBusinessRenderer });
