import { useCallback, useRef, useState, type ReactNode } from 'react';
import { showDialog } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type { publicDocument } from '../../domain/quote.js';
import { CustomerDocument } from './CustomerDocument.js';
import styles from '../workbench.css?inline';

type Props = { trigger?(open: () => void): ReactNode; label?: string; candidate?: boolean; document: ReturnType<typeof publicDocument> | null; saved: boolean; disabled: boolean; invalid(): void };
/** 预览只捕获打开时的公开报价件；编辑表单不卸载，不创建业务记录。 */
export function QuotePreviewAction(props: Props) {
  const latest = useRef(props); latest.current = props;
  const [fault, setFault] = useState('');
  const opening = useRef(false);
  const open = useCallback(() => {
    const current = latest.current;
    if (current.disabled || opening.current) return;
    if (!current.document) { current.invalid(); return; }
    const document = structuredClone(current.document), saved = current.saved, candidate = current.candidate;
    setFault(''); opening.current = true;
    void showDialog({ size: 'content', title: `${document.title} · ${candidate ? '候选报价预览' : '报价预览'}`, Dialog: ({ hideDialog }) => <NativeDOM label="报价预览" styles={`${styles}\n:host{contain-intrinsic-inline-size:1080px}`}><div className="quote-app quote-preview-dialog">{candidate && <p role="status">本轮完整候选，尚未采用。包含全部建议；正式保存前请核对最终报价。</p>}<CustomerDocument document={document} saved={saved} /><div className="preview-return"><button type="button" className="outline" onClick={hideDialog}>{candidate ? '返回方案审阅' : '返回编辑报价'}</button></div></div></NativeDOM> }).catch(cause => setFault(cause instanceof Error ? cause.message : '预览暂时无法打开，请重试。')).finally(() => { opening.current = false; });
  }, []);
  return <>{props.trigger ? props.trigger(open) : <button type="button" className="outline" disabled={props.disabled} onClick={open}>{props.label ?? (props.candidate ? '查看完整候选报价' : '报价预览')}</button>}{fault && (props.trigger ? <NativeDOM label="预览提示"><small role="alert">{fault}</small></NativeDOM> : <small role="alert">{fault}</small>)}</>;
}
