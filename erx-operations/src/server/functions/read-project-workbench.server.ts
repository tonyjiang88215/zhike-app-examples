import { readProjectWorkbench, reader } from '../project-workbench/read.js';
import { readCachedProjectExecution } from '../project-execution-cache.js';
export default async function (input: { projectId: string }) { return readCachedProjectExecution(input, request => readProjectWorkbench(input, reader(request))); }
