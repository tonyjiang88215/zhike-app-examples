import React from 'react';
import { openQiqiErpRecord } from '@77-zhike/app-sdk/client';
import { Button, Stack, TextBlock } from '@77-zhike/app-sdk/ui';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
export type SupportedErpRecordType =
  | 'Customer'
  | 'ArContract'
  | 'Project'
  | 'Reimburse'
  | 'Receipt'
  | 'Timesheet';

const SUPPORTED_OBJECTS = new Set<SupportedErpRecordType>([
  'Customer',
  'ArContract',
  'Project',
  'Reimburse',
  'Receipt',
  'Timesheet',
]);

const LAUNCH_MESSAGES: Record<string, string> = {
  personal_execution_required: '当前操作需要以已登录工作空间成员身份执行。',
  personal_token_binding_missing: '当前账号尚未开通企企访问授权，请联系企企管理员开启权限。',
  personal_token_tenant_unlinked: '当前工作空间尚未绑定企企企业租户，请联系企业管理员。',
  personal_token_entitlement_denied: '当前工作空间的企企商业授权未生效或已到期。',
  qiqi_idps_sso_not_configured: '平台尚未完成企企单据免登跳转凭据配置，请联系平台运维。',
  qiqi_idps_launch_rejected: '企企身份服务拒绝签发单据免登跳转票据，请核对企企账号登录权限。',
  qiqi_idps_unreachable: '暂时无法连接企企身份服务，请稍后重试。',
  insufficient_scope: '当前应用尚未获批外部平台个人身份访问权限，请管理员在应用设置中审核更新权限。',
  runtime_external_navigation_unsupported: '当前端暂不支持直接打开外部单据链接。',
};

function errorCodeOf(error: unknown): string | undefined {
  const value = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  if (typeof value.code === 'string' && value.code) return value.code;
  if (typeof value.message === 'string' && value.message) return value.message;
  return undefined;
}

export function erpRecordFeedback(error: unknown) {
  const value = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const code = [value.code, value.message].find(
    candidate => typeof candidate === 'string' && Object.prototype.hasOwnProperty.call(LAUNCH_MESSAGES, candidate),
  ) as string | undefined;
  return (code ? LAUNCH_MESSAGES[code] : undefined) ?? '暂时无法打开企企单据，请检查企企登录与单据权限后重试。';
}

export type RecordLinkProps = {
  objectType: SupportedErpRecordType;
  objectId: string;
  label: string;
};

export async function openQiqiRecord(input: RecordLinkProps) {
  if (!SUPPORTED_OBJECTS.has(input.objectType)) {
    throw new TypeError('qiqi_record_object_unsupported');
  }
  if (typeof input.objectId !== 'string' || !ID.test(input.objectId)) {
    throw new TypeError('qiqi_record_identity_invalid');
  }
  // 由 Host 直接以当前成员个人授权换取一次性免登票据并在新页签打开，绕开 workerd 执行槽。
  await openQiqiErpRecord({
    objectType: input.objectType,
    objectId: input.objectId,
  });
}

export function QiqiRecordLink(props: RecordLinkProps) {
  const [opening, setOpening] = React.useState(false);
  const [error, setError] = React.useState('');
  return (
    <Stack gap="extraSmall">
      <Button
        variant="link"
        pending={opening}
        onClick={async () => {
          setOpening(true);
          setError('');
          try {
            await openQiqiRecord(props);
          } catch (failure) {
            if (errorCodeOf(failure) !== 'runtime_external_navigation_cancelled') {
              setError(erpRecordFeedback(failure));
            }
          } finally {
            setOpening(false);
          }
        }}
      >
        {props.label}
      </Button>
      {error ? <TextBlock>{error}</TextBlock> : null}
    </Stack>
  );
}
