import type { JsonValue } from '@77-zhike/app-sdk/ui';
import { saveOperatingReview, type ReviewScope } from '../customer-operations/reviews.js';
export default async function (input: ReviewScope & { values: JsonValue; submissionId: string }) { return saveOperatingReview(input); }
