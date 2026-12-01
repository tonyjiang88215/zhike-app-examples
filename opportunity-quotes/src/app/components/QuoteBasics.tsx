import { useCallback, useState } from 'react';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteForm } from '../quoteForm.js';

export function QuoteBasics({ form, input, disabled, needsCorrection }: { form: QuoteForm; input: QuoteInput; disabled: boolean; needsCorrection: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded(value => !value), []);
  const open = expanded || needsCorrection;
  return <section className={`quote-basics${open ? ' expanded' : ''}`} aria-label="报价基本信息">
    <div className="basic-summary"><p>{input.currency === 'CNY' ? '人民币 CNY' : '美元 USD'}<span>税率 {input.tax || '待填写'}%</span><span>有效期至 {input.validUntil || '待填写'}</span></p><button type="button" className="quiet" aria-expanded={open} disabled={disabled || needsCorrection} onClick={toggle}>{open ? '收起' : '报价信息'}</button></div>
    <div hidden={!open}><div className="quote-fields"><form.TextInput name="title" disabled={disabled} /><form.PlainDateInput name="validUntil" disabled={disabled} /><form.Select name="currency" disabled={disabled} /><form.TextInput name="tax" disabled={disabled} /></div><p className="currency-hint">整份报价采用统一税率；混合产品与服务请核对适用口径。切换币种不会换算单价。</p></div>
  </section>;
}
