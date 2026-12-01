import { Button, Stack, Typography } from '@77-zhike/app-sdk/ui';
import { useCallback, useRef, type ReactNode } from 'react';
import type { SuggestionGroup } from '../../domain/assistant.js';
import type { QuoteInput } from '../../domain/quote.js';
import { calculateDraftPricing, formatMoney } from '../../domain/quote.js';
import { QuoteChoice } from './QuoteChoice.js';

const labels: Record<SuggestionGroup, string> = { pricing: '报价明细与周期', title: '方案名称', tax: '税率（%）', delivery: '交付安排', note: '报价说明', deliverables: '交付成果', acceptance: '验收依据', exclusions: '范围外工作' };
type Selection = { groups: SuggestionGroup[]; selected: SuggestionGroup[]; select(groups: SuggestionGroup[]): void; disabled: boolean; linked?: boolean };

/** 核对操作属于工作区；部分选择按需放入助手侧区，不进入报价文书。 */
export function QuoteCanvasReviewActions({ groups, selected, next, currency, partial, disabled, unavailable, linked, choose, adopt, adoptAll, reject, preview }: Omit<Selection, 'select'> & { preview?: ReactNode; unavailable: boolean; next?: QuoteInput; currency: QuoteInput['currency']; partial: boolean; choose(): void; adopt(): void; adoptAll(): void; reject(): void }) {
  const amount = selectedAmount(next, currency);
  return <Stack direction="row" gap="medium" align="center" wrap>
    <Stack direction="row" gap="small" align="center" style={{ flexBasis: '320px', minWidth: 0 }}>
      <Button variant="ghost" disabled={disabled || unavailable} onClick={choose}>{partial ? '修改选择' : '选择修订'}</Button>
      <Stack style={{ minWidth: 0 }}><Typography.Caption>{partial ? `已选 ${selected.length}/${groups.length} 项` : `${groups.length} 项修订`}{partial && selected.length && amount ? ` · 接受后含税 ${amount}` : ''}</Typography.Caption></Stack>
    </Stack>
    <Stack direction="row" gap="extraSmall" align="center" wrap>
      {preview}
      <Button variant="default" disabled={disabled || unavailable || partial && (!selected.length || !amount || !!linked && selected.length !== groups.length)} onClick={partial ? adopt : adoptAll}>{partial ? '接受所选修订' : '接受全部修订'}</Button>
      <Button variant="ghost" disabled={disabled} onClick={reject}>拒绝全部修订</Button>
    </Stack>
  </Stack>;
}

export function QuoteRevisionChoices({ groups, selected, select, disabled, linked, next, currency }: Selection & { next?: QuoteInput; currency: QuoteInput['currency'] }) {
  const amount = selectedAmount(next, currency);
  const current = useRef({ select, groups, disabled }); current.current = { select, groups, disabled };
  const selectAll = useCallback(() => { if (!current.current.disabled) current.current.select(current.current.groups); }, []);
  const clear = useCallback(() => { if (!current.current.disabled) current.current.select([]); }, []);
  return <Stack gap="medium">
    <Typography.Caption>{linked ? '这些修订相互关联，须一起接受或拒绝。' : '仅接受勾选的修订，其余修订将被拒绝。'}</Typography.Caption>
    {linked ? <QuoteChoice inline label="接受关联修订" checked={groups.every(group => selected.includes(group))} disabled={disabled} change={checked => select(checked ? groups : [])}/> : groups.map(group => <QuoteChoice inline key={group} label={`接受${labels[group]}`} checked={selected.includes(group)} disabled={disabled} change={checked => select(checked ? [...selected.filter(item => item !== group), group] : selected.filter(item => item !== group))}/>)}
    <Typography.Body>已选 {selected.length}/{groups.length} 项{selected.length && amount ? ` · 接受后含税 ${amount}` : ''}</Typography.Body>
    {!linked && <Stack direction="row" gap="small"><Button variant="ghost" disabled={disabled || selected.length === groups.length} onClick={selectAll}>全选修订</Button><Button variant="ghost" disabled={disabled || !selected.length} onClick={clear}>清空选择</Button></Stack>}
  </Stack>;
}

function selectedAmount(next: QuoteInput | undefined, currency: QuoteInput['currency']): string {
  try { return next ? formatMoney(calculateDraftPricing(next).total, currency) : ''; } catch { return ''; }
}
