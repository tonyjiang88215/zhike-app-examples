import { getSetting, setSetting, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import type { JsonValue } from '@77-zhike/app-sdk/ui';
import { getObjectSchema, getRecord, listMembers, type WorkspaceRecord } from '../zhike-open-api.js';
import { allPages } from '../mappings/pages.js';
import type { PremiseKey } from '../../shared/director-records.js';
export const DIRECTOR_FIELDS_KEY = 'customer-operations-director-fields';
export type DirectorFieldBinding = { version: 1; customerGoal: string | null; successOwner: string | null; conditionsClues: string | null; successClues: string | null };
export type NativeDirectorFields = { values: Partial<Record<PremiseKey, string>>; goalField: string | null; ownerField: string | null; ownerId: string | null };
export const blankDirectorFields = (): DirectorFieldBinding => ({ version: 1, customerGoal: null, successOwner: null, conditionsClues: null, successClues: null });
export function parseDirectorFields(value: unknown): DirectorFieldBinding {
  if (value === null) return blankDirectorFields();
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join() !== 'conditionsClues,customerGoal,successClues,successOwner,version') throw new Error('director_fields_invalid');
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || ['customerGoal', 'successOwner', 'conditionsClues', 'successClues'].some(k => v[k] !== null && (typeof v[k] !== 'string' || !/^[a-z][a-z0-9_]{0,99}$/.test(v[k] as string)))) throw new Error('director_fields_invalid');
  if (v.customerGoal && v.customerGoal === v.successOwner || v.conditionsClues && v.conditionsClues === v.successClues) throw new Error('director_fields_duplicate');
  return v as DirectorFieldBinding;
}
export async function getDirectorFields() { return parseDirectorFields((await getSetting(DIRECTOR_FIELDS_KEY)).value); }
function compatible(field: Awaited<ReturnType<typeof getObjectSchema>>['fields'][number], type: string) {
  return field.recordReadable && (field.valueType === type || type === 'text' && field.valueType === 'long_text' || type === 'user' && ['entity', 'record'].includes(field.valueType) && field.relation?.cardinality === 'one' && field.relation.targetObjectSlug === 'users');
}
function text(value: unknown): string { return typeof value === 'string' ? value.slice(0, 4096) : ''; }
type DirectorFieldMetadata = { config: DirectorFieldBinding; schema: Awaited<ReturnType<typeof getObjectSchema>> | null };
/** 同次读取可先准备字段目录；字段/成员仍按当前公开权限核验。 */
export async function readDirectorFieldMetadata(): Promise<DirectorFieldMetadata> {
  const config = await getDirectorFields();
  return { config, schema: config.customerGoal || config.successOwner ? await getObjectSchema('accounts') : null };
}
export async function nativeDirectorFields(accounts: WorkspaceRecord[], summary = false, prepared?: DirectorFieldMetadata): Promise<Record<string, NativeDirectorFields>> {
  const { config, schema } = prepared ?? await readDirectorFieldMetadata(), result: Record<string, NativeDirectorFields> = Object.create(null);
  if (!config.customerGoal && !config.successOwner) return result;
  if (!schema) throw new Error('director_field_unreadable');
  for (const [slug, type] of [[config.customerGoal, 'text'], [config.successOwner, 'user']] as const) if (slug && !schema.fields.some(f => f.fieldSlug === slug && compatible(f, type))) throw new Error('director_field_unreadable');
  // 客户首页批量解析真实成员，一次目录读取，避免每位客户分别请求人员。
  const ids = new Set(accounts.map(a => config.successOwner ? a.values[config.successOwner] : null).filter((v): v is string => typeof v === 'string' && !!v));
  const members = ids.size ? await allPages(cursor => listMembers({ limit: 100, ...(cursor ? { cursor } : {}) })) : [];
  const names = new Map(members.filter(m => m.status === 'active').map(m => [m.id, m.displayName]));
  for (const account of accounts) {
    const values: NativeDirectorFields['values'] = {};
    if (config.customerGoal) { const goal = text(account.values[config.customerGoal]); values.business_goal = summary && [...goal].length > 500 ? [...goal].slice(0, 500).join('') + '…' : goal; }
    if (config.successOwner) { const id = account.values[config.successOwner]; values.success_owner = typeof id === 'string' && id ? names.get(id) ?? '责任人引用当前无法核验' : ''; }
    const ownerId = config.successOwner ? account.values[config.successOwner] : null;
    result[account.recordId] = { values, goalField: config.customerGoal, ownerField: config.successOwner, ownerId: typeof ownerId === 'string' && ownerId ? ownerId : null };
  }
  return result;
}
export async function nativeDirectorFieldsFor(recordId: string) { return (await nativeDirectorFields([await getRecord('accounts', recordId)]))[recordId] ?? null; }
export function directorClues(values: Record<string, unknown>, config: DirectorFieldBinding) {
  return { conditions: config.conditionsClues ? text(values[config.conditionsClues]) || null : null, success: config.successClues ? text(values[config.successClues]) || null : null };
}
export async function readDirectorFieldOptions() {
  await requireWorkspaceAdmin();
  const setting = await getSetting(DIRECTOR_FIELDS_KEY), config = parseDirectorFields(setting.value);
  const [accounts, opportunities] = await Promise.all([getObjectSchema('accounts'), getObjectSchema('opportunities')]);
  const options = (fields: typeof accounts.fields, type: string) => fields.filter(f => compatible(f, type)).map(f => ({ value: f.fieldSlug, label: `${f.label ?? f.fieldSlug} · ${f.fieldSlug}`.slice(0, 200) }));
  return { config, revision: setting.revision, goals: options(accounts.fields, 'text'), owners: options(accounts.fields, 'user'), clues: options(opportunities.fields, 'text') };
}
export async function saveDirectorFieldBinding(input: { config: JsonValue; expectedRevision: number }) {
  await requireWorkspaceAdmin();
  if (!input || Object.keys(input).sort().join() !== 'config,expectedRevision' || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error('director_fields_invalid');
  const config = parseDirectorFields(input.config), options = await readDirectorFieldOptions();
  for (const [slug, choices] of [[config.customerGoal, options.goals], [config.successOwner, options.owners], [config.conditionsClues, options.clues], [config.successClues, options.clues]] as const) if (slug && !choices.some(c => c.value === slug)) throw new Error('director_field_unreadable');
  await setSetting(DIRECTOR_FIELDS_KEY, config, { expectedRevision: input.expectedRevision });
  return readDirectorFieldOptions();
}
