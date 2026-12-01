import React from 'react';
import { FilterSelect } from '../../sdk-filter-select.js';
import { useProjectEvent } from './useProjectEvent.js';
import { Button } from '../../native-ui.js';
import type { ProjectWorkbench } from '../../../shared/project-workbench.js';
import { orderedProjectStages } from './project-display.js';

export type StageViewProps = { stage: string; changeStage: (id: string) => void };
export function ProjectStageScope({ value, stage, changeStage, label, disabled = false, compact = false }: StageViewProps & { value: ProjectWorkbench; label: string; disabled?: boolean; compact?: boolean }) {
  const select = useProjectEvent((value: string) => changeStage(value));
  const stages = orderedProjectStages(value.project), current = stages.find(s => s.id === value.project.currentStageId);
  const options = [{ value: 'all', label: '全部阶段' }, ...stages.map(s => ({ value: s.id, label: `${s.name}${s.id === current?.id ? ' · ERP 当前' : ''}` })), { value: 'unassigned', label: '未关联阶段' }];
  return <div className={`pw-stage-scope${compact ? ' is-compact' : ''}`}><div className="pw-select-label"><span className="pw-stage-label">查看范围</span><FilterSelect label={label} value={stage} disabled={disabled} onValueChange={select} options={options} /></div>{!compact && <><span>{stage === 'all' ? `ERP 当前阶段：${current?.name ?? '待核对'}` : stage === 'unassigned' ? '仅查看未关联阶段的记录' : stage === current?.id ? '正在查看 ERP 当前阶段' : `ERP 当前阶段：${current?.name ?? '待核对'}`}</span>{stage !== 'all' && <Button variant="link" disabled={disabled} onClick={() => changeStage('all')}>查看全部阶段</Button>}</>}</div>;
}
