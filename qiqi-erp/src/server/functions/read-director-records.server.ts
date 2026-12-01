import { readDirectorRecords } from '../customer-operations/director-records.js';
export default async function (input: { recordId?: string; cursor?: string }) { return readDirectorRecords(input); }
