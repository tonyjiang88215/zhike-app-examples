import { readProjectDirectory } from '../project-workbench/read.js';
import { readCachedProjectDirectory } from '../project-execution-cache.js';
export default async function (input: { offset: number }) { return readCachedProjectDirectory(input, request => readProjectDirectory(input, request)); }
