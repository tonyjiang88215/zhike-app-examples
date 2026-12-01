import {useCallback,useRef,type ReactNode} from 'react';
import type {NativeDOMEvent} from '@77-zhike/app-sdk/ui';
/** Worker 状态先于宿主绘制更新；同一控件保留回调身份，并在执行时读取最新闭包。 */
export function useEvent<T>(callback:(value:T)=>Promise<void>):(value:T)=>Promise<void>;
export function useEvent<T>(callback:(value:T)=>void|Promise<void>):(value:T)=>void|Promise<void>;
export function useEvent<T>(callback:(value:T)=>void|Promise<void>):(value:T)=>void|Promise<void> {
  const current=useRef(callback);current.current=callback;return useCallback((value:T)=>current.current(value),[]);
}
export function Action({onClick,children,retire=false,...props}:{onClick?:(event:NativeDOMEvent)=>void|Promise<void>;children?:ReactNode;className?:string;disabled?:boolean;hidden?:boolean;type?:'button'|'submit';'aria-current'?:'page';retire?:boolean}) {
  // 仅本地视图切换使用 retire：先让宿主完成本次回调，再移除触发控件；不能在延迟中调用 RPC。
  const click=useEvent<NativeDOMEvent>(event=>{if(retire){setTimeout(()=>{void onClick?.(event);},0);return;}return onClick?.(event);});return <button {...props} type={props.type ?? 'button'} onClick={click}>{children}</button>;
}
export function TextSegment({value,label,disabled,onChange}:{value:string;label:string;disabled:boolean;onChange:(value:string)=>void}) {
  const change=useEvent<NativeDOMEvent>(event=>onChange(event.target.value));
  return <label className="field"><span>{label}</span><textarea value={value} rows={5} maxLength={3000} disabled={disabled} onChange={change}/></label>;
}
