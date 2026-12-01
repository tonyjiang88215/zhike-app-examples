import { finishReview } from '../functions/delivery.server.js';
import { UserError } from '../../domain/validation.js';
import { PlatformError } from '../platform.js';
import type { JsonValue } from '@77-zhike/app-sdk';
export async function execute(input:JsonValue):Promise<JsonValue> {try{const c=await finishReview(input);return {status:'submitted',opportunityId:c.opportunityId,basis:c.basis,documentCount:c.documents.length,message:'已送到现有成果区。修正与关联影响可回查，采用后才保存，业务状态未改变。'};}catch(error){if(error instanceof UserError||error instanceof PlatformError)return {status:'needs_revision',message:error.message};throw error;}}
