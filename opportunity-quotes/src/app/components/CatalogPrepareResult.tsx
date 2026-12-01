import { createContext, useContext, useEffect, useMemo } from 'react';
import { NativeDOM, type ToolResultView } from '@77-zhike/app-sdk/ui';
import type { CatalogChangeReview as ChangeReview } from '../../server/catalog-record-store.js';
import type { BulkView } from '../../server/catalog-bulk-store.js';
import { useLiveAction } from '../useLiveAction.js';
import type { CatalogReviewActions } from './CatalogChangeReview.js';
import styles from '../catalog-workspace.css?inline';

export const CatalogReviewContext = createContext<(CatalogReviewActions & {
  current: ChangeReview | null; refreshLatest(): Promise<unknown>;
  openChange(value: ChangeReview, readOnly: boolean): void; openBulk(value: BulkView, readOnly: boolean): void;
}) | null>(null);

/** 工具输出只作历史展示；可执行内容始终重读当前用户的正式核对快照。 */
export function CatalogPrepareResult(view: ToolResultView) {
  const editor = useContext(CatalogReviewContext);
  const snapshot = useMemo(() => {
    try {
      const result = view.result as { data?: unknown };
      if (!Array.isArray(result?.data) || result.data.some(chunk => typeof chunk !== 'string')) return null;
      const parsed = JSON.parse(result.data.join('')) as ChangeReview;
      return parsed.review?.importId && parsed.flowId && Array.isArray(parsed.planned) ? parsed : null;
    } catch { return null; }
  }, [view.result]);
  const openChange = editor?.openChange;
  useEffect(() => { if (snapshot && !view.readOnly) openChange?.(snapshot, false); }, [openChange, snapshot?.flowId, view.readOnly]);
  const open = useLiveAction(() => { if (snapshot) openChange?.(snapshot, view.readOnly); });
  if (!editor || !snapshot) return null;
  return <NativeDOM label="目录核对入口" styles={styles}><div className="catalog-result-link"><strong>目录变更已整理</strong><p>{snapshot.review.total} 项 · 在左侧查看差异和依据，确认后再保存。</p><button type="button" onClick={open}>查看本次核对</button></div></NativeDOM>;
}
