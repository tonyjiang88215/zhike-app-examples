import { defineToolRenderer, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { isReportMiniCard } from '../../shared/operating-report.js';
import { OperatingReportCard } from '../pages/operating-workbench/OperatingReportCard.js';

export default defineToolRenderer({
  key: 'operating-management-report',
  Renderer: ({ result }: ToolRendererProps) => (isReportMiniCard(result) ? <OperatingReportCard report={result} /> : null),
});
