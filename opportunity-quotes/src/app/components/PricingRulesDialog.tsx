import { Forms, useForm } from '@77-zhike/app-sdk/forms';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type { DialogProps } from '@77-zhike/app-sdk/client';
import type { QuoteLine } from '../../domain/quote.js';
import styles from '../workbench.css?inline';

const schema = Forms.schema({ minimum: Forms.string().label('起订量').max(13), threshold: Forms.string().label('第一档上限').max(13), abovePrice: Forms.string().label('超档未税单价').max(13) });
export function PricingRulesDialog({ line, save, hideDialog }: DialogProps & { line: QuoteLine; save(value: NonNullable<QuoteLine['tier']>): void }) {
  const form = useForm({ schema, initialValues: line.tier ?? { minimum: '1', threshold: '100', abovePrice: line.price } });
  return <NativeDOM label="数量价格规则" styles={styles}><form.Form onSubmit={values => {
    if (Object.values(values).some(value => !/^\d{1,8}(\.\d{1,4})?$/.test(value)) || Number(values.minimum) <= 0 || Number(values.threshold) < Number(values.minimum)) return { ok: false, code: 'tier_invalid', message: '填写合法数值，第一档上限不得小于起订量。' };
    save(values); hideDialog(); return { ok: true };
  }}><div className="pricing-rule-dialog"><p>{line.name} · {line.unit} · 首档单价在报价明细中调整</p><form.TextInput name="minimum" /><form.TextInput name="threshold" /><form.TextInput name="abovePrice" /><form.SubmitButton>确认价格规则</form.SubmitButton></div></form.Form></NativeDOM>;
}
