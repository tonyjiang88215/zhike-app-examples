import { readOperatingWorkbench } from '../customer-operations/workbench.js';
export default async function(input: { recordId?: string }) { return readOperatingWorkbench(input); }
