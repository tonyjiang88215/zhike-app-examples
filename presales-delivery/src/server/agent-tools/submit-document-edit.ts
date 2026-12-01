import type {JsonValue} from '@77-zhike/app-sdk';
import {submitDocumentEdit,documentEditFailure} from '../document-edit.js';
import {store} from '../functions/delivery.server.js';
import {UserError} from '../../domain/validation.js';
import {PlatformError} from '../platform.js';
export async function execute(input:JsonValue):Promise<JsonValue>{try{return {status:'submitted',...await submitDocumentEdit(store(),input),message:'结果已返回文档编辑器；本轮没有保存正式材料。'};}catch(error){if(error instanceof UserError)return documentEditFailure(store(),input,error);if(error instanceof PlatformError)return {status:'blocked',message:error.message};throw error;}}
