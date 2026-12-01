import type { JsonValue } from '@77-zhike/app-sdk';
import { readQuotePlan } from '../quote-plans.js';
export default async function quotePlan(input: { planId: string }): Promise<JsonValue> {
  if (!input || Object.keys(input).some(key => key !== 'planId')) throw new Error('方案参数不正确。');
  return JSON.parse(JSON.stringify(await readQuotePlan(input.planId)));
}
