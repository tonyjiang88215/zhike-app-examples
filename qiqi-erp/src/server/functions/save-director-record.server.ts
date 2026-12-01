import { saveDirectorRecord } from '../customer-operations/director-records.js';
import type { DirectorScope } from '../../shared/director-records.js';
import type { JsonValue } from '@77-zhike/app-sdk/ui';
export default async function (input: { scope: DirectorScope; data: JsonValue; submissionId: string }) { return saveDirectorRecord(input); }
