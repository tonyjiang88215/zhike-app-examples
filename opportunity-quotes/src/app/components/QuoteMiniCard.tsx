import { Destinations } from '@77-zhike/app-sdk/client';
import { Card, Stack, Typography, ZhikeLink } from '@77-zhike/app-sdk/ui';

/** 聊天只保留业务摘要和一个准确页面入口，完整内容由App页面承载。 */
export function QuoteMiniCard({ title, status, summary, destination, actionLabel }: {
  title: string; status: string; summary: string;
  destination: ReturnType<typeof Destinations.appPage>; actionLabel: string;
}) {
  return <ZhikeLink destination={destination}><Card style={{ width: '100%', maxWidth: '28rem', textAlign: 'left', fontWeight: 400, color: 'var(--foreground)', overflowWrap: 'anywhere' }}>
    <Stack gap="extraSmall" align="start">
      <Typography.Body>{title.length > 64 ? `${title.slice(0, 64)}…` : title}</Typography.Body>
      <Typography.Caption>{status}</Typography.Caption>
      <Typography.Body>{summary}</Typography.Body>
      <Typography.Caption>{`${actionLabel} →`}</Typography.Caption>
    </Stack>
  </Card></ZhikeLink>;
}
