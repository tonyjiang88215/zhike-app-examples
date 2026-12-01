import {useState} from 'react';
import {NativeDOM} from '@77-zhike/app-sdk/ui';
import type {DeliveryController} from './useDelivery.js';
import type {DocumentAIController} from './useDocumentAI.js';
import {PresalesCanvas,PresalesSupportPanel} from './PresalesCanvas.js';
import {Action} from './controls.js';
import styles from './workspace.css?inline';
import canvasStyles from './presales-canvas.css?inline';
export function PresalesLegacyPanel({c,ai,request}:{c:DeliveryController;ai:DocumentAIController;request:(text:string)=>void}){
 const [history,setHistory]=useState(false),[selected,setSelected]=useState('');
 return <NativeDOM label="旧方案与 PDF" styles={styles+'\n'+canvasStyles+'\n:host{height:100%;min-height:0}'}>
  <div className="actions"><Action onClick={()=>setHistory(!history)}>方案版本</Action></div>
  <div hidden={!history}><PresalesSupportPanel c={c} panel={history?'history':null} onClose={()=>setHistory(false)} onHistorySelect={id=>{setSelected(id);setHistory(false);}} onAddFiles={()=>setHistory(false)}/></div>
  <div hidden={history} style={{height:'100%',minHeight:0}}><PresalesCanvas c={c} documentAI={ai} panel={null} historyId={selected} onHistoryChange={setSelected} canDiscuss assistantVisible showAssistant={()=>{}} request={request}/></div>
 </NativeDOM>;
}
