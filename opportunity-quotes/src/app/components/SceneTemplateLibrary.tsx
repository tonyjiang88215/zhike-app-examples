import { useState } from 'react';
import { sceneTemplates, type SceneTemplate } from '../../domain/templates.js';
import { presetLabels, type Preset } from '../../domain/presets.js';
import { QuoteModeIcon } from './QuoteModeIcon.js';
import { quoteModes } from './QuoteHome.js';

export function SceneTemplateLibrary({ disabled, useTemplate }: { disabled: boolean; useTemplate(template: SceneTemplate): void }) {
  const [mode, setMode] = useState<Preset>('equipment');
  return <section className="scene-templates" aria-label="常用报价模板"><p>从业务场景开始，带入企业目录当前价格与服务框架。</p><div className="template-mode-switch" role="group" aria-label="模板报价模式">{quoteModes.map(item => <button type="button" key={item.mode} aria-label={`查看${presetLabels[item.mode as Preset]}模板`} aria-pressed={mode === item.mode} onClick={() => setMode(item.mode as Preset)}><QuoteModeIcon mode={item.mode as Preset} />{presetLabels[item.mode as Preset]}</button>)}</div><div className="scene-template-list">{sceneTemplates.filter(item => item.mode === mode).map(item => <button type="button" key={item.id} className={`scene-template mode-${item.mode}`} disabled={disabled} aria-label={`使用模板 ${item.name}`} onClick={() => useTemplate(item)}><div className="template-heading"><QuoteModeIcon mode={item.mode} large /><strong>{item.name}</strong></div><small>{item.description}</small><span className="template-action">使用模板 →</span></button>)}</div><p className="template-footnote">每种模式 2 套 · 使用前可查看对应目录，范围与商业条件均可调整。</p></section>;
}
