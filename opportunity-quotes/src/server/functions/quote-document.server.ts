import type { JsonValue } from '@77-zhike/app-sdk';
import { readQuoteDocument } from '../quote-plans.js';
export default async function quoteDocument(input: { planId?: string; recordId?: string }): Promise<JsonValue> {
  return JSON.parse(JSON.stringify(await readQuoteDocument(input)));
}
