import { useEffect, useRef, useState } from 'react';
import type { QuoteDraft } from '../../domain/draft.js';
import type { QuoteInput } from '../../domain/quote.js';

export function DraftAutosave({ input, acknowledged, sourceId, opportunityId, persist, multiple = false }: { multiple?: boolean; input: QuoteInput; /** 用户刚读取的已同步快照，仅跳过该次无变化回写。 */ acknowledged?: QuoteInput | null; sourceId: string; opportunityId: string; persist(input: QuoteInput, sourceId: string, opportunityId: string): Promise<QuoteDraft> }) {
  const [status, setStatus] = useState(''), [failed, setFailed] = useState(false);
  const generation = useRef(0), persistRef = useRef(persist); persistRef.current = persist;
  const consumed = useRef<QuoteInput | null>(null);
  const serialized = JSON.stringify(input);
  useEffect(() => {
    const request = ++generation.current;
    if (acknowledged && JSON.stringify(acknowledged) === serialized && consumed.current !== acknowledged) { consumed.current = acknowledged; setFailed(false); setStatus('已暂存'); return; }
    setStatus('暂存中…');
    void persistRef.current(input, sourceId, opportunityId).then(() => {
      if (generation.current === request) { setFailed(false); setStatus('已暂存'); }
    }).catch(() => { if (generation.current === request) { setFailed(true); setStatus('暂存失败，请保留页面'); } });
    return () => { generation.current++; };
  }, [serialized, sourceId, opportunityId, acknowledged]);
  return <span className={`draft-status${failed ? ' draft-failed' : ''}`} role="status" title={multiple ? '当前任务最多3份工作草稿，各保留7天；多标签页编辑可能覆盖，暂存不代表正式保存。' : '草稿7天内可恢复；每位成员保留最近一份临时草稿，多标签页编辑可能覆盖；临时草稿不代表正式保存。'}>{status || '临时草稿 · 尚未保存'}</span>;
}
