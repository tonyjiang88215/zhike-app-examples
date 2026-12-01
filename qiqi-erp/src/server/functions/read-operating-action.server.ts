import { operatingAnalysisAction } from '../operating-action.js';
import type { JsonValue } from '@77-zhike/app-sdk';
export default async function readOperatingAction(input: Record<string, JsonValue>) { return JSON.parse(JSON.stringify(await operatingAnalysisAction(input))); }
