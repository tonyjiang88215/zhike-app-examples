import { useEffect } from 'react';
/** 只向页面报告未保存状态，不复制 SDK 托管的编辑值。 */
export function FormDirty({ dirty, change }: { dirty: boolean; change(dirty: boolean): void }) {
  useEffect(() => { change(dirty); }, [dirty, change]);
  return null;
}
