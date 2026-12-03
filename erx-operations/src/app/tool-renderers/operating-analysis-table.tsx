import { defineToolRenderer } from '@77-zhike/app-sdk/client';
import { ReportTableRenderer } from '../pages/operating-workbench/OperatingReportTools.js';

export default defineToolRenderer({ key: 'operating-analysis-table', Renderer: ReportTableRenderer });
