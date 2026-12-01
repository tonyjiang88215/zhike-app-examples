import { readOperatingReviews, type ReviewScope } from '../customer-operations/reviews.js';
export default async function (input: ReviewScope & { cursor?: string }) { return readOperatingReviews(input); }
