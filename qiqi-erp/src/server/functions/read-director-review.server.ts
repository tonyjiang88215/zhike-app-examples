import { readDirectorReview } from '../customer-operations/director-review.js';
import type { DirectorScope } from '../../shared/director-records.js';
export default async function (input: DirectorScope) { return readDirectorReview(input); }
