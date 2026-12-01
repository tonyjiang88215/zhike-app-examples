import type {JsonValue} from '@77-zhike/app-sdk';
import {startEdit} from '../functions/delivery.server.js';
import {UserError} from '../../domain/validation.js';
import {PlatformError} from '../platform.js';
export async function execute(input:JsonValue):Promise<JsonValue>{try{return {status:'reviewing',...await startEdit(input),message:'修改已在基准稿上应用，尚未送审。请在允许单元内完成四类复核，再提交局部修正与关联影响。'};}catch(error){if(error instanceof UserError||error instanceof PlatformError)return {status:'needs_revision',message:error.message};throw error;}}
