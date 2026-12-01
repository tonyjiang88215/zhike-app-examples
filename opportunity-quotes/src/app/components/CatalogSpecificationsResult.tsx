import { useMemo, useState } from 'react';
import { NativeDOM, type ToolResultView } from '@77-zhike/app-sdk/ui';
import { specificationDefinitions } from '../../domain/catalog-specifications.js';
import { catalogRpc, catalogError } from '../catalogRpc.js';
import { useLiveAction } from '../useLiveAction.js';
import styles from '../catalog-workspace.css?inline';
export function CatalogSpecificationsResult(view: ToolResultView) {
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [error, setError] = useState('');
  const definitions = useMemo(() => {
    try { const result = view.result as { data: string[] }; return specificationDefinitions(JSON.parse(result.data.join('')).definitions); } catch { return null; }
  }, [view.result]);
  const confirm = useLiveAction(async () => {
    if (!definitions || busy || done || view.readOnly) return;
    setBusy(true); setError('');
    try {
      for (let index = 0; index < 21; index++) {
        const result = await catalogRpc<{ pending: boolean }>('confirmSpecifications', { definitions });
        if (!result.pending) { setDone(true); return; }
      }
      throw new Error('规格仍在准备，请稍后继续。已准备的内容会保留。');
    } catch (error) { setError(catalogError(error)); } finally { setBusy(false); }
  });
  if (!definitions) return null;
  return <NativeDOM label="核对产品规格" styles={styles}><section className="catalog-review"><h2>这些参数也需要单独识别</h2><p>之后整理资料时，AI 会把这些参数分别提取出来，方便准确找产品。原始规格说明仍然保留。</p>
    {definitions.map(item => <div className="catalog-diff" key={item.fieldSlug}><strong>{item.label}</strong><span>{{ text: '文字', number: '数值', boolean: '是或否' }[item.type]}</span><span>{item.unit ?? '不需要单位'}</span></div>)}
    <p>资料没写清的参数会留空，不会自动补零。确认这里仅启用规格属性，产品和价格仍需另行核对。</p>
    {error && <p role="alert">{error}</p>}{done ? <p role="status">规格已就绪。可以继续对话，让 AI 按这些参数整理刚才的资料。</p> : !view.readOnly && <button className="primary" disabled={busy} onClick={confirm}>{busy ? '正在准备规格…' : '确认使用这些规格'}</button>}
  </section></NativeDOM>;
}
