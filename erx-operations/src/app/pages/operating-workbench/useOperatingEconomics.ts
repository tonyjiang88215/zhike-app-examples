import {useEffect,useState} from 'react';
import read from '../../../server/functions/read-operating-economics.server';
import refresh from '../../../server/functions/refresh-operating-economics.server';
import type {OperatingEconomics} from '../../../shared/operating-economics.js';
/** 页面先读缓存；过期/首次以串行批次刷新，不在卸载后继续启动新调用。 */
export function useOperatingEconomics(attempt:number,autoRefresh=true){
  const [state,setState]=useState<OperatingEconomics|null>(null),[error,setError]=useState('');
  useEffect(()=>{
    let live=true;setState(null);setError('');
    void(async()=>{try{
      let value=await read();if(!live)return;setState(value);
      while(live&&autoRefresh&&['empty','refreshing'].includes(value.status)){
        const before=value.completed;value=await refresh();if(!live)return;setState(value);
        if(value.status==='refreshing'&&before===value.completed)await new Promise(resolve=>setTimeout(resolve,3000));
      }
    }catch{if(live)setError('项目经营数据暂未更新，请重试。');}})();
    return()=>{live=false;};
  },[attempt,autoRefresh]);
  return {state,error};
}
