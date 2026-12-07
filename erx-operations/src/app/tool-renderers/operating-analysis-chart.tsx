import { defineToolRenderer } from '@77-zhike/app-sdk/client';
import { ReportChartRenderer } from '../pages/operating-workbench/OperatingReportTools.js';

export default defineToolRenderer({ key: 'operating-analysis-chart', Renderer: ReportChartRenderer });
