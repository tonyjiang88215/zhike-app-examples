import { getSetting, requireWorkspaceAdmin, setSetting } from '@77-zhike/app-sdk/server';

export const CUSTOMER_SYNC_SETTING_KEY = 'qiqi:customer-sync:v1';
export const DEFAULT_CUSTOMER_TYPE_ID = 'CustomerType.externalCustomer';

export type CustomerSyncConfig = {
  customerTypeId: string;
  customerCategoryCode: string;
};

export type CustomerSyncSettingsSnapshot = {
  config: CustomerSyncConfig;
  revision: number;
};

const ID = /^[A-Za-z0-9_.-]{1,100}$/;
const EMPTY_CONFIG: CustomerSyncConfig = {
  customerTypeId: DEFAULT_CUSTOMER_TYPE_ID,
  customerCategoryCode: '',
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function configuredId(value: unknown, fallback = ''): string {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return ID.test(normalized) ? normalized : fallback;
}

function parseConfig(value: unknown): CustomerSyncConfig {
  if (value == null) return { ...EMPTY_CONFIG };
  const row = record(value);
  if (!row) throw new Error('customer_sync_config_invalid');
  return {
    customerTypeId: configuredId(row.customerTypeId, DEFAULT_CUSTOMER_TYPE_ID),
    customerCategoryCode: configuredId(row.customerCategoryCode),
  };
}

export async function readCustomerSyncConfig(): Promise<CustomerSyncSettingsSnapshot> {
  const setting = await getSetting(CUSTOMER_SYNC_SETTING_KEY);
  return { config: parseConfig(setting.value), revision: setting.revision };
}

export async function requireCustomerSyncConfig(): Promise<CustomerSyncConfig> {
  const { config } = await readCustomerSyncConfig();
  if (!config.customerTypeId || !config.customerCategoryCode) {
    throw new Error('customer_sync_config_required');
  }
  return config;
}

export async function readCustomerSyncSettings(): Promise<CustomerSyncSettingsSnapshot> {
  await requireWorkspaceAdmin();
  return readCustomerSyncConfig();
}

export async function saveCustomerSyncSettings(input: {
  config: CustomerSyncConfig;
  expectedRevision: number;
}): Promise<CustomerSyncSettingsSnapshot> {
  await requireWorkspaceAdmin();
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw new Error('customer_sync_config_revision_invalid');
  }
  const config = parseConfig(input.config);
  if (!config.customerTypeId || !config.customerCategoryCode) {
    throw new Error('customer_sync_config_required');
  }
  const setting = await setSetting(CUSTOMER_SYNC_SETTING_KEY, config, {
    expectedRevision: input.expectedRevision,
  });
  return { config: parseConfig(setting.value), revision: setting.revision };
}
