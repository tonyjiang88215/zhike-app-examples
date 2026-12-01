import { useCallback, useRef } from 'react';
/** 保持Host已显示回调的身份，同时在调用时读取最新业务状态。 */
export function useLiveAction<Args extends unknown[], Result>(action: (...args: Args) => Result) {
  const latest = useRef(action); latest.current = action;
  return useCallback((...args: Args) => latest.current(...args), []);
}
