import React,{useCallback,useRef} from 'react';
import {Icon} from '@77-zhike/app-sdk/ui';

type SearchProps={value:string;label:string;placeholder?:string;disabled?:boolean;maxLength?:number;onValueChange(value:string):void};
export function WorkbenchSearch({value,label,placeholder,disabled,maxLength=100,onValueChange}:SearchProps){
 const latest=useRef(onValueChange);latest.current=onValueChange;
 const echo=useRef({value,revision:0});
 // 输入草稿归浏览器所有，Worker回显不能覆盖IME组合文本；只有外部重置才重建输入。
 if(value!==echo.current.value)echo.current={value,revision:echo.current.revision+1};
 const input=useCallback((event:{currentTarget:{value:string}})=>{const next=event.currentTarget.value;echo.current.value=next;latest.current(next);},[]);
 return <label className="wb-search"><Icon name="search"/><input key={echo.current.revision} type="text" role="searchbox" aria-label={label} placeholder={placeholder} disabled={disabled} maxLength={maxLength} defaultValue={value} onInput={input}/></label>;
}
