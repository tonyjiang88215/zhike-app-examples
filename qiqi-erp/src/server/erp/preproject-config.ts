import { getSetting, requireWorkspaceAdmin, setSetting } from '@77-zhike/app-sdk/server';

export const PREPROJECT_SETTING_KEY = 'qiqi:preproject:v1';

export type PreprojectConfig = {
  enabled: boolean;
  billTypeId: string;
  businessTypeId: string;
  categoryId: string;
  projectProperties: string;
  ownerDeptId: string;
  webEditTemplateId: string | null;
};

export type PreprojectSettingsSnapshot = {
  config: PreprojectConfig;
  revision: number;
};

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const PROJECT_PROPERTIES = new Set([
  'ProjectProperties.research',
  'ProjectProperties.develop',
  'ProjectProperties.other',
]);
const EMPTY_CONFIG: PreprojectConfig = {
  enabled: false,
  billTypeId: '',
  businessTypeId: '',
  categoryId: '',
  projectProperties: '',
  ownerDeptId: '',
  webEditTemplateId: null,
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function optionalId(value: unknown): string {
  return typeof value === 'string' && ID.test(value.trim()) ? value.trim() : '';
}

function parseConfig(value: unknown): PreprojectConfig {
  if (value == null) return { ...EMPTY_CONFIG };
  const row = record(value);
  if (!row || typeof row.enabled !== 'boolean') throw new Error('preproject_config_invalid');
  const config: PreprojectConfig = {
    enabled: row.enabled,
    billTypeId: optionalId(row.billTypeId),
    businessTypeId: optionalId(row.businessTypeId),
    categoryId: optionalId(row.categoryId),
    projectProperties: typeof row.projectProperties === 'string' ? row.projectProperties.trim() : '',
    ownerDeptId: optionalId(row.ownerDeptId),
    webEditTemplateId: row.webEditTemplateId == null ? null : optionalId(row.webEditTemplateId) || null,
  };
  if (row.enabled && (!config.billTypeId || !config.businessTypeId || !config.categoryId
    || !PROJECT_PROPERTIES.has(config.projectProperties) || !config.ownerDeptId)) {
    throw new Error('preproject_config_invalid');
  }
  return config;
}

export async function readPreprojectConfig(): Promise<PreprojectSettingsSnapshot> {
  const setting = await getSetting(PREPROJECT_SETTING_KEY);
  return { config: parseConfig(setting.value), revision: setting.revision };
}

export async function requirePreprojectConfig(): Promise<PreprojectConfig> {
  const { config } = await readPreprojectConfig();
  if (!config.enabled) throw new Error('preproject_disabled');
  return config;
}

export async function readPreprojectSettings(): Promise<PreprojectSettingsSnapshot> {
  await requireWorkspaceAdmin();
  return readPreprojectConfig();
}

export async function savePreprojectSettings(input: {
  config: PreprojectConfig;
  expectedRevision: number;
}): Promise<PreprojectSettingsSnapshot> {
  await requireWorkspaceAdmin();
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw new Error('preproject_config_revision_invalid');
  }
  const config = parseConfig(input.config);
  const setting = await setSetting(PREPROJECT_SETTING_KEY, config, {
    expectedRevision: input.expectedRevision,
  });
  return { config: parseConfig(setting.value), revision: setting.revision };
}
