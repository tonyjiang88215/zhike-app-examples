import { startReview } from '../functions/delivery.server.js';
import { UserError } from '../../domain/validation.js';
import { PlatformError } from '../platform.js';
import type { JsonValue } from '@77-zhike/app-sdk';
export async function execute(input:JsonValue):Promise<JsonValue> {try{return {status:'reviewing',...await startReview(input),message:'初稿尚未送审。请对照返回依据完成四类复核，先修正问题，再提交局部修正与关联影响。'};}catch(error){if(error instanceof UserError||error instanceof PlatformError)return {status:'needs_revision',message:error.message};throw error;}}
