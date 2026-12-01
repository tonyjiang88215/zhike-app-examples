import type { JsonValue } from '@77-zhike/app-sdk/ui';
import { saveDirectorFieldBinding } from '../customer-operations/director-fields.js';
export default async function (input: { config: JsonValue; expectedRevision: number }) { return saveDirectorFieldBinding(input); }
