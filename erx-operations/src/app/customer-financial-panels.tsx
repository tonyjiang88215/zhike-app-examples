import React, { useEffect, useState } from 'react';
import readFinancialDetail from '../server/functions/read-customer-financial-detail.server';
import type { FinancialDetail } from '../server/customer-financial-data.js';

export type FinancialState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: FinancialDetail };
export function useCustomerFinancialDetail(recordId: string, enabled = true, initial?: FinancialDetail) {
  const [state, setState] = useState<FinancialState>(initial?.recordId===recordId ? {status:'ready',value:initial} : { status: 'loading' });
  const [revision, setRevision] = useState(0);
  useEffect(() => { let current = true;
    if(initial?.recordId===recordId&&!revision){setState({status:'ready',value:initial});return()=>{current=false;};}
    setState({ status: 'loading' });
    if (!enabled) return () => { current = false; };
    void readFinancialDetail({ object: 'erp_customer', recordId, ...(revision ? {forceRefresh:true} : {}) }).then(value => {
      if (!current) return;
      if (value.recordId !== recordId || (value.businessSnapshot&&value.businessSnapshot.recordId!==recordId) || !Array.isArray(value.projects) || !Array.isArray(value.currencies)) { setState({ status: 'error' }); return; }
      setState({ status: 'ready', value });
    }, () => { if (current) setState({ status: 'error' }); });
    return () => { current = false; };
  }, [recordId, revision, enabled,initial]);
  return { state, retry: () => setRevision(v => v + 1) };
}
