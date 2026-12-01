import { catalogPresentation, readCatalogText, type CatalogTextRequest } from '../catalog-presentation.js';
import { CatalogBulkStore } from '../catalog-bulk-store.js';
import type { CatalogRecordPorts } from '../catalog-record-store.js';
import { CatalogSpecificationsError } from '../../domain/catalog-specifications.js';
import type { JsonValue } from '@77-zhike/app-sdk';
import { getCurrentUser, getSetting, setSetting, requireWorkspaceAdmin, kv } from '@77-zhike/app-sdk/server';
import { CatalogRecordStore } from '../catalog-record-store.js';
import { CatalogRecordsError } from '../../domain/catalog-records.js';
import { CatalogValidationError } from '../../domain/catalog.js';
import { QuoteValidationError } from '../../domain/quote.js';
import { platformApi, personalPlatformApi, currentUserAuthorizationAvailable, PlatformError } from '../platform-api.js';

function ports(): CatalogRecordPorts {
  return { request: platformApi.request, personalRequest: personalPlatformApi.request,
    getSetting, setSetting: (key, value, revision) => setSetting(key, value as JsonValue, { expectedRevision: revision }),
    requireAdmin: requireWorkspaceAdmin, memberId: () => getCurrentUser().workspaceMemberId, kv };
}
export function catalogRecordStore() { return new CatalogRecordStore(ports()); }
/** 业务身份和权限来自SDK；Agent只调用读取、准备，不暴露confirm工具。 */
export default async function catalogStorage(request: JsonValue): Promise<JsonValue> {
  if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !['action', 'payload', 'presentation'].includes(key))) throw new CatalogRecordsError('目录请求格式不正确。');
  const { action, payload, presentation } = request;
  if (presentation !== undefined && presentation !== 'preview') throw new CatalogRecordsError('目录展示格式不正确。');
  const args = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const allow: Record<string, string[]> = { state: [], initialize: [], get: ['recordId', 'expectedRevision'], page: ['query', 'cursor', 'status', 'limit', 'specifications'], select: ['query', 'cursor'], selectQueries: ['queries', 'cursor'], selectIds: ['selected'], selectTemplate: ['templateId'], prepare: ['requestKey', 'sourceDescription', 'changes'], review: ['importId', 'after'], confirm: ['importId', 'confirmationDigest'], advance: ['importId'], resume: ['importId', 'confirmationDigest'], cancel: ['importId'], prices: ['importId'], exclude: ['importId', 'rowKey', 'expectedDigest'] };
  allow.bulkPrepare = ['requestKey', 'description', 'plan']; allow.bulkView = ['id', 'after']; allow.bulkStep = ['id']; allow.bulkConfirm = ['id', 'productDigest', 'previewDigest']; allow.bulkStop = ['id']; allow.bulkSource = ['id', 'rowKey', 'fieldSlug']; allow.bulkResume = ['id'];
  allow.specifications = []; allow.proposeSpecifications = ['definitions']; allow.confirmSpecifications = ['definitions'];
  allow.fieldText = ['recordId', 'expectedRevision', 'importId', 'bulkId', 'rowKey', 'fieldSlug', 'side'];
  allow.source = ['fieldSlug', 'recordId', 'importId', 'rowKey'];
  if (typeof action !== 'string' || !allow[action] || Object.keys(args).some(key => !allow[action]!.includes(key))) throw new CatalogRecordsError('目录请求包含未支持的字段。');
  const store = catalogRecordStore(), bulk = new CatalogBulkStore(ports());
  try {
    let result: unknown;
    switch (action) {
      case 'fieldText': result = await readCatalogText(store, bulk, args as unknown as CatalogTextRequest); break;
      case 'state': { const binding = await store.binding(); result = { binding: binding?.binding ?? null, userAuthorizationReady: currentUserAuthorizationAvailable() }; break; }
      case 'bulkPrepare': result = await bulk.prepare(String(args.requestKey), String(args.description), args.plan as unknown as Parameters<CatalogBulkStore['prepare']>[2]); break;
      case 'bulkView': result = await bulk.view(String(args.id), Number(args.after ?? 0)); break;
      case 'bulkStep': result = await bulk.step(String(args.id)); break;
      case 'bulkConfirm': result = await bulk.confirm(String(args.id), String(args.productDigest), String(args.previewDigest)); break;
      case 'bulkStop': result = await bulk.stop(String(args.id)); break;
      case 'bulkResume': result = await bulk.resume(String(args.id)); break;
      case 'bulkSource': result = await bulk.source(String(args.id), String(args.rowKey), String(args.fieldSlug)); break;
      case 'specifications': result = await store.specifications(); break;
      case 'proposeSpecifications': result = await store.proposeSpecifications(args.definitions); break;
      case 'confirmSpecifications': result = await store.confirmSpecifications(args.definitions); break;
      case 'initialize': if (!currentUserAuthorizationAvailable()) throw new CatalogRecordsError('请联系管理员配置目录管理权限。'); result = await store.initialize(); break;
      case 'get': result = await store.get(String(args.recordId), args.expectedRevision === undefined ? undefined : Number(args.expectedRevision)); break;
      case 'page': result = await store.page(String(args.query ?? ''), args.cursor ? String(args.cursor) : undefined, args.status as 'active' | 'all' | 'disabled' | undefined, Number(args.limit ?? 100), args.specifications as unknown as Parameters<CatalogRecordStore['page']>[4]); break;
      case 'select': result = await store.select(String(args.query ?? ''), args.cursor ? String(args.cursor) : undefined); break;
      case 'selectQueries': result = await store.selectQueries(args.queries as string[], args.cursor ? String(args.cursor) : undefined); break;
      case 'selectTemplate': result = await store.selectTemplate(String(args.templateId)); break;
      case 'selectIds': result = await store.selectIds(args.selected as unknown as Parameters<CatalogRecordStore['selectIds']>[0]); break;
      case 'prepare': result = await store.prepare(String(args.requestKey ?? ''), String(args.sourceDescription ?? ''), args.changes as unknown as Parameters<CatalogRecordStore['prepare']>[2], true); break;
      case 'review': result = await store.review(args.importId ? String(args.importId) : undefined, Number(args.after ?? 0)); break;
      case 'confirm': result = await store.confirm(String(args.importId), String(args.confirmationDigest), true); break;
      case 'advance': result = await store.advance(String(args.importId)); break;
      case 'source': result = await store.source(String(args.fieldSlug), args.recordId ? String(args.recordId) : undefined, args.importId ? String(args.importId) : undefined, args.rowKey ? String(args.rowKey) : undefined); break;
      case 'resume': result = await store.resume(String(args.importId), String(args.confirmationDigest)); break;
      case 'cancel': result = await store.cancel(String(args.importId)); break;
      case 'prices': result = await store.preparePrices(String(args.importId)); break;
      case 'exclude': result = await store.exclude(String(args.importId), String(args.rowKey), String(args.expectedDigest)); break;
    }
    return JSON.parse(JSON.stringify(presentation === 'preview' ? catalogPresentation(result) : result)) as JsonValue;
  } catch (error) {
    if (error instanceof CatalogSpecificationsError || error instanceof CatalogRecordsError || error instanceof CatalogValidationError || error instanceof QuoteValidationError) return { catalogError: error.message };
    if (error instanceof PlatformError) return { catalogError: error.message };
    throw error;
  }
}
