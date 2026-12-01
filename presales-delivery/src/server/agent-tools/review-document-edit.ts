import type {JsonValue} from '@77-zhike/app-sdk';
import {reviewDocumentEdit,documentEditFailure} from '../document-edit.js';
import {store} from '../functions/delivery.server.js';
import {UserError} from '../../domain/validation.js';
import {PlatformError} from '../platform.js';
export async function execute(input:JsonValue):Promise<JsonValue>{try{return {status:input&&typeof input==='object'&&!Array.isArray(input)&&(input.content!==undefined||input.edits!==undefined||input.annotationEdits!==undefined)?'reviewing':'reading',...await reviewDocumentEdit(store(),input),message:'资料与候选均未写入正式工作稿。请按返回的当前依据处理。'};}catch(error){if(error instanceof UserError)return documentEditFailure(store(),input,error);if(error instanceof PlatformError)return {status:'blocked',message:error.message};throw error;}}
