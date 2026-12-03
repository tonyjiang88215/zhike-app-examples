import { useCallback, useRef } from 'react';

/** Host 在途事件可能引用前一帧控件；保留回调身份并读取最新的查看条件。 */
export function useProjectEvent<Args extends unknown[]>(handler: (...args: Args) => void) {
  const latest = useRef(handler); latest.current = handler;
  return useCallback((...args: Args) => latest.current(...args), []);
}
