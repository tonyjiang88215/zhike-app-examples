import { readProjectFinance } from '../project-workbench/finance.js';
export default async function (input: { projectId: string }) { return readProjectFinance(input); }
