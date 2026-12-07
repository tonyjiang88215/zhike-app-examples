import { kv } from '@77-zhike/app-sdk/server';
import { connectionContext } from './erp-context.js';
import { createCurrentUserErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { findCustomerSet } from './customer-mapping.js';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE } from './erp/external-identity.js';
import { requirePreprojectConfig } from './erp/preproject-config.js';
import { resolvePersonnel } from './personnel.js';
import { projectDocumentKind, projectDraftData, validatePreprojectRow,
  type PreprojectDraftInput, type ProjectRow } from './preproject-contract.js';
import { createLink, createLinkSet, getRecord, listLinkSets, lookupLink,
  type Link, type LinkSet } from './zhike-open-api.js';

const PROJECT_SET_KEY = 'qiqi-opportunity-preprojects';
const PROJECT_FIELDS = ['id', 'code', 'name', 'customerId', 'ownerUserId', 'billTypeId', 'businessTypeId', 'billStatus',
  'externalSystemCode', 'externalObjectType', 'externalObjectId'];
const ID = /^[A-Za-z0-9_-]{1,100}$/;

type Context = { environmentKey: string; externalTenantId: string };
type ErpRequest = Awaited<ReturnType<typeof createCurrentUserErp>>;

function projectSetDefinition(context: Context) {
  return { key: PROJECT_SET_KEY, name: '企企预立项', localType: { kind: 'record' as const, objectSlug: 'opportunities' },
    externalSystemKey: 'qiqi-erp', environmentKey: context.environmentKey,
    externalTenantId: context.externalTenantId, externalType: 'Project' };
}

function checkProjectSet(set: LinkSet, context: Context) {
  const expected = projectSetDefinition(context);
  if (set.ownerKind !== 'app' || set.status !== 'active' || set.key !== expected.key
    || set.localType.kind !== 'record' || set.localType.objectSlug !== 'opportunities'
    || set.externalSystemKey !== expected.externalSystemKey || set.environmentKey !== expected.environmentKey
    || set.externalTenantId !== expected.externalTenantId || set.externalType !== expected.externalType) {
    throw new Error('preproject_link_scope_mismatch');
  }
  return set;
}

async function findProjectSet(context: Context): Promise<LinkSet | null> {
  const result = await listLinkSets({ owner: 'owned', key: PROJECT_SET_KEY, localType: 'record',
    objectSlug: 'opportunities', externalSystemKey: 'qiqi-erp', environmentKey: context.environmentKey,
    externalTenantId: context.externalTenantId, externalType: 'Project', limit: 2 });
  if (result.nextCursor || result.items.length > 1) throw new Error('preproject_link_set_ambiguous');
  return result.items[0] ? checkProjectSet(result.items[0], context) : null;
}

async function projectLink(set: LinkSet | null, opportunityId: string): Promise<Link | null> {
  if (!set) return null;
  try {
    const link = await lookupLink(set.id, { localId: opportunityId });
    if (link.setId !== set.id || link.localId !== opportunityId || !ID.test(link.externalId)) {
      throw new Error('preproject_link_mismatch');
    }
    return link;
  } catch (error) {
    if (error && typeof error === 'object' && (error as { status?: unknown }).status === 404) return null;
    throw error;
  }
}

async function erpProjects(
  request: ErpRequest,
  criteriaStr: string,
  variables: Record<string, unknown>,
): Promise<ProjectRow[]> {
  const { list: rows } = await queryErpList<ProjectRow>(request, {
    objectType: 'Project',
    fields: PROJECT_FIELDS,
    criteriaStr,
    variables,
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('preproject_query_ambiguous');
  return rows;
}

async function findExternalPreproject(request: ErpRequest, opportunityId: string): Promise<ProjectRow | null> {
  if (!ID.test(opportunityId)) throw new Error('preproject_identity_invalid');
  const rows = await erpProjects(
    request,
    'externalSystemCode = :externalSystemCode and externalObjectType = :externalObjectType and externalObjectId = :opportunityId',
    {
      externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
      externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.preproject,
      opportunityId,
    },
  );
  return rows[0] ?? null;
}

async function readProject(request: ErpRequest, id: string): Promise<ProjectRow> {
  if (!ID.test(id)) throw new Error('preproject_project_id_invalid');
  const rows = await erpProjects(request, 'id = :id', { id });
  if (!rows[0] || rows[0].id !== id) throw new Error('preproject_project_not_found');
  return rows[0];
}

async function readCustomer(request: ErpRequest, id: string) {
  if (!ID.test(id)) throw new Error('preproject_customer_mapping_missing');
  const { list: rows } = await queryErpList(request, {
    objectType: 'Customer',
    fields: ['id', 'name'],
    criteriaStr: 'id = :id',
    variables: { id },
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('preproject_customer_query_invalid');
  const row = rows[0] && typeof rows[0] === 'object' && !Array.isArray(rows[0])
    ? rows[0] as { id?: unknown; name?: unknown } : null;
  if (!row) throw new Error('preproject_customer_not_visible');
  if (row.id !== id || typeof row.name !== 'string' || !row.name.trim()) {
    throw new Error('preproject_customer_query_invalid');
  }
  return { id, name: row.name.trim() };
}

async function prepare(opportunityId: string, requireOwner: boolean) {
  if (!ID.test(opportunityId)) throw new Error('preproject_identity_invalid');
  const config = await requirePreprojectConfig();
  const connection = await connectionContext();
  const context = { environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: connection.externalTenantId };
  const opportunity = await getRecord('opportunities', opportunityId);
  if (opportunity.recordId !== opportunityId) throw new Error('preproject_opportunity_mismatch');
  const localCustomerId = opportunity.values.account_id;
  const localOwnerId = opportunity.values.owner_id;
  if (typeof localCustomerId !== 'string' || !ID.test(localCustomerId)) throw new Error('preproject_customer_missing');
  if (requireOwner && (typeof localOwnerId !== 'string' || !ID.test(localOwnerId))) {
    throw new Error('preproject_owner_missing');
  }
  const customerSet = await findCustomerSet(context);
  if (!customerSet) throw new Error('preproject_customer_mapping_missing');
  const customerLink = await projectLink(customerSet, localCustomerId);
  if (!customerLink) throw new Error('preproject_customer_mapping_missing');
  const owner = requireOwner && typeof localOwnerId === 'string'
    ? await resolvePersonnel(localOwnerId, context.externalTenantId, { listLinkSets, lookupLink }) : null;
  const set = await findProjectSet(context);
  const link = await projectLink(set, opportunityId);
  // 用户态读取与写入必须共用当前调用者的企企个人身份；不得回退 Workspace Connection。
  const request = await createCurrentUserErp();
  const customer = await readCustomer(request, customerLink.externalId);
  return { context, config, opportunity, customer, owner, set, link, request };
}

/** 复用一次个人身份与精确项目回读，供预立项及报销成本读取共同消费。 */
export async function readOpportunityProjectContext(opportunityId: string) {
  const prepared = await prepare(opportunityId, false);
  const project = prepared.link ? await readProject(prepared.request, prepared.link.externalId)
    : await findExternalPreproject(prepared.request, opportunityId);
  if (project) validatePreprojectRow(project, { opportunityId, customerId: prepared.customer.id }, prepared.config, false, false);
  const snapshot = { name: prepared.opportunity.displayLabel, customerName: prepared.customer.name,
    linked: Boolean(prepared.link),
    project: project ? { id: project.id, code: project.code, name: project.name,
      billTypeId: project.billTypeId, businessTypeId: project.businessTypeId,
      billStatus: project.billStatus, documentKind: projectDocumentKind(project, prepared.config) } : null };
  return { snapshot, request: prepared.request };
}

export async function readOpportunityPreproject(opportunityId: string) {
  return (await readOpportunityProjectContext(opportunityId)).snapshot;
}

export async function saveOpportunityPreproject(input: { opportunityId: string; name: string;
  planStartDate: string; planEndDate: string }) {
  const prepared = await prepare(input.opportunityId, true);
  if (!prepared.owner) throw new Error('preproject_owner_missing');
  const identity: PreprojectDraftInput = { opportunityId: input.opportunityId, name: input.name,
    customerId: prepared.customer.id, ownerUserId: prepared.owner.externalId,
    planStartDate: input.planStartDate, planEndDate: input.planEndDate };
  const intentKey = `preproject:intent:${prepared.context.environmentKey}:${prepared.context.externalTenantId}:${input.opportunityId}`;
  let project = await findExternalPreproject(prepared.request, input.opportunityId);
  if (prepared.link && project && prepared.link.externalId !== project.id) throw new Error('preproject_link_mismatch');
  if (prepared.link && !project) throw new Error('preproject_link_without_project');
  if (!project) {
    const data = projectDraftData(identity, prepared.config);
    if (await kv.get(intentKey)) throw new Error('preproject_outcome_unknown');
    await kv.set(intentKey, 'started');
    try {
      await prepared.request.createObject('Project', {
        data,
        saveAsDraft: true,
        ignoreWarning: true,
      });
    } catch (error) {
      // 企企可能已经写入但响应丢失；只有按稳定外部身份回查到事实才能继续。
      project = await findExternalPreproject(prepared.request, input.opportunityId);
      if (!project) {
        const code = error instanceof Error ? error.message : '';
        if (
          code === 'qiqi_business_failed'
          || code === 'qiqi_validation_failed'
          || code === 'qiqi_invalid_request'
          || code === 'qiqi_object_access_denied'
          || code === 'qiqi_access_denied'
        ) {
          // 企企已明确拒绝写入，不属于结果未知；允许用户修正字段后重新提交。
          await kv.delete(intentKey);
          throw error;
        }
        throw new Error('preproject_outcome_unknown');
      }
    }
    project ??= await findExternalPreproject(prepared.request, input.opportunityId);
  }
  const verified = validatePreprojectRow(project, identity, prepared.config);
  const set = prepared.set ?? checkProjectSet(await createLinkSet(projectSetDefinition(prepared.context)), prepared.context);
  let link = prepared.link;
  if (!link) {
    try { link = await createLink(set.id, { localId: input.opportunityId, externalId: verified.id }); }
    catch (error) {
      link = await projectLink(set, input.opportunityId);
      if (!link || link.externalId !== verified.id) throw error;
    }
  }
  if (link.externalId !== verified.id) throw new Error('preproject_link_mismatch');
  const readback = validatePreprojectRow(await readProject(prepared.request, verified.id), identity, prepared.config);
  await kv.delete(intentKey);
  return { id: readback.id, code: readback.code, name: readback.name,
    billTypeId: readback.billTypeId, businessTypeId: readback.businessTypeId,
    billStatus: readback.billStatus, documentKind: projectDocumentKind(readback, prepared.config) };
}
